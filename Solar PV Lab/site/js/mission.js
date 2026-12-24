// Troubleshooting mission (s13), final practical assessment (s14) and the stall-demo fault (d6), in the reference's form:
// 8 tools → evidence (generated from the live engine readings, never naming the fault) → diagnosis (8 options) → remedy (8 options)
// → before / after output. A diagnosis is refused until a tool that shows that fault's evidence has been used.
// Faults are applied to OUR engine (engine/sim/system.js): dust on M1–M4, hot spot on M6, string 2 open, inverter grid fault,
// thick cloud, a hot still day, the water tank's morning shadow, a badly set array.
import { F, set } from './fstate.js';
import * as lab from './lab.js';
import * as X from './extras.js';
import * as sc from './scene.js';
import { t } from './audio.js';
import * as THREE from 'three';
import { DEFAULT_TOPO, CRACK } from '../engine/sim/system.js';

export const DIAGNOSES = ['environment_cloud', 'partial_shading', 'soiling', 'open_string', 'high_temperature', 'inverter_unavailable', 'hotspot', 'poor_orientation'];
export const REMEDIES = ['compare_expected', 'move_array', 'clean_module', 'restore_string', 'explain_temperature', 'escalate_inverter', 'refer_inspection', 'optimise_orientation'];
export const TOOLS = ['dashboard', 'irradiance', 'clamp', 'thermal', 'temperature', 'visual', 'inverter', 'angle'];
export const DX = { cloud: 'environment_cloud', tankShade: 'partial_shading', dust: 'soiling', openString: 'open_string', highTemp: 'high_temperature', inverter: 'inverter_unavailable', hotspot: 'hotspot', orientation: 'poor_orientation' };

// base conditions of a mission: 21 March, noon, healthy 23° south array at site A
export const BASE = { month: 2, day: 21, hour: 12, tilt: 23, az: 180 };
let shadeTime = null;                                                    // the morning when the tank shadow is largest (found once in 3D)
export function tankShadeTime() { if (!shadeTime) { const b = lab.bestTankShadow(); shadeTime = { month: b.month, day: b.day, hour: b.hour, small: b.small }; } return shadeTime; }

export const FAULTS = {
  cloud: { engine: 'cloud', environmental: true, remedy: 'compare_expected', evidence: ['irradiance', 'dashboard', 'clamp'] },
  tankShade: { remedy: 'move_array', evidence: ['visual', 'clamp', 'irradiance'], apply: () => ({ ...tankShadeTime() }) },
  dust: { engine: 'dust', remedy: 'clean_module', evidence: ['visual', 'clamp'] },
  openString: { engine: 'open', remedy: 'restore_string', evidence: ['clamp', 'visual'] },
  highTemp: { engine: 'highTemp', environmental: true, remedy: 'explain_temperature', evidence: ['temperature', 'thermal'] },
  inverter: { engine: 'inverter', remedy: 'escalate_inverter', evidence: ['inverter', 'dashboard'] },
  hotspot: { engine: 'hotspot', remedy: 'refer_inspection', evidence: ['thermal'] },
  orientation: { remedy: 'optimise_orientation', evidence: ['angle', 'irradiance'], apply: () => ({ tilt: 55, az: 255 }) },
};
for (const k in FAULTS) FAULTS[k].diagnosis = DX[k];
export const STALL_FAULTS = ['openString', 'tankShade', 'dust'];
export const ALL_FAULTS = Object.keys(FAULTS);

// deterministic seeded pick (mulberry32), so a trainer can replay the same mission (?seed=)
export function seededPick(list, seed, count = 1) {
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const pool = [...list], out = [];
  while (out.length < count && pool.length) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  return out;
}
// some pairs mask each other (an inverter fault hides everything; cloud / a moved array hide the shadow)
function pickCompatible(src, seed, count) {
  for (let k = 0; k < 20; k++) {
    const p = seededPick(src, seed + k, count);
    if (count === 1) return p;
    const bad = p.includes('inverter') || (p.includes('cloud') && p.includes('tankShade')) || (p.includes('orientation') && p.includes('tankShade'));
    if (!bad) return p;
  }
  return seededPick(src.filter(f => f !== 'inverter'), seed, count);
}

// engine inputs for a set of still-active faults
function inputsFor(active) {
  const inp = { ...BASE, faults: [], fault: null, topo: DEFAULT_TOPO, invOn: true, gPOA: null, tCell: null };
  for (const id of active) { const f = FAULTS[id]; if (f.engine) inp.faults.push(f.engine); if (f.apply) Object.assign(inp, f.apply()); }
  return inp;
}
// conditions that stay after the remedy: weather / heat (nothing to repair) and the time of the shadow case (the array moves instead)
const live = m => m.faults.filter(f => !f.remedied || FAULTS[f.id].environmental || f.id === 'tankShade').map(f => f.id);
function applyFaults(m) { lab.set(inputsFor(live(m))); return lab.refreshNow(); }
const expected = () => lab.lab.sys.expectedNow();                       // clear sky, nothing wrong
const expectedWx = () => lab.lab.sys.expectedWeather();                 // nothing wrong, in today's real weather

export function startMission({ kind = 'mission', faults = null, seed = Date.now() % 100000, exclude = [], count = 1 } = {}) {
  const src = (F.mode === 'demo' ? STALL_FAULTS : ALL_FAULTS).filter(f => !exclude.includes(f));
  const chosen = faults || pickCompatible(src, seed, count);
  X.setSite('A'); if (F.site !== 'A') set({ site: 'A' }); lab.lab.shadeKey = ''; lab.setThermal(false);
  const m = { kind, seed, faults: chosen.map(id => ({ id, diagnosed: false, remedied: false, dxAttempts: 0, rmAttempts: 0, wrong: 0, rmWrong: 0, revealed: false, rmShown: false, evidenceOk: false })),
    toolsUsed: [], evidence: [], hints: 0, stage: 'investigate', feedback: null, wrongDx: [], wrongRm: [], current: null, before: null, after: null };
  const o = applyFaults(m);
  m.before = { dc: o.pDC, ac: o.pAC }; m.expected = expected().pDC;
  set({ mission: m, marks: [] });
  return m;
}
const upd = fn => { const m = structuredClone(F.mission); fn(m); set({ mission: m }); return m; };
const r0 = v => Math.round(v).toLocaleString('en-IN'), r1 = v => (Math.round(v * 10) / 10).toFixed(1), r2 = v => v.toFixed(2);
const tf = (k, o = {}) => String(t(k) || k).replace(/\{(\w+)\}/g, (_, x) => o[x] ?? '');

// ---- where things are: each tool goes to the spot it measures and leaves its reading there; a revealed fault is pointed out -------------
const VW = {
  array: { at: [0, .8, 0], d: 13, az: 18, el: 30 }, close: { at: [0, .9, 0], d: 11.5, az: 4, el: 42 }, inverter: { at: [-5.6, 1.4, -2.5], d: 2.6, az: 8, el: 6, wall: 0 },
  connector: { at: [.42, .42, .5], d: 2.2, az: -14, el: 5 }, tank: { at: [3.6, 1.2, .3], d: 15, az: 26, el: 28 }, side: { at: [1.5, .8, 0], d: 12, az: 62, el: 14 }, dust: { at: [-2.35, .85, 0], d: 7.6, az: 10, el: 36 },
};
const P = (x, y, z) => () => new THREE.Vector3(x, y, z), mod = i => () => sc.moduleWorld(i);
const LOCATE = {
  cloud: { view: 'array', ids: [], pos: mod(3) }, tankShade: { view: 'tank', ids: ['object:tank'], pos: P(7.4, 3.3, .6) }, dust: { view: 'dust', ids: ['module:M1', 'module:M2', 'module:M3', 'module:M4'], pos: mod(1) },
  openString: { view: 'connector', ids: ['conn:S2'], pos: () => sc.nodeWorld('bos.mc4.S2.pos') }, highTemp: { view: 'close', ids: [], pos: mod(3), thermal: true }, inverter: { view: 'inverter', ids: ['component:inverter'], pos: () => sc.nodeWorld('bos.inverter') },
  hotspot: { view: 'close', ids: [], pos: () => sc.cellBox(CRACK.module, CRACK.cell).getCenter(new THREE.Vector3()), thermal: true, cell: true }, orientation: { view: 'side', ids: [], pos: mod(4) },
};
function thermal(on) { lab.setThermal(on); set({ overlays: { ...F.overlays, thermal: on } }); }
export function locateFault(id) {
  const L = LOCATE[id]; thermal(!!L.thermal); X.highlight(L.ids);
  const v = L.cell ? { ...VW.close, at: L.pos().toArray(), d: 5 } : VW[L.view];
  sc.focusOn(v, 1400); set({ marks: [{ id: 'fault', name: ['m.here'], vars2: id, pos: L.pos, now: true }] });
}
const tag = (id, text, pos, on) => ({ id: 'ev:' + id, text, pos, on });

// a tool -> one evidence line from the current readings
export function useTool(tool, quiet = false) {
  const m0 = F.mission; if (!m0 || m0.stage === 'done') return;
  const o = lab.refreshNow(), inp = lab.get(), lines = []; let view = VW.array, marks = [];
  if (F.overlays.thermal && tool !== 'thermal') thermal(false);
  X.highlight([]);
  const shadedCells = o.modules.reduce((a, md, k) => a + Array.from(lab.lab.sys.inp.shade.subarray(k * 144, k * 144 + 144)).filter(x => x > .3).length, 0);
  switch (tool) {
    case 'dashboard': lines.push(tf('ev.dashboard', { dc: r0(o.pDC), ac: r0(o.pAC), exp: r0(expected().pDC) })); view = VW.inverter; marks = [tag('d', r0(o.pDC) + ' W DC / ' + r0(expected().pDC) + ' W', () => sc.nodeWorld('bos.inverter'), 'component:inverter')]; break;
    case 'irradiance': {
      let s = tf('ev.irradiance', { poa: r0(o.poa.poaGlobal), beam: r0(o.cs.dni || 0) });
      if (shadedCells > 6) { const md = o.modules.findIndex((x, k) => Array.from(lab.lab.sys.inp.shade.subarray(k * 144, k * 144 + 144)).some(v => v > .3)); s += tf('ev.irradianceShade', { m: 'M' + (md + 1), low: r0(o.poa.poaDiffuse + o.poa.poaGround) }); }
      marks = [tag('i', r0(o.poa.poaGlobal) + ' W/m²', mod(2))]; if (shadedCells > 6) { const md = o.modules.findIndex((x, k) => Array.from(lab.lab.sys.inp.shade.subarray(k * 144, k * 144 + 144)).some(v => v > .3)); marks.push(tag('l', r0(o.poa.poaDiffuse + o.poa.poaGround) + ' W/m²', mod(md))); }
      lines.push(s); break;
    }
    case 'clamp': lines.push(tf('ev.clamp', { i1: r2(o.iS1), i2: r2(o.iS2) })); marks = [tag('1', 'S1: ' + r2(o.iS1) + ' A', mod(1)), tag('2', 'S2: ' + r2(o.iS2) + ' A', mod(5))]; break;
    case 'thermal': {
      thermal(true); view = VW.close;
      const md = o.modules[CRACK.module], hot = md.cellTemp[CRACK.cell];
      let nb = 0, n = 0; for (let c = 0; c < 144; c++) if (c !== CRACK.cell) { nb += md.cellTemp[c]; n++; }
      if (hot - nb / n > 8) lines.push(tf('ev.thermalHot', { t: r0(hot - nb / n) }));
      else if (o.tMod >= 62) lines.push(tf('ev.thermalWarm', { t: r0(o.tMod) }));
      else lines.push(tf('ev.thermalNormal', { t: r0(o.tMod) }));
      marks = hot - nb / n > 8 ? [tag('h', '+' + r0(hot - nb / n) + ' °C', () => sc.cellBox(CRACK.module, CRACK.cell).getCenter(new THREE.Vector3()))] : [tag('h', r0(o.tMod) + ' °C', mod(3))]; break;
    }
    case 'temperature': lines.push(tf('ev.temperature', { t: r0(o.tMod) })); view = VW.close; marks = [tag('t', r0(o.tMod) + ' °C', mod(3))]; break;
    case 'visual': {
      let any = false;
      if (o.faults.includes('dust')) { lines.push(t('ev.visualDust')); any = true; }
      if (shadedCells > 6) { lines.push(t('ev.visualShadow')); any = true; }
      if (o.faults.includes('open')) { lines.push(t('ev.visualConnector')); any = true; }
      if (o.faults.includes('cloud')) { lines.push(t('ev.visualClouds')); any = true; }
      if (!any) lines.push(t('ev.visualClear'));
      view = o.faults.includes('open') && !o.faults.includes('dust') ? VW.connector : shadedCells > 6 ? VW.tank : VW.close; break;
    }
    case 'inverter':
      lines.push(o.status === 'grid_fault' ? tf('ev.inverterFault', { pv: r0(o.pvAvail) }) : tf('ev.inverterOk', { ac: r0(o.pAC) }));
      view = VW.inverter; marks = [tag('v', r0(o.pAC) + ' W AC', () => sc.nodeWorld('bos.inverter'), 'component:inverter')]; break;
    case 'angle': {
      const s = o.sun, el = (s.apparentElevation ?? s.elevation) * Math.PI / 180, az = s.azimuth * Math.PI / 180, tl = inp.tilt * Math.PI / 180, pa = inp.az * Math.PI / 180;
      const cosI = Math.sin(el) * Math.cos(tl) + Math.cos(el) * Math.sin(tl) * Math.cos(az - pa);
      lines.push(tf('ev.angle', { tilt: r0(inp.tilt), az: r0(inp.az), inc: r0(Math.acos(Math.max(-1, Math.min(1, cosI))) * 180 / Math.PI) }));
      view = VW.side; marks = [tag('a', r0(inp.tilt) + '° · ' + r0(inp.az) + '°', mod(4))]; break;
    }
  }
  if (!quiet) sc.focusOn(view, 1100); set({ marks });
  upd(m => { if (!m.toolsUsed.includes(tool)) m.toolsUsed.push(tool); m.evidence.push({ tool, text: lines.join(' ') }); m.feedback = null; });
}

// wrong once: a hint. Wrong twice (assessment: three times): the fault is shown on the roof with the reason and its evidence, and the
// right answer lights up, so nobody is stuck guessing.
export function submitDiagnosis(dx) {
  const m0 = F.mission, open = m0.faults.filter(f => !f.diagnosed), match = open.find(f => FAULTS[f.id].diagnosis === dx), assess = m0.kind === 'assessment';
  let fb, show = null;
  upd(m => {
    if (match) {
      const f = m.faults.find(x => x.id === match.id); f.dxAttempts++;
      if (!FAULTS[f.id].evidence.some(tl => m.toolsUsed.includes(tl))) { fb = { kind: 'hint', key: 'm.needEvidence' }; m.hints++; }
      else { f.diagnosed = true; f.evidenceOk = !f.revealed; m.current = f.id; m.stage = 'remedy'; m.wrongDx = []; fb = { kind: 'ok', key: 'm.dxCorrect' }; }
    } else {
      const f = m.faults.find(x => x.id === (open[0] && open[0].id)); if (!f) return;
      f.dxAttempts++; f.wrong++; if (!m.wrongDx.includes(dx)) m.wrongDx.push(dx);
      if (f.wrong >= (assess ? 3 : 2)) { f.revealed = true; show = f.id; fb = { kind: 'reveal', key: 'where.' + f.id }; }
      else fb = assess && f.wrong < 2 ? { kind: 'hint', key: 'hint.limited' } : { kind: 'hint', key: 'hint.' + f.id };
      m.hints++;
    }
    m.feedback = fb;
  });
  if (show) { useTool(FAULTS[show].evidence[0], true); upd(m => { m.feedback = fb; }); locateFault(show); }
  else if (match && fb.kind === 'ok') locateFault(match.id);
  return fb;
}

export function applyRemedy(rm) {
  const m0 = F.mission, f0 = m0.faults.find(x => x.id === m0.current); if (!f0) return null;
  const ok = FAULTS[f0.id].remedy === rm;
  let fb;
  const m = upd(mm => {
    const ff = mm.faults.find(x => x.id === f0.id); ff.rmAttempts++;
    if (ok) { ff.remedied = true; mm.current = null; mm.wrongRm = []; const left = mm.faults.filter(x => !x.remedied).length; mm.stage = left ? 'investigate' : 'done'; fb = { kind: 'ok', key: 'm.solved' }; }
    else { ff.rmWrong++; if (!mm.wrongRm.includes(rm)) mm.wrongRm.push(rm); mm.hints++; if (ff.rmWrong >= 2) { ff.rmShown = true; fb = { kind: 'reveal', key: 'm.remedyShow', sub: 'rm.' + FAULTS[f0.id].remedy }; } else fb = { kind: 'hint', key: 'm.remedyWrong' }; }
    mm.feedback = fb;
  });
  if (ok) {
    // the shadow is not "repaired": the array moves to site B (same morning); an environmental cause stays as it is
    if (f0.id === 'tankShade') { X.setSite('B'); set({ site: 'B' }); lab.lab.shadeKey = ''; }
    applyFaults(m); X.highlight([]);
    thermal(false); set({ marks: [] }); sc.focusOn({ at: [-1, .8, f0.id === 'tankShade' ? 1.5 : 0], d: 17, az: 26, el: 26 }, 1300);
    if (m.stage === 'done') {
      // "all resolved" is only said together with the proof: output now against what this weather allows. Cloud or heat that cannot be
      // repaired is named as the reason the watts are still lower than on a clear day.
      const o = lab.refreshNow(), ex = expectedWx().pDC, env = m.faults.filter(f => FAULTS[f.id].environmental).map(f => f.id), low = m.faults.some(f => f.id === 'tankShade');
      const pct = ex > 0 ? Math.min(100, Math.round(o.pDC / ex * 100)) : 0;
      fb = { kind: 'ok', key: pct < 97 ? 'm.stillLow' : env.includes('cloud') ? 'm.doneCloud' : env.includes('highTemp') ? 'm.doneHeat' : low ? 'm.doneEarly' : 'm.allSolved', vars: { a: r0(o.pDC), e: r0(ex), p: pct } };
      upd(mm => { mm.after = { dc: o.pDC, ac: o.pAC, expected: ex }; mm.feedback = fb; });
    }
  }
  return fb;
}
export function finishMission() {
  const m = F.mission; if (!m) return;
  X.highlight([]); set({ [m.kind === 'assessment' ? 'assessmentResult' : 'missionResult']: m, mission: null, marks: [] });
  X.setSite('A'); if (F.site !== 'A') set({ site: 'A' }); lab.lab.shadeKey = ''; lab.setThermal(false);
}
