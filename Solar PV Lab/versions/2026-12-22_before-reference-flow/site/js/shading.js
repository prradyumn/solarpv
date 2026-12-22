// Per-cell shade from the REAL 3D scene: rays from each cell toward the sun against the occluders (tank, stair room, parapet,
// neighbouring roofs...), tested on a small BVH of their world-space triangles (the trimmed three.js has no Raycaster).
// 2 x 2 samples per cell, 8 modules -> 4608 rays; run only when the sun / tilt / azimuth changes (throttled by the caller).
// Objects lying ON the glass (leaf, dropping, paper) are not ray-cast: their footprint is rasterised in cell-UV space (cover()).
import * as THREE from 'three';

// ---- BVH over triangles ------------------------------------------------------------------------------------------------------------
export function buildBVH(meshes) {
  const tri = []; const v = new THREE.Vector3();
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    const g = m.geometry, P = g && g.attributes.position; if (!P) continue;
    const I = g.index, n = I ? I.count : P.count;
    const W = k => v.fromBufferAttribute(P, I ? I.getX(k) : k).applyMatrix4(m.matrixWorld).toArray();
    for (let k = 0; k + 2 < n; k += 3) tri.push(...W(k), ...W(k + 1), ...W(k + 2));
  }
  const T = new Float32Array(tri), N = T.length / 9, ids = new Uint32Array(N).map((_, i) => i);
  const cen = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) for (let a = 0; a < 3; a++) cen[i * 3 + a] = (T[i * 9 + a] + T[i * 9 + 3 + a] + T[i * 9 + 6 + a]) / 3;
  const nodes = [];
  function build(lo, hi) {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let k = lo; k < hi; k++) { const t = ids[k] * 9; for (let j = 0; j < 9; j++) { const a = j % 3, x = T[t + j]; if (x < b[a]) b[a] = x; if (x > b[a + 3]) b[a + 3] = x; } }
    const node = { b, lo, hi, l: null, r: null }; nodes.push(node);
    if (hi - lo <= 8) return node;
    const ax = [0, 1, 2].reduce((m, a) => (b[a + 3] - b[a] > b[m + 3] - b[m] ? a : m), 0);
    const sub = Array.from(ids.subarray(lo, hi)).sort((p, q) => cen[p * 3 + ax] - cen[q * 3 + ax]);
    ids.set(sub, lo); const mid = (lo + hi) >> 1;
    node.l = build(lo, mid); node.r = build(mid, hi);
    return node;
  }
  const root = N ? build(0, N) : null;
  return { T, ids, root, count: N };
}
function hitBox(b, o, inv) {
  let t0 = 0, t1 = 1e9;
  for (let a = 0; a < 3; a++) {
    let n = (b[a] - o[a]) * inv[a], f = (b[a + 3] - o[a]) * inv[a];
    if (n > f) { const s = n; n = f; f = s; }
    if (n > t0) t0 = n; if (f < t1) t1 = f; if (t0 > t1) return false;
  }
  return true;
}
function hitTri(T, t, o, d) {                                   // Möller–Trumbore, any hit with t > 0
  const ax = T[t], ay = T[t + 1], az = T[t + 2];
  const e1x = T[t + 3] - ax, e1y = T[t + 4] - ay, e1z = T[t + 5] - az, e2x = T[t + 6] - ax, e2y = T[t + 7] - ay, e2z = T[t + 8] - az;
  const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
  const det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-12) return false;
  const id = 1 / det, sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az;
  const u = (sx * px + sy * py + sz * pz) * id; if (u < 0 || u > 1) return false;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
  const v = (d[0] * qx + d[1] * qy + d[2] * qz) * id; if (v < 0 || u + v > 1) return false;
  return (e2x * qx + e2y * qy + e2z * qz) * id > 1e-4;
}
export function occluded(bvh, o, d) {
  if (!bvh.root) return false;
  const inv = [1 / d[0], 1 / d[1], 1 / d[2]], st = [bvh.root];
  while (st.length) {
    const n = st.pop(); if (!hitBox(n.b, o, inv)) continue;
    if (n.l) { st.push(n.l, n.r); continue; }
    for (let k = n.lo; k < n.hi; k++) if (hitTri(bvh.T, bvh.ids[k] * 9, o, d)) return true;
  }
  return false;
}

// ---- UV -> local position of a cells mesh (least-squares affine fit P = O + u U + v V over its vertices) ----------------------------
export function uvFrame(mesh) {
  const g = mesh.geometry, P = g.attributes.position, U = g.attributes.uv;
  let n = 0; const S = { uu: 0, uv: 0, vv: 0, u: 0, v: 0 }, R = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];   // rows: sum(x*[u,v,1])
  for (let k = 0; k < P.count; k++) {
    const u = U.getX(k), v = U.getY(k), p = [P.getX(k), P.getY(k), P.getZ(k)];
    S.uu += u * u; S.uv += u * v; S.vv += v * v; S.u += u; S.v += v; n++;
    for (let a = 0; a < 3; a++) { R[a][0] += p[a] * u; R[a][1] += p[a] * v; R[a][2] += p[a]; }
  }
  const A = new THREE.Matrix3().set(S.uu, S.uv, S.u, S.uv, S.vv, S.v, S.u, S.v, n).invert();
  const sol = R.map(r => new THREE.Vector3(...r).applyMatrix3(A));   // per axis: [U_a, V_a, O_a]
  const O = new THREE.Vector3(sol[0].z, sol[1].z, sol[2].z), Uv = new THREE.Vector3(sol[0].x, sol[1].x, sol[2].x), Vv = new THREE.Vector3(sol[0].y, sol[1].y, sol[2].y);
  const N = new THREE.Vector3().crossVectors(Uv, Vv).normalize();
  if (g.attributes.normal && g.attributes.normal.count) { const nn = new THREE.Vector3().fromBufferAttribute(g.attributes.normal, 0); if (nn.dot(N) < 0) N.negate(); }
  return { O, U: Uv, V: Vv, N };
}
export const uvToLocal = (f, u, v, lift = 0, out = new THREE.Vector3()) => out.copy(f.O).addScaledVector(f.U, u).addScaledVector(f.V, v).addScaledVector(f.N, lift);

// ---- direct-beam shade for every cell of every module -----------------------------------------------------------------------------
const SUB = [[.28, .28], [.72, .28], [.28, .72], [.72, .72]];
export function computeShade(bvh, modules, sunDir, out) {
  out.fill(0);
  if (!bvh || sunDir.y <= 0.01) return out;
  const o = [0, 0, 0], d = [sunDir.x, sunDir.y, sunDir.z], p = new THREE.Vector3(), nW = new THREE.Vector3();
  modules.forEach((md, m) => {
    const mw = md.cells.matrixWorld, f = md.frame;
    nW.copy(f.N).transformDirection(mw);
    if (nW.dot(sunDir) <= 0) { out.fill(1, m * 144, m * 144 + 144); return; }        // sun behind the module
    for (let r = 0; r < 24; r++) for (let c = 0; c < 6; c++) {
      let hit = 0;
      for (const [a, b] of SUB) {
        uvToLocal(f, (c + a) / 6, (r + b) / 24, 0, p).applyMatrix4(mw).addScaledVector(nW, .02);
        o[0] = p.x; o[1] = p.y; o[2] = p.z;
        if (occluded(bvh, o, d)) hit++;
      }
      out[m * 144 + r * 6 + c] = hit / SUB.length;
    }
  });
  return out;
}

// ---- objects lying on the glass: footprint in cell-UV space ------------------------------------------------------------------------
// obj: { m (module index), u, v (centre, 0..1), rot (rad), kind: 'leaf'|'dropping'|'paper', w, h (metres), opacity }
// moduleW / moduleH: size of the cell area in metres (u, v directions).
export function computeCover(objs, moduleW, moduleH, out) {
  out.fill(0);
  const S = 4;
  for (const o of objs) {
    const cs = Math.cos(-o.rot), sn = Math.sin(-o.rot), hw = o.w / 2, hh = o.h / 2;
    const reach = Math.hypot(hw, hh);
    const u0 = Math.max(0, Math.floor((o.u - reach / moduleW) * 6)), u1 = Math.min(5, Math.floor((o.u + reach / moduleW) * 6));
    const v0 = Math.max(0, Math.floor((o.v - reach / moduleH) * 24)), v1 = Math.min(23, Math.floor((o.v + reach / moduleH) * 24));
    for (let r = v0; r <= v1; r++) for (let c = u0; c <= u1; c++) {
      let inside = 0;
      for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) {
        const x = ((c + (i + .5) / S) / 6 - o.u) * moduleW, y = ((r + (j + .5) / S) / 24 - o.v) * moduleH;
        const lx = x * cs - y * sn, ly = x * sn + y * cs;
        let inS;
        if (o.kind === 'paper') inS = Math.abs(lx) <= hw && Math.abs(ly) <= hh;
        else inS = (lx / hw) ** 2 + (ly / hh) ** 2 <= 1;
        if (inS) inside++;
      }
      const k = o.m * 144 + r * 6 + c;
      out[k] = Math.min(1, out[k] + inside / (S * S) * o.opacity);
    }
  }
  return out;
}
