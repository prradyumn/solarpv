// Cell-level PV module electrical model (pvlib-style: De Soto/CEC single diode + Bishop '88 reverse bias,
// per-substring bypass diodes), plus series/parallel combination and MPP. Pure JS, no deps.

const K_B = 8.617333262145179e-05; // Boltzmann, eV/K (scipy value, as pvlib)
const TREF_K = 298.15;

/** Module-level CEC/De Soto parameters fitted with pvlib.ivtools.sdm.fit_cec_sam (see README). */
const MOD = {
  IL_ref: 13.87507427146175, I0_ref: 3.8505587708924446e-11, Rs: 0.1688206026019121,
  Rsh_ref: 155.22166845467285, a_ref: 1.8655725287118041, Adjust: 9.226649932866746,
};
const N_ELEM = 144;

export const MODULE = Object.freeze({
  name: 'Generic 540 Wp mono PERC 144 half-cut',
  cellsInSeries: 144, substrings: 3, cellsPerSubstring: 48, cols: 6, rows: 24,
  Pmp: 540, Vmp: 41.6, Imp: 12.99, Voc: 49.6, Isc: 13.86,
  alphaIsc: 0.048, betaVoc: -0.27, gammaPmp: -0.35, // %/°C
  moduleParams: Object.freeze({ ...MOD, alpha_sc: 0.048 / 100 * 13.86, EgRef: 1.121, dEgdT: -0.0002677, model: 'CEC (De Soto + Adjust)' }),
  // Per HALF-CELL (the 144 physical cells). Module = 3 sections in series; section = 2 parallel half-strings of 24 half-cells.
  // Equivalent to 72 series "virtual full cells" (2 half-cells in parallel), so: a = a_mod/72, IL = IL_mod/2, I0 = I0_mod/2,
  // Rs = 2·Rs_mod/72 = Rs_mod/36, Rsh = 2·Rsh_mod/72 = Rsh_mod/36. Uniform conditions reproduce the module curve exactly.
  cellParams: Object.freeze({
    IL_ref: MOD.IL_ref / 2, I0_ref: MOD.I0_ref / 2, Rs: MOD.Rs / 36, Rsh_ref: MOD.Rsh_ref / 36, a_ref: MOD.a_ref / 72,
    alpha_sc: 0.048 / 100 * 13.86 / 2, Adjust: MOD.Adjust, EgRef: 1.121, dEgdT: -0.0002677,
    breakdownVoltage: -15, breakdownFactor: 2e-3, breakdownExp: 3, rshIrrFloor: 1.0 /* W/m², avoids Rsh=∞ in full shade */,
    damageIlLoss: 0.6,
  }),
  bypassVoltage: -0.5, // V, ideal clamp per substring
});

/** Substring (bypass diode) index of a cell: cell index = row*6 + col; substring k = cols 2k, 2k+1 (scene-manifest). */
export function substringOf(cellIndex) { return ((cellIndex % 6) / 2) | 0; }

/** calcparams_cec for one series element. G in W/m², T in °C. */
export function cellParamsAt(G, T, damage = 0, cp = MODULE.cellParams) {
  const Tk = T + 273.15;
  const alpha = cp.alpha_sc * (1 - cp.Adjust / 100);
  const Eg = cp.EgRef * (1 + cp.dEgdT * (Tk - TREF_K));
  const g = Math.max(G, 0);
  let IL = g / 1000 * (cp.IL_ref + alpha * (Tk - TREF_K));
  if (damage > 0) IL *= 1 - cp.damageIlLoss * Math.min(1, damage);
  const I0 = cp.I0_ref * (Tk / TREF_K) ** 3 * Math.exp(cp.EgRef / (K_B * TREF_K) - Eg / (K_B * Tk));
  const Rsh = cp.Rsh_ref * 1000 / Math.max(g, cp.rshIrrFloor);
  return { IL: Math.max(IL, 0), I0, Rs: cp.Rs, Rsh, a: cp.a_ref * Tk / TREF_K };
}

// ---- per-cell-type table: I(vd), V(vd) via Bishop '88 (explicit in diode voltage) ----
const NF = 170, NR = 110;
const REV_G = new Float64Array(NR); // fraction of Vbr, 0 -> ~1
for (let k = 0; k < NR; k++) { const t = (k + 1) / NR * 7.5; REV_G[k] = 1 - Math.pow(10, -t); }

function bishop(vd, p, cp) {
  const gsh = 1 / p.Rsh;
  const brk = cp.breakdownFactor * vd * gsh * Math.pow(1 - vd / cp.breakdownVoltage, -cp.breakdownExp);
  return p.IL - p.I0 * Math.expm1(vd / p.a) - vd * gsh - brk;
}
function solveVd(p, cp, target, vd0) { // forward-region Newton for I(vd) = target
  let vd = vd0;
  for (let it = 0; it < 60; it++) {
    const f = bishop(vd, p, cp) - target;
    const df = -p.I0 / p.a * Math.exp(vd / p.a) - 1 / p.Rsh;
    let dv = f / df; if (dv > 0.05) dv = 0.05; if (dv < -0.05) dv = -0.05;
    vd -= dv; if (Math.abs(dv) < 1e-13) break;
  }
  return vd;
}

/** Table (I ascending) of one half-cell over I in [-iNeg, >= iMax]: arrays ti (A), tv (V). */
function buildCellTable(p, cp, iMax, iNeg) {
  const ti = new Float64Array(NF + NR + 4), tv = new Float64Array(NF + NR + 4);
  let n = 0;
  const vocd = p.IL > 0 ? solveVd(p, cp, 0, p.a * Math.log(p.IL / p.I0 + 1)) : 0;
  const vEnd = solveVd(p, cp, -iNeg, p.a * Math.log((p.IL + iNeg) / p.I0 + 1));
  // forward part: vd from vEnd (I = -iNeg) down to 0 (I = IL); two segments: [vocd, vEnd] and [0, vocd]
  const nTail = 24;
  for (let k = 0; k < nTail; k++) { // vEnd -> vocd (exclusive)
    const vd = vEnd - (vEnd - vocd) * k / nTail;
    const i = k === 0 ? -iNeg : bishop(vd, p, cp); ti[n] = i; tv[n] = vd - i * p.Rs; n++;
  }
  const nMain = NF - nTail;
  for (let k = nMain; k >= 1; k--) { // vocd -> 0 (exclusive), denser near vocd
    const x = k / nMain; const f = 1 - (1 - x) * (1 - x) * 0.5 - (1 - x) * 0.5;
    const vd = vocd * f; const i = k === nMain ? 0 : bishop(vd, p, cp);
    if (vd <= 0) continue;
    ti[n] = i; tv[n] = vd - i * p.Rs; n++;
  }
  ti[n] = p.IL; tv[n] = -p.IL * p.Rs; n++; // vd = 0
  const vbr = cp.breakdownVoltage;
  for (let k = 0; k < NR; k++) {
    const vd = vbr * REV_G[k]; const i = bishop(vd, p, cp);
    ti[n] = i; tv[n] = vd - i * p.Rs; n++;
    if (i > iMax) break;
  }
  return { ti: ti.subarray(0, n), tv: tv.subarray(0, n), n };
}

/** Linear-interpolate table V at ascending query currents q (merge walk). Adds mult*V into out. */
function addInterp(tab, q, out, mult) {
  const { ti, tv, n } = tab; let j = 0;
  for (let k = 0; k < q.length; k++) {
    const x = q[k];
    while (j < n - 2 && ti[j + 1] < x) j++;
    const x0 = ti[j], x1 = ti[j + 1];
    const t = x1 > x0 ? (x - x0) / (x1 - x0) : 0;
    out[k] += mult * (tv[j] + t * (tv[j + 1] - tv[j]));
  }
}
function interpOne(tab, x) { return interpXY(tab.ti, tab.tv, x, true); }
/** I at voltage V on a (I ascending, V descending) curve. */
function invInterp(iArr, vArr, V) {
  const n = iArr.length;
  if (V >= vArr[0]) return iArr[0];
  if (V <= vArr[n - 1]) return iArr[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (vArr[m] >= V) lo = m; else hi = m; }
  const dv = vArr[lo] - vArr[hi]; const t = dv > 0 ? (vArr[lo] - V) / dv : 0;
  return iArr[lo] + t * (iArr[hi] - iArr[lo]);
}

function makeGrid(iNeg, top, iCeil, n0, n1, n2) {
  const g = []; 
  for (let k = 0; k < n0; k++) g.push(-iNeg + iNeg * k / n0);
  for (let k = 0; k < n1; k++) g.push(top * k / (n1 - 1));
  for (let k = 1; k <= n2; k++) g.push(top + (iCeil - top) * k / n2);
  return Float64Array.from(g);
}

/**
 * Section (bypass-diode group) = bottom half-string ∥ top half-string, each 24 half-cells in series.
 * Given both halves' V(I) on grid gh, return section V at module-grid currents gm (ascending, from 0).
 */
function sectionV(gh, vb, vt, same, gm) {
  const out = new Float64Array(gm.length);
  if (same) { // identical halves: each carries I/2
    let j = 0;
    for (let k = 0; k < gm.length; k++) {
      const x = gm[k] / 2; while (j < gh.length - 2 && gh[j + 1] < x) j++;
      const t = (x - gh[j]) / (gh[j + 1] - gh[j]); out[k] = vb[j] + t * (vb[j + 1] - vb[j]);
    }
    return out;
  }
  // merge by voltage: nodes of both halves, I_sec(V) = I_b(V) + I_t(V)
  const n = gh.length; const VV = [], II = [];
  let a = 0, b = 0;
  while (a < n || b < n) {
    let V;
    if (b >= n || (a < n && vb[a] >= vt[b])) V = vb[a++]; else V = vt[b++];
    if (V > vb[0] || V > vt[0] || V < vb[n - 1] || V < vt[n - 1]) continue; // outside common range
    VV.push(V); II.push(invInterp(gh, vb, V) + invInterp(gh, vt, V));
  }
  for (let k = 1; k < II.length; k++) if (II[k] < II[k - 1]) II[k] = II[k - 1];
  const Ia = Float64Array.from(II), Va = Float64Array.from(VV);
  for (let k = 0; k < gm.length; k++) out[k] = interpXY(Ia, Va, gm[k], true);
  return out;
}

/**
 * Module I-V with per-cell irradiance/temperature/damage, bypass diodes and Bishop reverse bias.
 * Topology (real 144 half-cut): 3 bypass sections in series; section k = cell columns 2k,2k+1; inside a section the
 * bottom half (rows 0-11, 24 half-cells in series) is in PARALLEL with the top half (rows 12-23).
 * Extra (non-contract) options: iMax (A) current ceiling of the internal full curve (default 1.25·Isc_STC·max(1,Gmax/1000)).
 * Extra outputs: full {i,v} (whole curve incl. negative voltages, I ascending — used by seriesIV),
 *   substringV (V of each section at MPP), diodeCurrent / diodePower (each bypass diode at MPP), cellCurrent,
 *   hotspotCell, hotspotW, and at(I) -> same operating-point fields at any module current I (use the STRING current
 *   when the module sits in a string: a faulted module is forced to carry its neighbours' current).
 */
export function moduleIV({ cellIrr, tCell = 25, bypassFault = [false, false, false], cellDamage = null, points = 120, iMax = null }) {
  const cp = MODULE.cellParams;
  const nC = N_ELEM;
  const tArr = typeof tCell === 'number' ? null : tCell;
  bypassFault = bypassFault || [false, false, false];
  // 1. distinct cell types
  const typeKey = new Map(); const types = []; const cellType = new Int32Array(nC);
  let gMax = 0, ilMax = 0;
  for (let c = 0; c < nC; c++) {
    const G = Math.max(0, cellIrr ? +cellIrr[c] : 0) || 0;
    const T = tArr ? tArr[c] : tCell;
    const d = cellDamage ? cellDamage[c] : 0;
    const key = G + '|' + T + '|' + d;
    let id = typeKey.get(key);
    if (id === undefined) {
      id = types.length; typeKey.set(key, id);
      const p = cellParamsAt(G, T, d, cp);
      types.push({ p, tab: null });
      if (p.IL > ilMax) ilMax = p.IL;
    }
    if (G > gMax) gMax = G;
    cellType[c] = id;
  }
  const iCeil = iMax ?? Math.max(1.25 * MODULE.Isc * Math.max(1, gMax / 1000), 2 * ilMax * 1.1, 0.5);
  const iNeg = Math.max(ilMax * 1.05, 0.05);
  for (const t of types) t.tab = buildCellTable(t.p, cp, iCeil, iNeg);

  // 2. multiplicity of each type per half-string (h = section*2 + (row>=12))
  const nT = types.length;
  const mult = new Int32Array(6 * nT);
  for (let c = 0; c < nC; c++) mult[halfOf(c) * nT + cellType[c]]++;

  // 3. half-string V(I) on the half grid, sections, module
  const gh = makeGrid(iNeg, Math.max(ilMax * 1.005, 1e-3), iCeil, 24, 300, 48);
  const vh = [];
  for (let h = 0; h < 6; h++) {
    const arr = new Float64Array(gh.length);
    for (let t = 0; t < nT; t++) { const m = mult[h * nT + t]; if (m) addInterp(types[t].tab, gh, arr, m); }
    vh.push(arr);
  }
  const gm = makeGrid(0, Math.max(2 * ilMax * 1.005, 1e-3), iCeil, 0, 380, 48);
  const vb = MODULE.bypassVoltage;
  const secRaw = [];
  for (let s = 0; s < 3; s++) {
    let same = true;
    for (let t = 0; t < nT; t++) if (mult[2 * s * nT + t] !== mult[(2 * s + 1) * nT + t]) { same = false; break; }
    secRaw.push(sectionV(gh, vh[2 * s], vh[2 * s + 1], same, gm));
  }
  const vMod = new Float64Array(gm.length);
  for (let k = 0; k < gm.length; k++) {
    let v = 0;
    for (let s = 0; s < 3; s++) { const r = secRaw[s][k]; v += bypassFault[s] ? r : Math.max(r, vb); }
    vMod[k] = v;
  }
  const full = { i: gm, v: vMod };
  const m = mppFromFull(full);
  const curve = sampleCurve(full, points);

  // 4. operating point of every cell at a given module current (substring current differs where its diode conducts)
  const at = (I) => {
    const diodeOn = [false, false, false], substringV = [0, 0, 0], diodeCurrent = [0, 0, 0];
    const cellPower = new Float32Array(nC), cellCurrent = new Float32Array(nC);
    let v = 0;
    if (I > 0) {
      const vt = new Float64Array(6 * nT), ih = new Float64Array(6);
      for (let s = 0; s < 3; s++) {
        const raw = interpXY(gm, secRaw[s], I, true);
        let Vs = raw;
        if (!bypassFault[s] && raw < vb) { diodeOn[s] = true; Vs = vb; diodeCurrent[s] = I - invInterp(gm, secRaw[s], vb); }
        substringV[s] = Vs; v += Vs;
        for (let h = 2 * s; h < 2 * s + 2; h++) {
          ih[h] = invInterp(gh, vh[h], Vs);
          for (let t = 0; t < nT; t++) if (mult[h * nT + t]) vt[h * nT + t] = interpOne(types[t].tab, ih[h]);
        }
      }
      for (let c = 0; c < nC; c++) { const h = halfOf(c); cellCurrent[c] = ih[h]; cellPower[c] = -vt[h * nT + cellType[c]] * ih[h]; }
    } else v = vMod[0];
    let hot = 0; for (let c = 1; c < nC; c++) if (cellPower[c] > cellPower[hot]) hot = c;
    return { current: I, v, diodeOn, substringV, diodeCurrent, cellPower, cellCurrent, hotspotCell: hot, hotspotW: Math.max(0, cellPower[hot]),
      diodePower: diodeCurrent.map((x) => x * -vb) };
  };
  const op = at(m.pmp > 0 ? m.imp : 0);
  return { ...curve, vmp: m.vmp, imp: m.imp, pmp: m.pmp, cellPower: op.cellPower, diodeOn: op.diodeOn,
    substringV: op.substringV, diodeCurrent: op.diodeCurrent, diodePower: op.diodePower, cellCurrent: op.cellCurrent,
    hotspotCell: op.hotspotCell, hotspotW: op.hotspotW, full, nTypes: nT, at };
}

/** Half-string index 0..5 of a cell: section*2 + (top half ? 1 : 0). */
export function halfOf(c) { return substringOf(c) * 2 + ((((c / 6) | 0) >= 12) ? 1 : 0); }

/** MPP of a full curve {i ascending, v}: grid max + parabolic refinement. */
function mppFromFull(full) {
  const { i, v } = full; const n = i.length;
  let best = -1, bp = 0;
  for (let k = 0; k < n; k++) { const p = i[k] * v[k]; if (p > bp) { bp = p; best = k; } }
  if (best < 0) return { vmp: 0, imp: 0, pmp: 0 };
  if (best > 0 && best < n - 1) {
    const x0 = i[best - 1], x1 = i[best], x2 = i[best + 1];
    const p0 = x0 * v[best - 1], p1 = bp, p2 = x2 * v[best + 1];
    const den = (x0 - x1) * (x0 - x2) * (x1 - x2);
    if (den !== 0) {
      const A = (x2 * (p1 - p0) + x1 * (p0 - p2) + x0 * (p2 - p1)) / den;
      const B = (x2 * x2 * (p0 - p1) + x1 * x1 * (p2 - p0) + x0 * x0 * (p1 - p2)) / den;
      if (A < 0) {
        const xs = -B / (2 * A);
        if (xs > x0 && xs < x2) {
          const vs = interpXY(i, v, xs); const ps = xs * vs;
          if (ps > bp) return { vmp: vs, imp: xs, pmp: ps };
        }
      }
    }
  }
  return { vmp: v[best], imp: i[best], pmp: bp };
}
function interpXY(xs, ys, x, extrap = false) {
  const n = xs.length;
  if (x <= xs[0]) return extrap && n > 1 && xs[1] > xs[0] ? ys[0] + (x - xs[0]) * (ys[1] - ys[0]) / (xs[1] - xs[0]) : ys[0];
  if (x >= xs[n - 1]) return extrap && n > 1 && xs[n - 1] > xs[n - 2] ? ys[n - 1] + (x - xs[n - 1]) * (ys[n - 1] - ys[n - 2]) / (xs[n - 1] - xs[n - 2]) : ys[n - 1];
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
  const t = (x - xs[lo]) / (xs[hi] - xs[lo]); return ys[lo] + t * (ys[hi] - ys[lo]);
}

/** Display curve: V ≥ 0 part of the full curve, resampled uniformly in normalised arc length. */
function sampleCurve(full, points) {
  const { i, v } = full; const n = i.length;
  const voc = Math.max(0, v[0]);
  // Isc: first crossing of v to <= 0
  let kz = n - 1, isc = i[n - 1];
  for (let k = 1; k < n; k++) if (v[k] <= 0) { kz = k; const t = v[k - 1] / (v[k - 1] - v[k]); isc = i[k - 1] + t * (i[k] - i[k - 1]); break; }
  const out = { v: new Float32Array(points), i: new Float32Array(points), p: new Float32Array(points), voc, isc };
  if (voc <= 0 || isc <= 0) return out;
  // polyline (I ascending) clipped at V=0
  const px = [], py = [];
  for (let k = 0; k < kz; k++) { px.push(v[k]); py.push(i[k]); }
  px.push(0); py.push(isc);
  const L = new Float64Array(px.length); let tot = 0;
  for (let k = 1; k < px.length; k++) { tot += Math.hypot((px[k] - px[k - 1]) / voc, (py[k] - py[k - 1]) / isc); L[k] = tot; }
  let j = 0;
  for (let q = 0; q < points; q++) {
    const s = tot * q / (points - 1);
    while (j < px.length - 2 && L[j + 1] < s) j++;
    const t = L[j + 1] > L[j] ? (s - L[j]) / (L[j + 1] - L[j]) : 0;
    const vv = px[j] + t * (px[j + 1] - px[j]), ii = py[j] + t * (py[j + 1] - py[j]);
    // output ordered from V=0 (Isc) to Voc
    const o = points - 1 - q;
    out.v[o] = vv; out.i[o] = ii; out.p[o] = vv * ii;
  }
  return out;
}

function toFull(c) {
  if (c.full) return c.full;
  // build from display arrays (sort by current ascending)
  const idx = Array.from(c.i, (_, k) => k).sort((a, b) => c.i[a] - c.i[b]);
  return { i: Float64Array.from(idx, (k) => c.i[k]), v: Float64Array.from(idx, (k) => c.v[k]) };
}
function finish(full, points = 120) {
  const m = mppFromFull(full); const curve = sampleCurve(full, points);
  return { ...curve, vmp: m.vmp, imp: m.imp, pmp: m.pmp, full };
}

/** Modules in series (common current, voltages add). Bypass behaviour is already inside each module curve. */
export function seriesIV(curves, points = 120) {
  const fulls = curves.map(toFull);
  let top = Infinity, ilm = 0;
  for (const f of fulls) { top = Math.min(top, f.i[f.i.length - 1]); }
  for (const c of curves) ilm = Math.max(ilm, c.isc || 0);
  const n1 = 500, n2 = 40; const g = new Float64Array(n1 + n2);
  const knee = Math.min(top, Math.max(ilm * 1.01, 1e-3));
  for (let k = 0; k < n1; k++) g[k] = knee * k / (n1 - 1);
  for (let k = 1; k <= n2; k++) g[n1 - 1 + k] = knee + (top - knee) * k / n2;
  const grid = g.subarray(0, n1 + n2);
  const v = new Float64Array(grid.length);
  for (const f of fulls) for (let k = 0; k < grid.length; k++) v[k] += interpXY(f.i, f.v, grid[k]);
  return finish({ i: grid, v }, points);
}

/** Strings in parallel (common voltage, currents add). A string above its own Voc contributes 0 A (blocking/fuse — simplification). */
export function parallelIV(curves, points = 120) {
  const fulls = curves.map(toFull);
  let vmax = 0, vmin = Infinity;
  for (const f of fulls) { vmax = Math.max(vmax, f.v[0]); vmin = Math.min(vmin, f.v[f.v.length - 1]); }
  vmin = Math.max(vmin, -0.1 * vmax - 5);
  const n = 600; const vg = new Float64Array(n), ig = new Float64Array(n);
  for (let k = 0; k < n; k++) vg[k] = vmax - (vmax - vmin) * k / (n - 1); // descending V -> ascending I
  for (const f of fulls) {
    const len = f.i.length;
    for (let k = 0; k < n; k++) {
      const V = vg[k];
      if (V >= f.v[0]) continue;
      // find I where f.v(I) = V (v non-increasing in I)
      let lo = 0, hi = len - 1;
      if (V <= f.v[hi]) { ig[k] += f.i[hi]; continue; }
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (f.v[m] >= V) lo = m; else hi = m; }
      const dv = f.v[lo] - f.v[hi]; const t = dv > 0 ? (f.v[lo] - V) / dv : 0;
      ig[k] += f.i[lo] + t * (f.i[hi] - f.i[lo]);
    }
  }
  // enforce monotone I for interpolation consumers
  for (let k = 1; k < n; k++) if (ig[k] < ig[k - 1]) ig[k] = ig[k - 1];
  return finish({ i: ig, v: vg }, points);
}

/** MPP of any curve object (uses full curve when present). */
export function mpp(curve) {
  const m = mppFromFull(toFull(curve));
  return { vmp: m.vmp, imp: m.imp, pmp: m.pmp };
}

/** Current at a given voltage on a curve (A). */
export function currentAtVoltage(curve, V) {
  const f = toFull(curve); const len = f.i.length;
  if (V >= f.v[0]) return 0;
  if (V <= f.v[len - 1]) return f.i[len - 1];
  let lo = 0, hi = len - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (f.v[m] >= V) lo = m; else hi = m; }
  const dv = f.v[lo] - f.v[hi]; const t = dv > 0 ? (f.v[lo] - V) / dv : 0;
  return f.i[lo] + t * (f.i[hi] - f.i[lo]);
}
