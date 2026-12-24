// Physics SHIM — same API as engine/physics/index.js (contracts/engine-api.md), simple but physically sensible approximations.
// Used only until A2's engine is present (engine/sim/physics.js picks the real one when it loads and passes a smoke test).
// Pure ES module, no DOM, no dependencies.  Angles in degrees, azimuth from north clockwise.
const D2R = Math.PI / 180, R2D = 180 / Math.PI;

// ---- sun position (NOAA solar calculator equations; ~0.01° — good enough for a stand-in) -------------------------------------
export function solarPosition(date, lat, lon, altitude_m = 50) {
  const jd = date.getTime() / 86400000 + 2440587.5, T = (jd - 2451545) / 36525;
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(M * D2R) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M * D2R) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * D2R) * 0.000289;
  const trueLong = L0 + C, omega = 125.04 - 1934.136 * T, lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * D2R);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60, eps = eps0 + 0.00256 * Math.cos(omega * D2R);
  const decl = Math.asin(Math.sin(eps * D2R) * Math.sin(lambda * D2R)) * R2D;
  const y = Math.tan(eps / 2 * D2R) ** 2;
  const eqTime = 4 * R2D * (y * Math.sin(2 * L0 * D2R) - 2 * e * Math.sin(M * D2R) + 4 * e * y * Math.sin(M * D2R) * Math.cos(2 * L0 * D2R)
    - 0.5 * y * y * Math.sin(4 * L0 * D2R) - 1.25 * e * e * Math.sin(2 * M * D2R));
  const utcMin = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  let tst = (utcMin + eqTime + 4 * lon) % 1440; if (tst < 0) tst += 1440;
  let ha = tst / 4 - 180; if (ha < -180) ha += 360;
  const cz = Math.sin(lat * D2R) * Math.sin(decl * D2R) + Math.cos(lat * D2R) * Math.cos(decl * D2R) * Math.cos(ha * D2R);
  const zenith = Math.acos(Math.max(-1, Math.min(1, cz))) * R2D;
  let az;
  const sz = Math.sin(zenith * D2R);
  if (sz > 1e-6) {
    const ca = ((Math.sin(lat * D2R) * cz) - Math.sin(decl * D2R)) / (Math.cos(lat * D2R) * sz);
    const a = Math.acos(Math.max(-1, Math.min(1, ca))) * R2D;
    az = ha > 0 ? (a + 180) % 360 : (540 - a) % 360;
  } else az = lat > 0 ? 180 : 0;
  const elevation = 90 - zenith;
  // refraction (NOAA)
  let refr = 0;
  if (elevation <= 85) {
    const te = Math.tan(elevation * D2R);
    if (elevation > 5) refr = 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5;
    else if (elevation > -0.575) refr = 1735 + elevation * (-518.2 + elevation * (103.4 + elevation * (-12.79 + elevation * 0.711)));
    else refr = -20.772 / te;
    refr /= 3600;
  }
  return { zenith, apparentZenith: zenith - refr, elevation: elevation + refr, azimuth: az };
}

// ---- clear sky (Ineichen-Perez) ---------------------------------------------------------------------------------------------------
const doy = d => Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000);
export function clearSky(sunPos, date, { linkeTurbidity = 4.5, altitude_m = 50 } = {}) {
  const z = sunPos.apparentZenith;
  if (!(z < 90)) return { ghi: 0, dni: 0, dhi: 0 };
  const cz = Math.cos(z * D2R);
  const amRel = 1 / (cz + 0.50572 * (96.07995 - z) ** -1.6364);
  const am = amRel * Math.exp(-altitude_m / 8434.5);
  const I0 = 1366.1 * (1 + 0.033 * Math.cos(2 * Math.PI * doy(date) / 365));
  const TL = linkeTurbidity, fh1 = Math.exp(-altitude_m / 8000), fh2 = Math.exp(-altitude_m / 1250);
  const cg1 = 5.09e-5 * altitude_m + 0.868, cg2 = 3.92e-5 * altitude_m + 0.0387;
  let ghi = cg1 * I0 * cz * Math.exp(-cg2 * am * (fh1 + fh2 * (TL - 1))) * Math.exp(0.01 * am ** 1.8);
  ghi = Math.max(0, ghi);
  const b = 0.664 + 0.163 / fh1;
  const bnci = b * Math.exp(-0.09 * am * (TL - 1)) * I0;
  const bnci2 = ghi * (1 - (0.1 - 0.2 * Math.exp(-TL)) / (0.1 + 0.882 / fh1)) / cz;
  const dni = Math.max(0, Math.min(bnci, bnci2));
  const dhi = Math.max(0, ghi - dni * cz);
  return { ghi, dni, dhi };
}

// ---- plane of array (isotropic sky, physical-ish IAM on beam) ------------------------------------------------------------------
const iam = aoi => { if (aoi >= 90) return 0; const c = Math.cos(aoi * D2R); return Math.max(0, 1 - 0.05 * (1 / Math.max(c, 0.05) - 1)); };
export function poaIrradiance({ sunPos, ghi, dni, dhi, tilt, surfaceAzimuth, albedo = 0.2 }) {
  const z = sunPos.apparentZenith ?? sunPos.zenith, za = sunPos.azimuth;
  const caoi = Math.cos(z * D2R) * Math.cos(tilt * D2R) + Math.sin(z * D2R) * Math.sin(tilt * D2R) * Math.cos((za - surfaceAzimuth) * D2R);
  const aoi = Math.acos(Math.max(-1, Math.min(1, caoi))) * R2D;
  const poaDirect = z < 90 ? Math.max(0, dni * caoi) * iam(aoi) : 0;
  const poaDiffuse = Math.max(0, dhi * (1 + Math.cos(tilt * D2R)) / 2);
  const poaGround = Math.max(0, ghi * albedo * (1 - Math.cos(tilt * D2R)) / 2);
  return { poaGlobal: poaDirect + poaDiffuse + poaGround, poaDirect, poaDiffuse, poaGround, aoi };
}

export function cellTemperature({ poaGlobal, tAir, windSpeed = 1 }) { return tAir + poaGlobal / (25 + 6.84 * windSpeed); }

// ---- module ------------------------------------------------------------------------------------------------------------------------
// Per "virtual cell" (144 in series, 3 substrings x 48; see contracts/scene-manifest.md) single diode, fitted to the datasheet below.
const CELL = { a: 0.0178, Rs: 0.0004, Rsh: 5, I0: 5.44106e-8, IphRef: 13.8611, vbr: -20, bA: 0.002, bM: 3 };
export const MODULE = {
  cellsInSeries: 144, substrings: 3, Pmp: 540, Vmp: 41.6, Imp: 12.99, Voc: 49.6, Isc: 13.86, alphaIsc: 0.048, betaVoc: -0.27, gammaPmp: -0.35,
  cellParams: CELL, shim: true
};
const VOC_CELL = MODULE.Voc / 144;

// cell voltage (V) at current I for photocurrent Iph and temperature t (Bishop reverse bias, solved by bisection on the junction voltage)
function cellV(I, Iph, t) {
  const a = CELL.a * (t + 273.15) / 298.15;
  let lo = CELL.vbr + 1e-3, hi = 0.8;
  const f = vd => Iph - CELL.I0 * (Math.exp(vd / a) - 1) - vd / CELL.Rsh * (1 + CELL.bA * (1 - vd / CELL.vbr) ** -CELL.bM) - I;
  if (f(lo) < 0) return lo - I * CELL.Rs;                // beyond breakdown
  for (let k = 0; k < 44; k++) { const m = (lo + hi) / 2; if (f(m) > 0) lo = m; else hi = m; }
  return lo - I * CELL.Rs;
}
const tempShift = t => MODULE.betaVoc / 100 * VOC_CELL * (t - 25);   // V per cell

export function moduleIV({ cellIrr, tCell = 25, bypassFault = [false, false, false], cellDamage = null, points = 120 }) {
  const n = 144, tArr = typeof tCell === 'number' ? null : tCell;
  const iph = new Float32Array(n);
  let maxIph = 0;
  for (let c = 0; c < n; c++) {
    const g = Math.max(0, cellIrr[c] || 0), t = tArr ? tArr[c] : tCell;
    let v = CELL.IphRef * g / 1000 * (1 + MODULE.alphaIsc / 100 * (t - 25));
    if (cellDamage && cellDamage[c]) v *= 1 - 0.6 * cellDamage[c];
    iph[c] = v; if (v > maxIph) maxIph = v;
  }
  const P = points, Imax = Math.max(0.05, maxIph * 1.02);
  const I = new Float32Array(P); for (let k = 0; k < P; k++) I[k] = Imax * k / (P - 1);
  // unique cells -> V(I) arrays
  const cache = new Map(), cellCurve = new Array(n);
  for (let c = 0; c < n; c++) {
    const t = tArr ? tArr[c] : tCell, key = Math.round(iph[c] * 1000) + ':' + Math.round(t * 10);
    let arr = cache.get(key);
    if (!arr) { arr = new Float32Array(P); const sh = tempShift(t); for (let k = 0; k < P; k++) arr[k] = cellV(I[k], iph[c], t) + (I[k] < iph[c] ? sh : 0); cache.set(key, arr); }
    cellCurve[c] = arr;
  }
  // substrings: columns 2k, 2k+1 (cell index = r*6 + c)
  const sub = [new Float32Array(P), new Float32Array(P), new Float32Array(P)], subRaw = [new Float32Array(P), new Float32Array(P), new Float32Array(P)];
  for (let c = 0; c < n; c++) { const s = Math.floor((c % 6) / 2), a = cellCurve[c], r = subRaw[s]; for (let k = 0; k < P; k++) r[k] += a[k]; }
  for (let s = 0; s < 3; s++) for (let k = 0; k < P; k++) sub[s][k] = bypassFault[s] ? subRaw[s][k] : Math.max(subRaw[s][k], -0.5);
  const V = new Float32Array(P); for (let k = 0; k < P; k++) V[k] = sub[0][k] + sub[1][k] + sub[2][k];
  const curve = finishCurve(I, V);
  // operating point at MPP: which diodes conduct, cell powers
  const imp = curve.imp, cellPower = new Float32Array(n), diodeOn = [false, false, false];
  const at = (arr, i) => interp(I, arr, i);
  const subI = [imp, imp, imp];
  for (let s = 0; s < 3; s++) {
    if (!bypassFault[s] && at(subRaw[s], imp) < -0.5) {
      diodeOn[s] = true;
      // substring current where its own voltage = -0.5 V (the rest of the module current flows through the diode)
      let lo = 0, hi = imp; for (let it = 0; it < 30; it++) { const m = (lo + hi) / 2; if (at(subRaw[s], m) > -0.5) lo = m; else hi = m; }
      subI[s] = lo;
    }
  }
  for (let c = 0; c < n; c++) { const s = Math.floor((c % 6) / 2), i = subI[s]; cellPower[c] = -at(cellCurve[c], i) * i; }
  return Object.assign(curve, { cellPower, diodeOn, _I: I, _V: V });
}
function interp(xs, ys, x) {                         // xs ascending
  const n = xs.length; if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
  const f = (x - xs[lo]) / (xs[hi] - xs[lo]); return ys[lo] + (ys[hi] - ys[lo]) * f;
}
// I ascending, V(I) descending -> public curve (v ascending, only v >= 0) + full internal arrays
function finishCurve(I, V) {
  const P = I.length, vv = [], ii = [];
  for (let k = P - 1; k >= 0; k--) {
    if (V[k] < 0) continue;
    vv.push(V[k]); ii.push(I[k]);
  }
  // add the exact short-circuit point
  let isc = 0;
  for (let k = 0; k < P - 1; k++) if (V[k] >= 0 && V[k + 1] < 0) { isc = I[k] + (I[k + 1] - I[k]) * V[k] / (V[k] - V[k + 1]); break; }
  if (V[P - 1] >= 0) isc = I[P - 1];
  // vv is built from high current (low V) to low current (high V): reverse to ascending V
  const v = new Float32Array(vv.length + 1), i = new Float32Array(vv.length + 1), p = new Float32Array(vv.length + 1);
  v[0] = 0; i[0] = isc; p[0] = 0;
  for (let k = 0; k < vv.length; k++) { v[k + 1] = vv[k]; i[k + 1] = ii[k]; p[k + 1] = vv[k] * ii[k]; }
  // ensure v ascending (drop non-monotonic duplicates)
  const m = mpp({ v, i, p });
  return { v, i, p, voc: Math.max(0, V[0]), isc, vmp: m.vmp, imp: m.imp, pmp: m.pmp };
}
export function mpp(curve) {
  let b = 0; for (let k = 1; k < curve.p.length; k++) if (curve.p[k] > curve.p[b]) b = k;
  return { vmp: curve.v[b] || 0, imp: curve.i[b] || 0, pmp: Math.max(0, curve.p[b] || 0) };
}

// series: common current grid, voltages add (curves keep their own bypass clamps in _V)
export function seriesIV(curves) {
  const P = 160; let Imax = 0; curves.forEach(c => { Imax = Math.max(Imax, c._I ? c._I[c._I.length - 1] : c.isc); });
  const I = new Float32Array(P), V = new Float32Array(P);
  for (let k = 0; k < P; k++) I[k] = Imax * k / (P - 1);
  for (const c of curves) {
    if (c._I) for (let k = 0; k < P; k++) V[k] += interp(c._I, c._V, I[k]);
    else { const ia = Array.from(c.i).reverse(), va = Array.from(c.v).reverse(); for (let k = 0; k < P; k++) V[k] += I[k] > c.isc ? -1.5 : interp(ia, va, I[k]); }
  }
  return Object.assign(finishCurve(I, V), { _I: I, _V: V });
}
// parallel: common voltage grid, currents add (a string never feeds current backwards here: blocking assumption)
export function parallelIV(curves) {
  const P = 200, Vmax = Math.max(0, ...curves.map(c => c.voc));
  const v = new Float32Array(P), i = new Float32Array(P), p = new Float32Array(P);
  for (let k = 0; k < P; k++) {
    const x = Vmax * k / (P - 1); let s = 0;
    for (const c of curves) if (c.v.length > 1 && x <= c.voc) s += interp(c.v, c.i, x);
    v[k] = x; i[k] = s; p[k] = x * s;
  }
  const m = mpp({ v, i, p });
  return { v, i, p, voc: Vmax, isc: i[0], vmp: m.vmp, imp: m.imp, pmp: m.pmp };
}
export function inverter({ dcCurve, vWindow = [160, 500], vMaxDC = 600, pRated = 4000, efficiency = 0.97, gridOk = true }) {
  const z = { vOp: 0, iOp: 0, pDC: 0, pAC: 0 };
  if (!gridOk) return { status: 'grid_fault', code: 'E-GRID', ...z };
  if (!dcCurve || dcCurve.voc < 1 || dcCurve.pmp < 5) return { status: 'night', code: '', ...z, vOp: dcCurve ? dcCurve.voc : 0 };
  if (dcCurve.voc > vMaxDC) return { status: 'over_voltage', code: 'E-OV', ...z, vOp: dcCurve.voc };
  if (dcCurve.voc < vWindow[0]) return { status: 'low_voltage', code: 'W-LOWV', ...z, vOp: dcCurve.voc };
  let b = -1; for (let k = 0; k < dcCurve.p.length; k++) { const v = dcCurve.v[k]; if (v < vWindow[0] || v > vWindow[1]) continue; if (b < 0 || dcCurve.p[k] > dcCurve.p[b]) b = k; }
  if (b < 0) return { status: 'low_voltage', code: 'W-LOWV', ...z, vOp: dcCurve.voc };
  const pDC = dcCurve.p[b], pAC = Math.min(pRated, pDC * efficiency);
  return { status: 'ok', code: '', vOp: dcCurve.v[b], iOp: dcCurve.i[b], pDC, pAC };
}

// fast daily energy: datasheet power model (no per-cell IV) unless shadeFn is given (then a light per-module model)
export function dailyEnergy({ date, lat, lon, tilt, surfaceAzimuth, modulesPerString = 4, strings = 2, stepMin = 15, shadeFn = null, tAir = 30, efficiency = 0.97 }) {
  const curve = []; let wh = 0;
  const day = new Date(date.getTime()); const y = day.getUTCFullYear(), m = day.getUTCMonth(), d = day.getUTCDate();
  const n = modulesPerString * strings;
  for (let min = 0; min < 1440; min += stepMin) {
    const t = new Date(Date.UTC(y, m, d, 0, 0) + (min - 330) * 60000);   // local IST minutes -> UTC
    const sp = solarPosition(t, lat, lon);
    if (sp.elevation <= 0) { curve.push({ t: min / 60, pAC: 0 }); continue; }
    const cs = clearSky(sp, t), poa = poaIrradiance({ sunPos: sp, ...cs, tilt, surfaceAzimuth });
    let G = poa.poaGlobal;
    let f = 1;
    if (shadeFn) { const sh = shadeFn(sp); if (sh) { let s = 0; for (let k = 0; k < sh.length; k++) s += sh[k]; f = 1 - s / sh.length * (poa.poaDirect / Math.max(1, G)); } }
    const tc = cellTemperature({ poaGlobal: G, tAir, windSpeed: 1 });
    const pdc = n * MODULE.Pmp * G / 1000 * (1 + MODULE.gammaPmp / 100 * (tc - 25)) * f;
    const pac = Math.max(0, Math.min(4000, pdc * efficiency));
    curve.push({ t: min / 60, pAC: pac }); wh += pac * stepMin / 60;
  }
  return { kWh: wh / 1000, curve };
}
