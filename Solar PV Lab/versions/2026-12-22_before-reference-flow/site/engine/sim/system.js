// The rooftop PV system as one deterministic model: 2 strings x 4 modules (540 Wp generic mono PERC) -> one 4 kW string inverter.
// Inputs (set()):  date (month/day) + IST hour, tilt, surface azimuth, fault, per-cell direct-beam shade from the 3D scene, per-cell
// "cover" (objects lying ON the glass: leaf, dropping, paper), soiling.  update() recomputes only when an input changed and returns
// one plain object the UI reads (meters, inverter screen, curves, cell / connector temperatures).  No DOM, no randomness.
import { call, MODULE, P } from './physics.js';

export const SITE = { lat: 23.03, lon: 72.58, tz: 5.5, altitude: 53 };
export const N_MOD = 8, N_CELL = 144;
export const FAULTS = ['soiling', 'crack', 'fuse', 'mc4'];
export const CRACK = { module: 5, cell: 14 * 6 + 3 };            // M06, row 14, column 3
const MC4_R = 0.8, SOIL = 0.75, INV = { vWindow: [90, 520], vMaxDC: 600, pRated: 4000, efficiency: 0.97 };

// ONE set of site / weather assumptions, used by the live model (update) AND the day / year energy (dailyEnergy), so the live
// watts on screen always add up to "today's kWh".  Sources: the engine's Ahmedabad tables (Linke turbidity from pvlib's SoDa
// LinkeTurbidities.h5, monthly normal max / min air temperature with a diurnal cosine).  Fallbacks only for ?physics=shim.
export const WEATHER = { albedo: 0.2, wind: 2 };
const T_MEAN = [20.5, 23, 27.5, 31.5, 34, 32, 29, 28, 29, 28, 24.5, 21];                     // shim fallback only
export const linke = month => (P.AHMEDABAD_LINKE ? P.AHMEDABAD_LINKE[month] : 4.5);
export const airTemp = (month, hour) => P.airTemperature ? P.airTemperature(month, hour)
  : T_MEAN[month] + 6 * Math.sin(Math.PI * (hour - 9) / 12) * (hour > 5 && hour < 21 ? 1 : 0) - (hour <= 5 || hour >= 21 ? 4 : 0);
// the dailyEnergy options that pin it to the same assumptions as update()
const dayOpts = month => ({ linkeTurbidity: linke(month), albedo: WEATHER.albedo, windSpeed: WEATHER.wind, altitude_m: SITE.altitude,
  tzOffsetHours: SITE.tz, tAirFn: h => airTemp(month, h), inverterOpts: INV, tAir: T_MEAN[month] + 3 /* read by the shim only */ });

export const istToDate = (month, day, hour) => new Date(Date.UTC(2026, month, day, 0, 0) + Math.round((hour - SITE.tz) * 60) * 60000);

// add a series resistance to a public curve (v ascending): v' = v - i R
function addSeriesR(c, R) {
  if (!R) return c;
  const vv = [], ii = [];
  for (let k = 0; k < c.v.length; k++) { const v = c.v[k] - c.i[k] * R; if (v >= 0) { vv.push(v); ii.push(c.i[k]); } }
  // exact v'=0 point
  let isc = ii.length ? ii[0] : 0;
  for (let k = 0; k < c.v.length - 1; k++) { const a = c.v[k] - c.i[k] * R, b = c.v[k + 1] - c.i[k + 1] * R; if (a < 0 && b >= 0) { const f = -a / (b - a); isc = c.i[k] + (c.i[k + 1] - c.i[k]) * f; break; } }
  if (!vv.length || vv[0] > 0) { vv.unshift(0); ii.unshift(isc); }
  const v = Float32Array.from(vv), i = Float32Array.from(ii), p = v.map((x, k) => x * i[k]);
  let b = 0; for (let k = 1; k < p.length; k++) if (p[k] > p[b]) b = k;
  return { v, i, p, voc: c.voc, isc, vmp: v[b], imp: i[b], pmp: p[b] };
}
export function iAt(c, v) {                                       // current of a curve at voltage v
  if (!c || !c.v || c.v.length < 2 || v > c.voc) return 0;
  const n = c.v.length; if (v <= c.v[0]) return c.i[0];
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c.v[m] <= v) lo = m; else hi = m; }
  const f = (v - c.v[lo]) / ((c.v[hi] - c.v[lo]) || 1); return Math.max(0, c.i[lo] + (c.i[hi] - c.i[lo]) * f);
}

export class PVSystem {
  constructor() {
    this.inp = {
      month: 11, day: 21, hour: 12.5, tilt: 20, az: 180, wind: WEATHER.wind,
      fault: null,                                                // one of FAULTS or null
      shade: new Float32Array(N_MOD * N_CELL),                    // direct-beam shade 0..1 per cell (raycast from the 3D scene)
      cover: new Float32Array(N_MOD * N_CELL),                    // objects on the glass 0..1 (blocks beam + diffuse)
    };
    this.ver = 0; this.done = -1; this.out = null; this.cache = new Map(); this.dayCache = new Map();
  }
  set(patch) { for (const k in patch) this.inp[k] = patch[k]; this.ver++; return this; }
  touch() { this.ver++; }                                          // shade / cover arrays were changed in place
  get date() { const i = this.inp; return istToDate(i.month, i.day, i.hour); }

  moduleCurve(cellIrr, tCell, damage) {
    let key = tCell.toFixed(1) + (damage ? 'd' : ''), uni = true;
    for (let c = 1; c < N_CELL; c++) if (Math.abs(cellIrr[c] - cellIrr[0]) > .5) { uni = false; break; }
    key += uni ? 'u' + Math.round(cellIrr[0]) : Array.from(cellIrr, x => Math.round(x)).join(',');
    let m = this.cache.get(key);
    if (!m) {
      m = call('moduleIV', { cellIrr, tCell, cellDamage: damage, points: 120 });
      if (this.cache.size > 64) this.cache.clear();
      this.cache.set(key, m);
    }
    return m;
  }

  update(force = false) {
    if (!force && this.done === this.ver && this.out) return this.out;
    const inp = this.inp, date = this.date;
    const sun = call('solarPosition', date, SITE.lat, SITE.lon, SITE.altitude);
    const cs = sun.elevation > 0 ? call('clearSky', sun, date, { linkeTurbidity: linke(inp.month), altitude_m: SITE.altitude }) : { ghi: 0, dni: 0, dhi: 0 };
    const poa = call('poaIrradiance', { sunPos: sun, ...cs, tilt: inp.tilt, surfaceAzimuth: inp.az, albedo: WEATHER.albedo, model: 'isotropic' });
    const tAir = airTemp(inp.month, inp.hour);
    const tMod = call('cellTemperature', { poaGlobal: poa.poaGlobal, tAir, windSpeed: inp.wind });
    const f = inp.fault, modules = [];
    const diff = poa.poaDiffuse + poa.poaGround;
    for (let m = 0; m < N_MOD; m++) {
      const irr = new Float32Array(N_CELL); let sum = 0;
      const soil = f === 'soiling' && m < 4 ? SOIL : 1;
      for (let c = 0; c < N_CELL; c++) {
        const k = m * N_CELL + c, sh = inp.shade[k], cv = inp.cover[k];
        // quantised to 1/16 steps: fewer distinct cell types = faster moduleIV (engine README tip)
        const q = x => Math.round(x * 16) / 16;
        irr[c] = (poa.poaDirect * (1 - q(sh)) + diff) * (1 - q(cv)) * soil; sum += irr[c];
      }
      let damage = null;
      if (f === 'crack' && m === CRACK.module) { damage = new Float32Array(N_CELL); damage[CRACK.cell] = 1; }
      const curve = this.moduleCurve(irr, tMod, damage);
      modules.push({ curve, irr, gMean: sum / N_CELL, damage });
    }
    let S1 = call('seriesIV', modules.slice(0, 4).map(x => x.curve));
    const S2 = call('seriesIV', modules.slice(4).map(x => x.curve));
    if (f === 'mc4') S1 = addSeriesR(S1, MC4_R);
    const s2Open = f === 'fuse';
    const array = call('parallelIV', s2Open ? [S1] : [S1, S2]);
    const inv = call('inverter', { dcCurve: array, ...INV, gridOk: true });
    const vOp = inv.status === 'ok' ? inv.vOp : 0;
    const iS1 = vOp ? iAt(S1, vOp) : 0, iS2 = vOp && !s2Open ? iAt(S2, vOp) : 0;
    // per-cell temperature (thermal camera): module temperature + heating of cells that DISSIPATE power (reverse biased / hot spot)
    // + a small cooling for cells that get less light.  Capped for display.
    const u = 25 + 6.84 * inp.wind;
    modules.forEach((md, m) => {
      // cell powers at the STRING's operating current (engine: module.at(I)); else at the module's own MPP
      const iop = m < 4 ? iS1 : iS2;
      let cp = md.curve.cellPower;
      if (typeof md.curve.at === 'function' && iop > 0) { try { const op = md.curve.at(iop); if (op && op.cellPower) cp = op.cellPower; md.op = op; } catch (e) {} }
      const t = new Float32Array(N_CELL);
      for (let c = 0; c < N_CELL; c++) {
        const own = tAir + md.irr[c] / u;
        // dissipated watts heat the cell: dT = P / (A_cell * u), A_cell = module area / 144 (teaching model, capped)
        const heat = cp ? Math.min(70, Math.max(0, cp[c]) / (2.583 / 144 * u)) : 0;
        t[c] = own + heat;
      }
      md.cellTemp = t; md.diodeOn = (md.op && md.op.diodeOn) || md.curve.diodeOn || [false, false, false];
      // which way the module would really run inside its string: the string current
      md.iOp = m < 4 ? iS1 : iS2;
    });
    // connectors (string ends at the DCDB): I^2 R heating; a loose MC4 (fault) has R = 0.8 ohm
    const conn = (i, R) => Math.min(98, tAir + 4 + i * i * R * .55 + i * .25);
    const connectors = {
      'S1.pos': conn(iS1, f === 'mc4' ? MC4_R : .004), 'S1.neg': conn(iS1, .004),
      'S2.pos': conn(iS2, .004), 'S2.neg': conn(iS2, .004),
    };
    // inverter warning from the string currents (what a real string inverter reports)
    let code = inv.code && inv.code !== 0 ? String(inv.code) : '', status = inv.status;
    // (no string-current warning code: the content says "no fault code" for every teaching fault; the student reads the currents)
    const today = this.energyToday();
    const out = this.out = {
      date, sun, cs, poa, tAir, tMod, modules, strings: [S1, S2], array, inv, vOp, iS1, iS2, s2Open,
      vocS1: S1.voc, vocS2: S2.voc, connectors, code, status,
      pDC: inv.pDC || 0, pAC: inv.pAC || 0, todayKWh: today.actual, expectedKWh: today.expected, dayKWh: today.day,
      fault: f
    };
    this.done = this.ver;
    return out;
  }

  // full-day clear-sky energy for this date / orientation (fast datasheet model), scaled by the active fault, and how much of it
  // has been produced up to the current hour.
  energyToday() {
    const i = this.inp, key = [i.month, i.day, i.tilt, i.az, i.fault].join('|');
    let d = this.dayCache.get(key);
    if (!d) {
      const r = call('dailyEnergy', { date: istToDate(i.month, i.day, 12), lat: SITE.lat, lon: SITE.lon, tilt: i.tilt, surfaceAzimuth: i.az,
        modulesPerString: 4, strings: 2, stepMin: 15, ...dayOpts(i.month) });
      d = { day: r.kWh, curve: r.curve, factor: this.faultFactor(i.fault) };
      if (this.dayCache.size > 200) this.dayCache.clear();
      this.dayCache.set(key, d);
    }
    // curve points: { hour (A2 engine) | t (shim, hours), pAC }
    const hr = p => p.hour ?? p.t, step = d.curve.length > 1 ? hr(d.curve[1]) - hr(d.curve[0]) : .25;
    let sofar = 0; for (const p of d.curve) if (hr(p) < i.hour) sofar += p.pAC * step;
    return { day: d.day, expected: d.day, actual: sofar / 1000 * d.factor, sofarClean: sofar / 1000 };
  }
  // how much of the clean output a fault leaves (worked out once with the full model at noon, same date / orientation)
  faultFactor(f) {
    if (!f) return 1;
    const key = 'ff' + f + this.inp.month + this.inp.tilt + this.inp.az;
    if (this.dayCache.has(key)) return this.dayCache.get(key);
    const tmp = new PVSystem(); Object.assign(tmp.inp, { month: this.inp.month, day: this.inp.day, hour: 12.5, tilt: this.inp.tilt, az: this.inp.az });
    tmp.energyToday = () => ({ day: 0, expected: 0, actual: 0 });
    const clean = tmp.update(true).pAC; tmp.set({ fault: f }); const bad = tmp.update(true).pAC;
    const r = clean > 1 ? bad / clean : 1; this.dayCache.set(key, r); return r;
  }
  // energy over a whole year for one orientation (12 representative days) — used by the "best tilt / direction" task
  yearKWh(tilt, az) {
    let s = 0;
    for (let m = 0; m < 12; m++) {
      const r = call('dailyEnergy', { date: istToDate(m, 15, 12), lat: SITE.lat, lon: SITE.lon, tilt, surfaceAzimuth: az, modulesPerString: 4, strings: 2, stepMin: 30, ...dayOpts(m) });
      s += r.kWh * [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m];
    }
    return s * .8;                                                 // clear-sky -> typical weather (≈ 80 % of clear-sky days in Gujarat)
  }
}
export { MODULE };
