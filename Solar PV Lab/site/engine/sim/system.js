// The rooftop PV system as one deterministic model: 2 strings x 4 modules (540 Wp generic mono PERC) -> one 4 kW string inverter.
// Inputs (set()):  date (month/day) + IST hour, tilt, surface azimuth, fault, per-cell direct-beam shade from the 3D scene, per-cell
// "cover" (objects lying ON the glass: leaf, dropping, paper), soiling.  update() recomputes only when an input changed and returns
// one plain object the UI reads (meters, inverter screen, curves, cell / connector temperatures).  No DOM, no randomness.
import { call, MODULE, P } from './physics.js';

export const SITE = { lat: 23.03, lon: 72.58, tz: 5.5, altitude: 53 };
export const N_MOD = 8, N_CELL = 144;
export const FAULTS = ['soiling', 'crack', 'fuse', 'mc4'];
// fault bank of the lesson's troubleshooting mission (reference flow): engine-level faults are applied here; tankShade and
// orientation are real geometry (time of day / tilt + direction) set by the mission, so they are not in this list.
//   dust = soiled string-1 modules · hotspot = damaged cell (M06) · open = string 2 open (unplugged MC4) · inverter = not feeding AC
//   cloud = thick cloud (environmental) · highTemp = hot, still afternoon (environmental) · mc4 = loose connector (kept for tests)
export const ENGINE_FAULTS = ['dust', 'hotspot', 'open', 'inverter', 'cloud', 'highTemp', 'mc4'];
const ALIAS = { soiling: 'dust', crack: 'hotspot', fuse: 'open' };
export const DEFAULT_TOPO = [[0, 1, 2, 3], [4, 5, 6, 7]];
export const INVERTER = INV_PUBLIC();
function INV_PUBLIC() { return { vWindow: [90, 520], vMaxDC: 600, pRated: 4000, efficiency: 0.97 }; }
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
      month: 11, day: 21, hour: 12.5, tilt: 23, az: 180, wind: WEATHER.wind,
      fault: null,                                                // legacy single fault (one of FAULTS) — merged into faults
      faults: [],                                                 // active faults (ENGINE_FAULTS, aliases allowed)
      topo: DEFAULT_TOPO,                                         // strings of module indices wired to the inverter ([] = nothing wired)
      invOn: true,                                                // inverter switched on (installation: off until the safe switch-on)
      gPOA: null,                                                 // test condition: uniform plane-of-array irradiance W/m² (no shade)
      tCell: null,                                                // test condition: cell temperature °C
      shade: new Float32Array(N_MOD * N_CELL),                    // direct-beam shade 0..1 per cell (raycast from the 3D scene)
      cover: new Float32Array(N_MOD * N_CELL),                    // objects on the glass 0..1 (blocks beam + diffuse)
    };
    this.ver = 0; this.done = -1; this.out = null; this.cache = new Map(); this.dayCache = new Map();
  }
  set(patch) { for (const k in patch) this.inp[k] = patch[k]; this.ver++; return this; }
  touch() { this.ver++; }                                          // shade / cover arrays were changed in place
  get date() { const i = this.inp; return istToDate(i.month, i.day, i.hour); }
  faultSet() { const s = new Set((this.inp.faults || []).map(f => ALIAS[f] || f)); if (this.inp.fault) s.add(ALIAS[this.inp.fault] || this.inp.fault); return s; }

  moduleCurve(cellIrr, tCell, damage) {
    let key = tCell.toFixed(1) + (damage ? 'd' : ''), uni = true;
    for (let c = 1; c < N_CELL; c++) if (Math.abs(cellIrr[c] - cellIrr[0]) > .5) { uni = false; break; }
    key += uni ? 'u' + Math.round(cellIrr[0]) : Array.from(cellIrr, x => Math.round(x)).join(',');
    let m = this.cache.get(key);
    if (!m) {
      m = call('moduleIV', { cellIrr, tCell, cellDamage: damage, points: 120 });
      if (this.cache.size > 96) this.cache.clear();
      this.cache.set(key, m);
    }
    return m;
  }

  update(force = false) {
    if (!force && this.done === this.ver && this.out) return this.out;
    const inp = this.inp, date = this.date, F = this.faultSet();
    const sun = call('solarPosition', date, SITE.lat, SITE.lon, SITE.altitude);
    let cs = sun.elevation > 0 ? call('clearSky', sun, date, { linkeTurbidity: linke(inp.month), altitude_m: SITE.altitude }) : { ghi: 0, dni: 0, dhi: 0 };
    if (F.has('cloud') && sun.elevation > 0) cs = { ghi: cs.ghi * .5, dni: cs.dni * .35, dhi: cs.dhi * 1.7 };      // thick cloud: beam mostly blocked, more diffuse
    let poa = call('poaIrradiance', { sunPos: sun, ...cs, tilt: inp.tilt, surfaceAzimuth: inp.az, albedo: WEATHER.albedo, model: 'isotropic' });
    const test = inp.gPOA != null;
    if (test) poa = { ...poa, poaGlobal: inp.gPOA, poaDirect: inp.gPOA, poaDiffuse: 0, poaGround: 0 };
    const tAir = airTemp(inp.month, inp.hour) + (F.has('highTemp') ? 6 : 0);
    const wind = F.has('highTemp') ? 0.3 : inp.wind;
    let tMod = call('cellTemperature', { poaGlobal: poa.poaGlobal, tAir, windSpeed: wind });
    if (inp.tCell != null) tMod = inp.tCell;
    const modules = [];
    const diff = poa.poaDiffuse + poa.poaGround;
    const q = x => Math.round(x * 16) / 16;                       // quantised to 1/16 steps: fewer distinct cell types = faster moduleIV
    for (let m = 0; m < N_MOD; m++) {
      const irr = new Float32Array(N_CELL); let sum = 0;
      const soil = F.has('dust') && m < 4 ? SOIL : 1;
      for (let c = 0; c < N_CELL; c++) {
        const k = m * N_CELL + c, sh = test ? 0 : inp.shade[k], cv = inp.cover[k];
        irr[c] = (poa.poaDirect * (1 - q(sh)) + diff) * (1 - q(cv)) * soil; sum += irr[c];
      }
      let damage = null;
      if (F.has('hotspot') && m === CRACK.module) { damage = new Float32Array(N_CELL); damage[CRACK.cell] = 1; }
      const curve = this.moduleCurve(irr, tMod, damage);
      modules.push({ curve, irr, gMean: sum / N_CELL, damage });
    }
    // strings as wired (topology); string 2 open = its MC4 unplugged
    const topo = (inp.topo || []).filter(s => s.length);
    const strings = topo.map((s, k) => {
      let c = call('seriesIV', s.map(m => modules[m].curve));
      if (k === 0 && F.has('mc4')) c = addSeriesR(c, MC4_R);
      return { mods: s, curve: c, open: k === 1 && F.has('open') };
    });
    const live = strings.filter(s => !s.open);
    const array = live.length ? (live.length === 1 ? live[0].curve : call('parallelIV', live.map(s => s.curve))) : null;
    const gridOk = !F.has('inverter');
    const inv = inp.invOn && array ? call('inverter', { dcCurve: array, ...INV, gridOk }) : { status: inp.invOn ? 'night' : 'off', vOp: 0, iOp: 0, pDC: 0, pAC: 0, code: 0 };
    const vOp = inv.status === 'ok' ? inv.vOp : 0;
    strings.forEach(s => { s.i = vOp && !s.open ? iAt(s.curve, vOp) : 0; s.voc = s.open ? 0 : s.curve.voc; });
    const S1 = strings[0] ? strings[0].curve : null, S2 = strings[1] ? strings[1].curve : null;
    const iS1 = strings[0] ? strings[0].i : 0, iS2 = strings[1] ? strings[1].i : 0;
    const strOf = m => strings.findIndex(s => s.mods.includes(m));
    // per-cell temperature (thermal camera): module temperature + heating of cells that DISSIPATE power (reverse biased / hot spot)
    const u = 25 + 6.84 * wind;
    modules.forEach((md, m) => {
      const k = strOf(m), iop = k >= 0 ? strings[k].i : 0;
      let cp = md.curve.cellPower;
      if (typeof md.curve.at === 'function' && iop > 0) { try { const op = md.curve.at(iop); if (op && op.cellPower) cp = op.cellPower; md.op = op; } catch (e) {} }
      const t = new Float32Array(N_CELL);
      const base = inp.tCell != null ? inp.tCell : null;
      for (let c = 0; c < N_CELL; c++) {
        const own = base != null ? base : tAir + md.irr[c] / u;
        const heat = cp ? Math.min(70, Math.max(0, cp[c]) / (2.583 / 144 * u)) : 0;
        t[c] = own + heat;
      }
      md.cellTemp = t; md.diodeOn = (md.op && md.op.diodeOn) || md.curve.diodeOn || [false, false, false];
      md.iOp = iop;
    });
    const conn = (i, R) => Math.min(98, tAir + 4 + i * i * R * .55 + i * .25);
    const connectors = {
      'S1.pos': conn(iS1, F.has('mc4') ? MC4_R : .004), 'S1.neg': conn(iS1, .004),
      'S2.pos': conn(iS2, .004), 'S2.neg': conn(iS2, .004),
    };
    const code = inv.code && inv.code !== 0 ? String(inv.code) : '', status = inv.status;
    const today = test ? { actual: 0, expected: 0, day: 0 } : this.energyToday();
    const pvAvail = array ? call('mpp', array).pmp || 0 : 0;
    const out = this.out = {
      date, sun, cs, poa, tAir, tMod, modules, strings, array, inv, vOp, iS1, iS2, s2Open: F.has('open'), S1, S2,
      vocS1: S1 ? S1.voc : 0, vocS2: S2 && !F.has('open') ? S2.voc : 0, connectors, code, status, pvAvail,
      vDC: inv.vOp || 0, iDC: inv.iOp || 0,
      pDC: inv.pDC || 0, pAC: inv.pAC || 0, todayKWh: today.actual, expectedKWh: today.expected, dayKWh: today.day,
      fault: inp.fault, faults: [...F]
    };
    this.done = this.ver;
    return out;
  }

  // what the same system would give right now with nothing wrong: no faults, no shade, as built (23° south), inverter on.
  // tilt / direction: the reference orientation, so a wrongly set array shows as a loss too.
  expectedNow() {
    const i = this.inp, key = ['ex', i.month, i.day, i.hour.toFixed(2)].join('|');
    if (this.dayCache.has(key)) return this.dayCache.get(key);
    const tmp = new PVSystem(); Object.assign(tmp.inp, { month: i.month, day: i.day, hour: i.hour, tilt: 23, az: 180 });
    tmp.energyToday = () => ({ day: 0, expected: 0, actual: 0 });
    const o = tmp.update(true), r = { pDC: o.pDC, pAC: o.pAC, poa: o.poa.poaGlobal };
    this.dayCache.set(key, r); return r;
  }

  // what a healthy system gives in the weather there is right now: thick cloud and a hot still day stay in, everything repairable is out.
  // This is the number a repaired system is compared with (clear-sky expectedNow() would call a healthy system on a cloudy day 'low').
  expectedWeather() {
    const i = this.inp, wx = [...this.faultSet()].filter(f => f === 'cloud' || f === 'highTemp').sort(); if (!wx.length) return this.expectedNow();
    const key = ['ew', i.month, i.day, i.hour.toFixed(2), wx].join('|'); if (this.dayCache.has(key)) return this.dayCache.get(key);
    const tmp = new PVSystem(); Object.assign(tmp.inp, { month: i.month, day: i.day, hour: i.hour, tilt: 23, az: 180, faults: wx });
    tmp.energyToday = () => ({ day: 0, expected: 0, actual: 0 });
    const o = tmp.update(true), r = { pDC: o.pDC, pAC: o.pAC, poa: o.poa.poaGlobal };
    this.dayCache.set(key, r); return r;
  }

  // full-day clear-sky energy for this date / orientation (fast datasheet model), scaled by the active faults, and how much of it
  // has been produced up to the current hour.
  energyToday() {
    const i = this.inp, fk = [...this.faultSet()].sort().join(','), key = [i.month, i.day, i.tilt, i.az, fk, i.invOn, (i.topo || []).length].join('|');
    let d = this.dayCache.get(key);
    if (!d) {
      const r = call('dailyEnergy', { date: istToDate(i.month, i.day, 12), lat: SITE.lat, lon: SITE.lon, tilt: i.tilt, surfaceAzimuth: i.az,
        modulesPerString: 4, strings: 2, stepMin: 15, ...dayOpts(i.month) });
      const wired = (i.topo || []).length && i.invOn ? 1 : 0;
      d = { day: r.kWh, curve: r.curve, factor: wired * this.faultFactor(fk) };
      if (this.dayCache.size > 200) this.dayCache.clear();
      this.dayCache.set(key, d);
    }
    const hr = p => p.hour ?? p.t, step = d.curve.length > 1 ? hr(d.curve[1]) - hr(d.curve[0]) : .25;
    let sofar = 0; for (const p of d.curve) if (hr(p) < i.hour) sofar += p.pAC * step;
    return { day: d.day, expected: d.day, actual: sofar / 1000 * d.factor, sofarClean: sofar / 1000 };
  }
  // how much of the clean output the faults leave (worked out once with the full model at noon, same date / orientation)
  faultFactor(fk) {
    if (!fk) return 1;
    const key = 'ff' + fk + this.inp.month + this.inp.tilt + this.inp.az;
    if (this.dayCache.has(key)) return this.dayCache.get(key);
    const tmp = new PVSystem(); Object.assign(tmp.inp, { month: this.inp.month, day: this.inp.day, hour: 12.5, tilt: this.inp.tilt, az: this.inp.az });
    tmp.energyToday = () => ({ day: 0, expected: 0, actual: 0 });
    const clean = tmp.update(true).pAC; tmp.set({ faults: fk.split(',') }); const bad = tmp.update(true).pAC;
    const r = clean > 1 ? bad / clean : 1; this.dayCache.set(key, r); return r;
  }
  // energy over a whole year for one orientation (12 representative days) — used by the "best tilt / direction" task
  yearKWh(tilt, az) {
    const key = 'y' + tilt + '|' + az; if (this.dayCache.has(key)) return this.dayCache.get(key);
    let s = 0;
    for (let m = 0; m < 12; m++) {
      const r = call('dailyEnergy', { date: istToDate(m, 15, 12), lat: SITE.lat, lon: SITE.lon, tilt, surfaceAzimuth: az, modulesPerString: 4, strings: 2, stepMin: 30, ...dayOpts(m) });
      s += r.kWh * [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m];
    }
    s *= .8; this.dayCache.set(key, s); return s;                  // clear-sky -> typical weather (≈ 80 % of clear-sky days in Gujarat)
  }
  // energy for one day at one orientation (the "best for the whole day" goal)
  dayKWhAt(tilt, az) {
    const i = this.inp, key = ['d', i.month, i.day, tilt, az].join('|'); if (this.dayCache.has(key)) return this.dayCache.get(key);
    const r = call('dailyEnergy', { date: istToDate(i.month, i.day, 12), lat: SITE.lat, lon: SITE.lon, tilt, surfaceAzimuth: az, modulesPerString: 4, strings: 2, stepMin: 30, ...dayOpts(i.month) });
    this.dayCache.set(key, r.kWh); return r.kWh;
  }
}

// ---- wiring topology (bench + roof practicals): terminals joined by cables -> strings from IN+ to IN− -------------------------------
// terms: module ids ('A','B' / 'M1'..'M8'), cables: [[t1, t2], ...] with terminals like 'M3+', 'M3-', 'IN+', 'IN-'.
// Returns { valid, code, series, parallel, strings: [[ids...]...] }. code: empty | incomplete | unused | short | reversed | mismatch | ok
export function topology(ids, cables) {
  if (!cables.length) return { valid: false, code: 'empty', series: 0, parallel: 0, strings: [] };
  const par = {}, f = x => (par[x] = par[x] ?? x, par[x] === x ? x : (par[x] = f(par[x]))), u = (a, b) => { par[f(a)] = f(b); };
  for (const [a, b] of cables) u(a, b);
  const P = f('IN+'), N = f('IN-');
  if (P === N) return { valid: false, code: 'short', series: 0, parallel: 0, strings: [] };
  for (const id of ids) if (f(id + '+') === f(id + '-')) return { valid: false, code: 'short', series: 0, parallel: 0, strings: [] };
  for (const id of ids) if (f(id + '-') === P || f(id + '+') === N) return { valid: false, code: 'reversed', series: 0, parallel: 0, strings: [] };
  const strings = [], used = new Set();
  const starts = ids.filter(id => f(id + '+') === P);
  for (const s of starts) {
    const path = [s]; used.add(s); let cur = s, ok = false;
    for (let g = 0; g < ids.length; g++) {
      const net = f(cur + '-');
      if (net === N) { ok = true; break; }
      const nx = ids.filter(id => !used.has(id) && f(id + '+') === net);
      if (nx.length !== 1) break;
      cur = nx[0]; used.add(cur); path.push(cur);
    }
    if (ok) strings.push(path);
  }
  if (!strings.length) return { valid: false, code: 'incomplete', series: 0, parallel: 0, strings: [] };
  const len = strings[0].length;
  if (strings.some(s => s.length !== len)) return { valid: false, code: 'mismatch', series: 0, parallel: strings.length, strings };
  if (used.size < ids.length || strings.reduce((a, s) => a + s.length, 0) < ids.length) {
    const loose = ids.some(id => cables.some(c => c.includes(id + '+') || c.includes(id + '-')) && !strings.some(s => s.includes(id)));
    return { valid: false, code: loose ? 'incomplete' : 'unused', series: len, parallel: strings.length, strings };
  }
  return { valid: true, code: 'ok', series: len, parallel: strings.length, strings };
}
export { MODULE };
