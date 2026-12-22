// Installation craft: the small things that make an installation read as real and finished.
// - Cables and conduits are swept along straight runs joined by proper bend radii (no kinks, no sag),
//   with a parallel-transport frame so they never twist, and UVs in metres (u along, v around).
// - Fixings: cable glands, cable ties, conduit saddles on roof support blocks, wall saddles, earth clips.
// - Shared PBR materials (galvanised steel, anodised aluminium, UV-stable PVC, XLPE solar cable, copper,
//   green/yellow earth conductor) so the whole site has one consistent material language.
// - Batch: many small fixings are merged into one mesh per material (few draw calls).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const Z = V(0, 0, 1);

// ------------------------------------------------------------------------------------------- materials
let M = null;
export function craftMats() {
  if (M) return M;
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...o });
  M = {
    galv: std('#b4bcc3', { metalness: 0.85, roughness: 0.38 }), // hot-dip galvanised steel
    alu: std('#c9cfd5', { metalness: 0.9, roughness: 0.28 }), // anodised aluminium extrusion
    steelDark: std('#596169', { metalness: 0.8, roughness: 0.4 }), // bolts / nuts
    concrete: std('#a7a39b', { roughness: 0.95 }),
    rubber: std('#2a2d31', { roughness: 0.9 }),
    pvc: std('#8d949b', { roughness: 0.42 }), // grey UV-stable conduit
    trunking: std('#eef0f2', { roughness: 0.4 }),
    glandBlack: std('#1d1f22', { roughness: 0.45 }),
    cableBlack: std('#15171a', { roughness: 0.38 }), // XLPE solar cable: slight sheen
    cableRed: std('#a3281f', { roughness: 0.38 }),
    tie: std('#0f1012', { roughness: 0.5 }),
    copper: std('#c07a45', { metalness: 0.95, roughness: 0.3 }),
    castIron: std('#3a3e43', { metalness: 0.5, roughness: 0.55 }),
    earth: new THREE.MeshStandardMaterial({ map: earthTexture(), roughness: 0.4 }),
    clipGrey: std('#6f767d', { roughness: 0.5 }),
  };
  return M;
}

/** Green/yellow earth insulation: longitudinal stripes (v runs around the conductor). */
function earthTexture() {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#e1c21f'; g.fillRect(0, 0, 4, 64);
  g.fillStyle = '#2e8b3a'; g.fillRect(0, 0, 4, 20); g.fillRect(0, 32, 4, 20);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Energy-flow pulses: bright capsules with a soft tail along u (metres); readable on light and dark scenes. */
export function flowTexture(color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 8;
  const g = c.getContext('2d');
  const col = new THREE.Color(color);
  const rgba = (a, k = 1) => `rgba(${Math.min(255, col.r * 255 * k) | 0},${Math.min(255, col.g * 255 * k) | 0},${Math.min(255, col.b * 255 * k) | 0},${a})`;
  const grad = g.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, rgba(0));
  grad.addColorStop(0.45, rgba(0.25));
  grad.addColorStop(0.78, rgba(0.95));
  grad.addColorStop(0.84, rgba(1, 1.25));
  grad.addColorStop(0.9, rgba(0.95));
  grad.addColorStop(0.93, rgba(0));
  grad.addColorStop(1, rgba(0));
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ------------------------------------------------------------------------------------------- paths
/** Polyline with every corner replaced by a smooth bend of the given radius (quadratic, seg samples). */
export function fillet(pts, radius, seg = 8) {
  const out = [pts[0].clone()];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const d1 = b.clone().sub(a), d2 = c.clone().sub(b);
    const l1 = d1.length(), l2 = d2.length();
    if (l1 < 1e-6 || l2 < 1e-6) continue;
    d1.divideScalar(l1); d2.divideScalar(l2);
    if (d1.dot(d2) > 0.9999) { out.push(b.clone()); continue; }
    const r = Math.min(radius, l1 * 0.48, l2 * 0.48);
    const p1 = b.clone().addScaledVector(d1, -r), p2 = b.clone().addScaledVector(d2, r);
    for (let s = 0; s <= seg; s++) {
      const t = s / seg;
      out.push(p1.clone().multiplyScalar((1 - t) ** 2).addScaledVector(b, 2 * (1 - t) * t).addScaledVector(p2, t * t));
    }
  }
  out.push(pts[pts.length - 1].clone());
  // drop duplicates
  return out.filter((p, i) => i === 0 || p.distanceToSquared(out[i - 1]) > 1e-10);
}

/** Total length of a polyline. */
export function polyLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += pts[i].distanceTo(pts[i - 1]);
  return L;
}

/**
 * Sweep a circle along a polyline (parallel-transport frames: no twisting). UV: u = metres along, v = 0..1 around.
 * @returns BufferGeometry
 */
export function sweepTube(pts, r, radial = 12, caps = true) {
  const n = pts.length;
  const T = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    T.push(b.clone().sub(a).normalize());
  }
  const N = [], B = [];
  let nrm = Math.abs(T[0].dot(UP)) > 0.9 ? V(1, 0, 0) : UP.clone();
  nrm.sub(T[0].clone().multiplyScalar(nrm.dot(T[0]))).normalize();
  N.push(nrm);
  for (let i = 1; i < n; i++) {
    const ax = T[i - 1].clone().cross(T[i]);
    const nn = N[i - 1].clone();
    const s = ax.length();
    if (s > 1e-8) nn.applyAxisAngle(ax.divideScalar(s), Math.acos(THREE.MathUtils.clamp(T[i - 1].dot(T[i]), -1, 1)));
    nn.sub(T[i].clone().multiplyScalar(nn.dot(T[i]))).normalize();
    N.push(nn);
  }
  for (let i = 0; i < n; i++) B.push(T[i].clone().cross(N[i]));

  const pos = [], nor = [], uv = [], idx = [];
  let u = 0;
  for (let i = 0; i < n; i++) {
    if (i) u += pts[i].distanceTo(pts[i - 1]);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const dx = Math.cos(a), dy = Math.sin(a);
      const nx = N[i].x * dx + B[i].x * dy, ny = N[i].y * dx + B[i].y * dy, nz = N[i].z * dx + B[i].z * dy;
      pos.push(pts[i].x + r * nx, pts[i].y + r * ny, pts[i].z + r * nz);
      nor.push(nx, ny, nz);
      uv.push(u, j / radial);
    }
  }
  const row = radial + 1;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * row + j, b = (i + 1) * row + j, c = (i + 1) * row + j + 1, d = i * row + j + 1;
      idx.push(a, b, d, b, c, d);
    }
  }
  if (caps) {
    for (const [i, sgn] of [[0, -1], [n - 1, 1]]) {
      const base = pos.length / 3;
      pos.push(pts[i].x, pts[i].y, pts[i].z);
      nor.push(T[i].x * sgn, T[i].y * sgn, T[i].z * sgn);
      uv.push(0, 0);
      for (let j = 0; j <= radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const dx = Math.cos(a), dy = Math.sin(a);
        pos.push(pts[i].x + r * (N[i].x * dx + B[i].x * dy), pts[i].y + r * (N[i].y * dx + B[i].y * dy), pts[i].z + r * (N[i].z * dx + B[i].z * dy));
        nor.push(T[i].x * sgn, T[i].y * sgn, T[i].z * sgn);
        uv.push(0, 0);
      }
      for (let j = 0; j < radial; j++) {
        if (sgn > 0) idx.push(base, base + 1 + j, base + 2 + j);
        else idx.push(base, base + 2 + j, base + 1 + j);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** A finished cable/conduit mesh along corner points (bends of radius `bend`). */
export function run(points, r, mat, bend = 0.08, radial = 12) {
  const pts = fillet(points, bend);
  const m = new THREE.Mesh(sweepTube(pts, r, radial), mat);
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.path = pts;
  return m;
}

/**
 * Stations every `every` metres along the straight parts of a polyline (skips bends and `margin` at the ends).
 * @returns [{p: Vector3, t: Vector3 (unit tangent)}]
 */
export function stations(pts, every, margin = 0.15) {
  const out = [];
  const total = polyLength(pts);
  let acc = 0, next = margin + every * 0.5;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const L = a.distanceTo(b);
    if (L < 1e-6) continue;
    const t = b.clone().sub(a).divideScalar(L);
    while (next <= acc + L && next <= total - margin) {
      if (L > 0.12) out.push({ p: a.clone().addScaledVector(t, next - acc), t: t.clone() });
      next += every;
    }
    acc += L;
  }
  return out;
}

// ------------------------------------------------------------------------------------------- batching
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = V(1, 1, 1);

/** Collects small parts and emits one merged mesh per material. */
export class Batch {
  constructor() { this.parts = new Map(); }
  /** add(geometry, material, position, quaternion?, scale?) — geometry is cloned. */
  add(geo, mat, p, q = null, s = null) {
    const g = geo.clone();
    _m.compose(p, q || _q.identity(), s || _s);
    g.applyMatrix4(_m);
    const ng = g.index ? g.toNonIndexed() : g;
    if (ng !== g) g.dispose();
    for (const k of Object.keys(ng.attributes)) if (!['position', 'normal', 'uv'].includes(k)) ng.deleteAttribute(k);
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat).push(ng);
    return this;
  }
  /** add a geometry whose local +Y should point along `dir`. */
  addAlong(geo, mat, p, dir, spin = 0) {
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize());
    if (spin) q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, spin));
    return this.add(geo, mat, p, q);
  }
  /** @returns THREE.Group of merged meshes (empty group if nothing was added) */
  build(name = 'batch') {
    const grp = new THREE.Group();
    grp.name = name;
    for (const [mat, geos] of this.parts) {
      const g = mergeGeometries(geos, false);
      geos.forEach((x) => x.dispose());
      if (!g) continue;
      const m = new THREE.Mesh(g, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      grp.add(m);
    }
    this.parts.clear();
    return grp;
  }
}

// ------------------------------------------------------------------------------------------- fixings
const G = {};
function geo(key, make) { return G[key] || (G[key] = make()); }

/** Cable gland at p: hex nut + dome seal, axis along `dir` (pointing out of the enclosure). */
export function gland(batch, p, dir, r = 0.014) {
  const mt = craftMats();
  const d = dir.clone().normalize();
  batch.addAlong(geo(`hex${r}`, () => new THREE.CylinderGeometry(r * 1.35, r * 1.35, r * 0.75, 6)), mt.glandBlack, p.clone().addScaledVector(d, r * 0.375), d);
  batch.addAlong(geo(`dome${r}`, () => new THREE.CylinderGeometry(r * 0.95, r * 1.1, r * 1.1, 16)), mt.glandBlack, p.clone().addScaledVector(d, r * 1.3), d);
  return p.clone().addScaledVector(d, r * 1.85); // where the cable leaves the gland
}

/** Cable tie around a cable of radius r at p, tangent t. */
export function tie(batch, p, t, r) {
  const g = geo(`tie${r.toFixed(4)}`, () => new THREE.TorusGeometry(r + 0.0012, 0.0016, 5, 14).rotateX(Math.PI / 2));
  batch.addAlong(g, craftMats().tie, p, t);
  // the tie head
  const n = Math.abs(t.y) > 0.9 ? V(1, 0, 0) : UP.clone();
  batch.add(geo('tiehead', () => new THREE.BoxGeometry(0.006, 0.005, 0.006)), craftMats().tie, p.clone().addScaledVector(n, r + 0.003),
    new THREE.Quaternion().setFromUnitVectors(Z, t.clone().normalize()));
}

/** Conduit resting on a roof support block with a saddle clamp over it (horizontal run). */
export function roofSupport(batch, p, t, r) {
  const mt = craftMats();
  const yaw = Math.atan2(t.x, t.z);
  const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
  const bh = p.y - r; // block height up to the conduit underside
  batch.add(geo(`blk${bh.toFixed(3)}`, () => new THREE.BoxGeometry(0.16, bh, 0.1)), mt.rubber, V(p.x, bh / 2, p.z), q);
  // saddle: half ring over the conduit + two feet
  const sad = geo(`sad${r}`, () => new THREE.TorusGeometry(r + 0.004, 0.004, 6, 16, Math.PI)); // arc in XY, opening -y
  const qs = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
  batch.add(sad, mt.galv, p, qs);
  for (const s of [-1, 1]) {
    const off = V(s * (r + 0.016), 0, 0).applyQuaternion(qs);
    batch.add(geo('sfoot', () => new THREE.BoxGeometry(0.026, 0.004, 0.022)), mt.galv, V(p.x + off.x, bh + 0.002, p.z + off.z), qs);
  }
}

/** Saddle fixing a conduit/cable of radius r to a wall whose outward normal is `n` (vertical or horizontal run). */
export function wallSaddle(batch, p, t, n, r) {
  const mt = craftMats();
  const tt = t.clone().normalize(), nn = n.clone().normalize();
  const side = nn.clone().cross(tt).normalize(); // right-handed: side × n = t
  // torus arc lies in local XY; map local X → side, local Y → n, local Z → t
  const basis = new THREE.Matrix4().makeBasis(side, nn, tt);
  const q = new THREE.Quaternion().setFromRotationMatrix(basis);
  batch.add(geo(`wsad${r}`, () => new THREE.TorusGeometry(r + 0.003, Math.max(0.0025, r * 0.18), 6, 16, Math.PI)), mt.galv, p, q);
  for (const s of [-1, 1]) {
    const fp = p.clone().addScaledVector(side, s * (r + 0.014)).addScaledVector(nn, -r + 0.002);
    batch.add(geo('wfoot', () => new THREE.BoxGeometry(0.022, 0.004, 0.02)), mt.galv, fp, q);
  }
}

/** Small clip holding a conductor to the roof slab. */
export function roofClip(batch, p, t, r) {
  const yaw = Math.atan2(t.x, t.z);
  const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
  batch.add(geo(`rclip${r}`, () => new THREE.TorusGeometry(r + 0.002, 0.0025, 5, 12, Math.PI)), craftMats().clipGrey, p, q);
  batch.add(geo('rclipb', () => new THREE.BoxGeometry(0.034, 0.003, 0.014)), craftMats().clipGrey, V(p.x, 0.0015, p.z), q);
}

/** Hex nut (or bolt head) with axis `dir`. */
export function nut(batch, p, dir = UP, size = 0.012) {
  batch.addAlong(geo(`nut${size}`, () => new THREE.CylinderGeometry(size, size, size * 0.8, 6)), craftMats().steelDark, p, dir);
}

/** Earth pit at ground level: concrete chamber with a cast-iron cover (MNRE / IS 3043 practice). */
export function earthPit(batch, x, y, z) {
  const mt = craftMats();
  batch.add(geo('pitc', () => new THREE.BoxGeometry(0.46, 0.08, 0.46)), mt.concrete, V(x, y + 0.04, z));
  batch.add(geo('pitl', () => new THREE.BoxGeometry(0.32, 0.016, 0.32)), mt.castIron, V(x, y + 0.088, z));
  batch.add(geo('pith', () => new THREE.BoxGeometry(0.1, 0.012, 0.02)), mt.castIron, V(x, y + 0.1, z));
}
