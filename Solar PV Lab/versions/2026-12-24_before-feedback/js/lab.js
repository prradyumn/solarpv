// Glue between the 3D scene and the PV model: one shared PVSystem (engine/sim/system.js), the sun / array orientation in the scene,
// per-cell shade from the real geometry (js/shading.js), props on the glass, module overlays (dust, crack, highlight, thermal) and
// the inverter screen.  Screens call set({...}); everything else follows on the next animation frame.  State lives here, so it
// survives a language change.
import * as sc from './scene.js';
import { PVSystem, istToDate, SITE, CRACK, linke } from '../engine/sim/system.js';
import { call } from '../engine/sim/physics.js';
import { computeShade, computeCover, buildBVH } from './shading.js';
import { drawScreen } from './inverterScreen.js';

export const DATES = [[2, 21], [5, 21], [11, 21]];                // 21 Mar, 21 Jun, 21 Dec (month index, day)
export const lab = { sys: new PVSystem(), props: [], listeners: new Set(), out: null, hi: null, thermal: false, shadeKey: '', raf: 0, dustOn: true };
const sys = lab.sys;
export const on = fn => { lab.listeners.add(fn); return () => lab.listeners.delete(fn); };
export function set(patch) {
  const p = {}; for (const k in patch) if (sys.inp[k] !== patch[k]) p[k] = patch[k];
  if (Object.keys(p).length) { sys.set(p); schedule(); }
}
export const get = () => sys.inp;
export function schedule() { if (!lab.raf) lab.raf = requestAnimationFrame(refresh); }
export function refreshNow() { cancelAnimationFrame(lab.raf); lab.raf = 0; refresh(); return lab.out; }

const sunPos = () => call('solarPosition', sys.date, SITE.lat, SITE.lon, SITE.altitude);
const elOf = sp => sp.apparentElevation ?? sp.elevation;
function refresh() {
  lab.raf = 0;
  const inp = sys.inp;
  sc.setArray(inp.tilt, inp.az);
  const sp = sunPos(), el = elOf(sp);
  const cs = el > 0 ? call('clearSky', sp, sys.date, { linkeTurbidity: linke(inp.month), altitude_m: SITE.altitude }) : { dni: 0, dhi: 0 };
  sc.setSun(sp.azimuth, el, cs.dni, cs.dhi);
  const key = [inp.month, inp.day, inp.hour.toFixed(3), inp.tilt, inp.az].join('|');
  if (key !== lab.shadeKey) { lab.shadeKey = key; computeShade(sc.BVH, sc.MODS, sc.sunVector(sp.azimuth, el), sys.inp.shade); sys.touch(); }
  const out = lab.out = sys.update();
  paint(out);
  lab.listeners.forEach(f => { try { f(out); } catch (e) { console.error(e); } });
}
// props on the glass changed (S4)
export function propsChanged() {
  const [w, h] = sc.moduleCellSize(0);
  computeCover(lab.props.map(p => p.o), w, h, sys.inp.cover); sys.touch(); schedule();
}
// IR camera auto-range: from just below the air temperature to a bit above the hottest thing on the roof
export function thermalRange(out) {
  let hi = out.tMod + 22; out.modules.forEach(m => { for (const T of m.cellTemp) if (T + 4 > hi) hi = T + 4; });
  for (const k in out.connectors) hi = Math.max(hi, out.connectors[k] + 4);
  return [Math.floor(out.tAir - 4), Math.ceil(hi)];
}
function paint(out) {
  if (lab.thermal) sc.S.tRange = thermalRange(out);
  const F = new Set(out.faults || []), dust = F.has('dust') && lab.dustOn ? new Float32Array(144).fill(.95) : null;
  sc.MODS.forEach((md, m) => {
    let crack = null; if (F.has('hotspot') && m === CRACK.module) { crack = new Uint8Array(144); crack[CRACK.cell] = 1; }
    sc.setOverlay(m, { dust: m < 4 ? dust : null, crack, temp: out.modules[m].cellTemp, hi: lab.hi ? lab.hi[m] : null });
  });
  sc.tintMc4('S1.pos', F.has('mc4'));
  if (lab.thermal) sc.setThermal(true, out.connectors, thermalRange(out), out.tAir);
  const s = sc.screenTexture(); if (s) { drawScreen(s.canvas, out); s.tex.needsUpdate = true; sc.wake(); }
}
export function setThermal(onOff) { lab.thermal = !!onOff; const o = lab.out; sc.setThermal(lab.thermal, o ? o.connectors : {}, o ? thermalRange(o) : null, o ? o.tAir : 30); if (o) paint(o); }
export function setHighlight(hi) { lab.hi = hi; schedule(); }        // hi: [8][144] 0..1 or null
export function sunPath() {
  const inp = sys.inp, pts = [];
  for (let h = 5; h <= 20; h += .25) { const sp = call('solarPosition', istToDate(inp.month, inp.day, h), SITE.lat, SITE.lon, SITE.altitude); pts.push([sp.azimuth, elOf(sp)]); }
  return pts;
}
export function sunNow() { const sp = sunPos(); return { az: sp.azimuth, el: elOf(sp) }; }
// the morning time (and date) when the water tank's shadow covers the most cells of the array
// The time of year and day when the WATER TANK (and nothing else) shades part of the array the most: rays are cast against a
// tank-only BVH and against the full scene; a moment only counts when the two agree (no neighbour building, no parapet in the
// way) and the shadow covers part of the array, not all of it.  Searched once over the 21st of every month, 06:00-18:00.
let tankBVH = null;
export const forgetTank = () => { tankBVH = null; };
export function tankShadowAt(month, day, hour, tmpT, tmpA, minT = 0) {
  if (!tankBVH) { const occ = []; const o = sc.node('site.tank'); o && o.traverse(m => { if (m.isMesh && m.visible) occ.push(m); }); tankBVH = buildBVH(occ); }
  const sp = call('solarPosition', istToDate(month, day, hour), SITE.lat, SITE.lon);
  if (sp.elevation < 12) return null;
  const v = sc.sunVector(sp.azimuth, sp.elevation);
  computeShade(tankBVH, sc.MODS, v, tmpT);
  let nT = 0, nA = 0; for (let k = 0; k < tmpT.length; k++) nT += tmpT[k];
  if (nT < minT) return { nT, nA: NaN };                                      // the full scene is only traced where the tank shades at all
  computeShade(sc.BVH, sc.MODS, v, tmpA); for (let k = 0; k < tmpA.length; k++) nA += tmpA[k];
  return { nT, nA };
}
export function bestTankShadow() {
  const tT = new Float32Array(8 * 144), tA = new Float32Array(8 * 144); let best = { n: 0, month: 5, day: 21, hour: 7.25 };
  const keep = [sys.inp.tilt, sys.inp.az], fix = () => sc.MODS.forEach(md => md.cells.updateWorldMatrix(true, false));
  sc.setArray(23, 180); fix();                                                // always the lesson's orientation, whatever is on screen now
  try {
  for (const mo of [2, 3, 1, 4, 0, 5, 11, 6, 10, 7, 9, 8]) {                  // the lesson's 21 March first; other months only if it has none
    for (let h = 6; h <= 18; h += .25) {
      const r = tankShadowAt(mo, 21, h, tT, tA, 6); if (!r || r.nT < 6) continue;
      if (r.nA - r.nT > 2 || r.nT > 8 * 144 * .6) continue;                    // something else shades too, or the whole array is dark
      if (r.nT > best.n) best = { n: r.nT, nT: r.nT, month: mo, day: 21, hour: h };
    }
    if (best.n > 0) break;
  }
  best.small = best.hour + .75; let gap = 1e9;                                // later the same morning: a small shadow (a few dozen cells)
  for (let h = best.hour + .25; h <= best.hour + 3; h += .25) { const r = tankShadowAt(best.month, best.day, h, tT, tA, 8); if (!r || r.nT < 8 || r.nA - r.nT > 2) continue; const d = Math.abs(r.nT - 40); if (d < gap) { gap = d; best.small = h; } }
  } finally { sc.setArray(keep[0], keep[1]); fix(); lab.shadeKey = ''; }
  return best;
}
