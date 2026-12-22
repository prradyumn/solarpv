// Glue between the 3D scene and the PV model: one shared PVSystem (engine/sim/system.js), the sun / array orientation in the scene,
// per-cell shade from the real geometry (js/shading.js), props on the glass, module overlays (dust, crack, highlight, thermal) and
// the inverter screen.  Screens call set({...}); everything else follows on the next animation frame.  State lives here, so it
// survives a language change.
import * as sc from './scene.js';
import { PVSystem, istToDate, SITE, CRACK, linke } from '../engine/sim/system.js';
import { call } from '../engine/sim/physics.js';
import { computeShade, computeCover } from './shading.js';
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
  const f = out.fault, dust = f === 'soiling' && lab.dustOn ? new Float32Array(144).fill(.95) : null;
  sc.MODS.forEach((md, m) => {
    let crack = null; if (f === 'crack' && m === CRACK.module) { crack = new Uint8Array(144); crack[CRACK.cell] = 1; }
    sc.setOverlay(m, { dust: m < 4 ? dust : null, crack, temp: out.modules[m].cellTemp, hi: lab.hi ? lab.hi[m] : null });
  });
  sc.tintMc4('S1.pos', f === 'mc4');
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
export function bestTankShadow() {
  const tmp = new Float32Array(8 * 144); let best = { n: 0, month: 5, day: 21, hour: 7.25 };
  for (const [mo, d] of [[5, 21], [2, 21], [11, 21]]) for (let h = 6.25; h <= 10; h += .25) {
    const sp = call('solarPosition', istToDate(mo, d, h), SITE.lat, SITE.lon);
    if (sp.elevation < 10) continue;
    computeShade(sc.BVH, sc.MODS, sc.sunVector(sp.azimuth, sp.elevation), tmp);
    let n = 0; for (let k = 0; k < tmp.length; k++) n += tmp[k];
    if (n > best.n + 6) best = { n, month: mo, day: d, hour: h };
  }
  return best;
}
