// Guided installation. Two lesson steps share it (PPE is worn earlier, in the roof-dangers step):
//   s00  'full' : ballast base → structure (faces south) → tilt ≈ latitude → 8 modules → earthing + LA → MC4 strings → AJB → DC cable +
//                 DCDB → inverter → ACDB (own AC earth) → net meter. Nothing is live yet.
//   s00t 'test' : four tests (string 1 and 2 Voc + polarity, earth, insulation), then switch on AC → DC → inverter.
//   d0   'demo' : the stall-demo opener.
// One target at a time: it glows, an arrow and its name stand over it. Each target has a VIEW; the camera moves only when the next
// target needs another view, so eight panels go on without the picture moving. Every reading comes from the engine.
import * as THREE from 'three';
import { F, set } from './fstate.js';
import * as lab from './lab.js';
import * as sc from './scene.js';
import * as X from './extras.js';
import { sfx } from './sfx.js';
import { toast } from './toast.js';
import { DEFAULT_TOPO } from '../engine/sim/system.js';

export const GOOD_TILT = 23, TILT_CHOICES = [10, 23, 45];
const SWITCH_ORDER = ['ac', 'dc', 'inv'];
export const TESTS = [1, 2, 'earth', 'ir'];
export const TEST_READINGS = { earth: 2.1, ir: 200 };                 // illustrative tester readings (limits: < 5 Ω, > 1 MΩ; SME sign-off)
const MODS = [1, 2, 3, 4, 5, 6, 7, 8].map(i => 'M' + i);

// where the camera stands for each group of parts. wall = the way a wall faces (the view cannot swing behind it)
export const VIEWS = {
  array: { at: [0, .55, .1], d: 13.5, az: 20, el: 30 }, earth: { at: [-4.95, .25, 1.6], d: 3.6, az: -8, el: 28 }, la: { at: [8.05, 2.2, 6.2], d: 8.5, az: -62, el: 12 },
  str0: { at: [-2.3, .45, .8], d: 6.2, az: 8, el: 7 }, str1: { at: [2.3, .45, .8], d: 6.2, az: -8, el: 7 }, ajb: { at: [.05, .16, .02], d: 2.3, az: 205, el: 12 },
  south: { at: [-5.95, 1.35, -2.5], d: 3.3, az: 10, el: 6, wall: 0 }, east: { at: [-4.2, 1.4, -3.68], d: 2.7, az: 80, el: 8, wall: 90 }, corner: { at: [-4.9, 1.35, -2.85], d: 5.4, az: 46, el: 8, wall: 45 },
};
const nodeTop = n => { const o = sc.node(n); if (!o) return null; const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()); c.y = b.max.y; return c; };
const P = (x, y, z) => () => new THREE.Vector3(x, y, z);
// anchor (arrow tip, label) of each part
const AT = { ballast: P(-4.3, .2, 1.1), structure: P(0, .5, 1.19), tilt: P(4.7, .6, .2), earth: P(X.EARTH_AT.dc[0], .2, X.EARTH_AT.dc[2]), la: P(8.25, 3.6, 6.25), 'str:0': P(-4.4, .42, .6), 'str:1': P(4.4, .42, .6),
  ajb: () => nodeTop('bos.junction'), dcdb: () => nodeTop('bos.dcdb'), inverter: () => nodeTop('bos.inverter'), acdb: () => nodeTop('bos.acdb'), meter: () => nodeTop('bos.meter') };
MODS.forEach((m, i) => { AT['mod:' + m] = () => sc.moduleWorld(i); });
const NAME = { ballast: ['lb.ballast'], structure: ['comp.mounting'], tilt: ['lb.tilt'], earth: ['lb.earth'], la: ['tag.la'], 'str:0': ['misc.string', { n: 1 }], 'str:1': ['misc.string', { n: 2 }], ajb: ['comp.combiner'],
  dcdb: ['comp.protection'], inverter: ['comp.inverter'], acdb: ['comp.acdist'], meter: ['comp.meter'] };
MODS.forEach((m, i) => { NAME['mod:' + m] = ['lb.panel', { n: i + 1 }]; });

const FULL = [
  { id: 'ballast', step: 1, view: 'array', parts: ['ballast'], instr: 'b.ballast' },
  { id: 'structure', step: 2, view: 'array', parts: ['structure'], instr: 'b.structure' },
  { id: 'tilt', step: 2, view: 'array', kind: 'tilt', instr: 'b.tilt' },
  ...MODS.map((m, i) => ({ id: 'mod:' + m, step: 3, view: 'array', parts: ['mod:' + m], instr: 'b.mod', vars: { n: i + 1 } })),
  { id: 'earth', step: 4, view: 'earth', parts: ['earth'], instr: 'b.earth' },
  { id: 'la', step: 4, view: 'la', parts: ['la'], instr: 'b.la' },
  { id: 'str:0', step: 5, view: 'str0', parts: ['str:0'], instr: 'b.str', vars: { n: 1 } },
  { id: 'str:1', step: 5, view: 'str1', parts: ['str:1'], instr: 'b.str', vars: { n: 2 } },
  { id: 'ajb', step: 5, view: 'ajb', parts: ['ajb'], instr: 'b.ajb' },
  { id: 'dcdb', step: 6, view: 'south', parts: ['dcdb'], instr: 'b.dcdb' },
  { id: 'inverter', step: 6, view: 'south', parts: ['inverter'], instr: 'b.inverter' },
  { id: 'acdb', step: 6, view: 'east', parts: ['acdb'], instr: 'b.acdb' },
  { id: 'meter', step: 6, view: 'east', parts: ['meter'], instr: 'b.meter' },
];
const TEST = [
  { id: 'meas', step: 1, kind: 'measure', instr: 'b.meas' },
  { id: 'sw', step: 2, kind: 'switch', view: 'corner', instr: 'b.sw' },
];
const INSTALLED = [...FULL.map(x => x.id)];
// the four tests: where the camera looks, what to tap, where the tester stands and where its two probes go
export const TEST_AT = {
  1: { view: 'ajb', pick: 'component:combiner', at: AT.ajb, tester: { at: [-.42, .3, -.12], az: 205, a: [-.06, .16, -.17], b: [.0, .16, -.17] } },
  2: { view: 'ajb', pick: 'component:combiner', at: AT.ajb, tester: { at: [-.42, .3, -.12], az: 205, a: [.05, .16, -.17], b: [.11, .16, -.17] } },
  earth: { view: 'earth', pick: 'component:earthing', at: AT.earth, tester: { at: [-4.62, .42, 2.05], az: -8, k: 1.5, a: [X.EARTH_AT.dc[0], .22, X.EARTH_AT.dc[2]], b: [-4.7, .1, 1.3] } },
  ir: { view: 'south', pick: 'component:protection', at: AT.dcdb, tester: { at: [-6.95, 1.36, -2.3], az: 10, k: 1.15, a: [-6.6, 1.24, -2.44], b: [-6.48, 1.24, -2.44] } },
};
const SW_PART = { ac: 'acdb', dc: 'dcdb', inv: 'inverter' };
const DEMO = [
  { id: 'dArray', step: 1, view: 'array', parts: ['ballast', 'structure', ...MODS.map(m => 'mod:' + m), 'str:0', 'str:1', 'ajb'], instr: 'b.dArray' },
  { id: 'dBoard', step: 2, view: 'corner', parts: ['dcdb', 'inverter', 'acdb', 'meter', 'earth', 'la'], instr: 'b.dBoard' },
  { id: 'dOn', step: 3, kind: 'switchAll', view: 'south', instr: 'b.dOn' },
];
export const newBuild = mode => ({ mode, done: mode === 'test' ? [...INSTALLED] : [], tilt: mode === 'test' ? GOOD_TILT : null, measured: [], switches: [], complete: false });
export const buildTargets = b => (b && b.mode === 'demo' ? DEMO : b && b.mode === 'test' ? TEST : FULL);
export const STEP_NAMES = { full: ['bs.2', 'bs.3', 'bs.4', 'bs.5', 'bs.6', 'bs.7'], test: ['bs.8', 'bs.9'], demo: ['bs.d1', 'bs.d2', 'bs.d3'] };
export const buildStepCount = b => STEP_NAMES[(b && b.mode) || 'full'].length;
export function buildView(b) {
  const list = buildTargets(b), cur = list.find(tg => !b.done.includes(tg.id)) || null, parts = new Set();
  for (const tg of list) if (b.done.includes(tg.id)) for (const p of tg.parts || []) parts.add(p);
  if (b.mode === 'test' || (b.mode === 'demo' && b.complete)) X.ALL_PARTS.forEach(p => parts.add(p));
  return { cur, parts, step: cur ? cur.step : buildStepCount(b) + 1 };
}
export function buildInstr() {
  const b = F.build; if (!b) return { key: 's00.instr' };
  const { cur } = buildView(b); if (cur && cur.kind === 'measure') return { key: 'b.t.' + nextTest(b) + '.do' }; return cur ? { key: cur.instr, vars: cur.vars } : { key: b.mode === 'full' ? 'b.installed' : 'b.done' };
}
export const nextTest = b => TESTS.find(x => !b.measured.includes(x));
export const buildDone = () => !!(F.build && F.build.complete);

function simPatch(b) {
  const d = id => b.done.includes(id), wired = d('ajb') || d('dArray') || b.mode === 'test';
  lab.set({ month: 2, day: 21, hour: 12, az: 180, tilt: b.mode === 'demo' ? GOOD_TILT : (b.tilt ?? 0), faults: [], fault: null, gPOA: null, tCell: null,
    topo: wired ? DEFAULT_TOPO : [], invOn: !!b.complete && b.mode !== 'full' });
}
// what stands over the scene for this moment: the name of the next target (cyan, with the arrow) and of the parts already fitted in this view
const SHOWN = { array: ['ballast', 'structure'], str0: ['str:0'], str1: ['str:1'], south: ['dcdb', 'inverter'], east: ['acdb', 'meter'], earth: ['earth'], la: ['la'], ajb: ['ajb'] };
function marksFor(b, cur) {
  if (!cur) return [];
  const mk = (id, o = {}) => ({ id, name: NAME[id], pos: AT[id], ...o });
  if (cur.kind === 'measure') { const s = nextTest(b), T = TEST_AT[s]; return [{ id: 'test:' + s, name: ['b.t.' + s + '.where'], pos: T.at, now: true, pick: T.pick }]; }
  if (cur.kind === 'switch') { const nx = SWITCH_ORDER[b.switches.length]; return SWITCH_ORDER.map(k => mk(SW_PART[k], { now: k === nx, done: b.switches.includes(k), pick: { ac: 'component:acdist', dc: 'component:protection', inv: 'component:inverter' }[k] })); }
  if (b.mode === 'demo') return cur.kind === 'switchAll' ? [mk('inverter', { now: true, pick: 'component:inverter' })] : [{ id: cur.id, name: ['bs.d' + cur.step], pos: cur.id === 'dArray' ? P(0, 1, 0) : AT.inverter, now: true, pick: 'build:' + cur.id }];
  const old = b.mode === 'full' ? (SHOWN[cur.view] || []).filter(id => id !== cur.id && b.done.includes(id) && !(id === 'ballast' && b.done.length > 3)) : [];
  return [...old.map(id => mk(id, { done: true })), mk(cur.id, { now: true, pick: cur.kind === 'tilt' ? null : 'build:' + cur.id })];
}
// the view of a target; the tests move from the AJB to the earth pit to the DCDB
const viewKey = (b, cur) => (!cur ? null : cur.kind === 'measure' ? TEST_AT[nextTest(b)].view : cur.view);
// installed parts, the ghost of the next one, its label and arrow, the camera on it (only when the view changes)
function sync(b, { focus = true } = {}) {
  const was = F.build && F.build.mode === b.mode ? viewKey(F.build, buildView(F.build).cur) : null;
  simPatch(b);
  const v = buildView(b), cur = v.cur, installed = new Set(v.parts);
  set({ build: b, builds: { ...F.builds, [b.mode]: b }, marks: marksFor(b, cur) });
  X.setBuild({ installed, target: cur && cur.parts ? { id: cur.id, parts: cur.parts } : null });
  X.highlight(cur && cur.kind === 'measure' ? [TEST_AT[nextTest(b)].pick] : cur && cur.kind === 'switch' ? [{ ac: 'component:acdist', dc: 'component:protection', inv: 'component:inverter' }[SWITCH_ORDER[b.switches.length]]] : cur && cur.kind === 'switchAll' ? ['component:inverter'] : []);
  if (focus && cur && viewKey(b, cur) !== was) aim(viewKey(b, cur));
}
function aim(k) { if (VIEWS[k]) sc.focusOn(VIEWS[k]); }
export function startBuild(mode) {
  const b = (F.builds && F.builds[mode]) || newBuild(mode);
  sync(b, { focus: false });
  const { cur } = buildView(b);
  X.showTester(null); if (cur) aim(viewKey(b, cur)); else sc.focusOn(WHOLE, 1200);
}
const WHOLE = { at: [-1.6, .8, -.6], d: 19, az: 30, el: 24 };
export function endBuild() { clearTimeout(moveT); X.setBuild(null); X.showTester(null); X.highlight([]); lab.set({ invOn: true, topo: DEFAULT_TOPO }); }
function finish(b) {
  b.complete = true; sfx('sparkle'); sync(b, { focus: false });
  X.showTester(null); sc.focusOn(WHOLE, 1600); toast(b.mode === 'full' ? 'b.installed' : 'b.done', 'ok'); if (b.mode === 'full') return; X.setFlow(true, 1);
  setTimeout(() => X.setFlow(false), 6000);
}
function complete(id) {
  const b = structuredClone(F.build); if (b.done.includes(id)) return;
  b.done.push(id);
  const tg = buildTargets(b).find(x => x.id === id);
  sfx(tg && tg.kind ? 'correct' : 'tap');
  if (id === 'sw' || id === 'dOn') { b.switches = [...SWITCH_ORDER]; finish(b); return; }
  if (!buildView(b).cur) { finish(b); X.dropIn(tg.parts); return; }
  sync(b);
  if (tg && tg.parts) X.dropIn(tg.parts);
}
export function chooseTilt(deg) {
  const b = structuredClone(F.build); b.tilt = deg;
  if (deg === GOOD_TILT) { b.done.push('tilt'); sfx('correct'); toast('b.tilt.ok', 'ok'); }
  else { sfx('wrong'); toast(deg < GOOD_TILT ? 'b.tilt.low' : 'b.tilt.high', 'hint'); }
  sync(b);
}
// one test: the tester comes out, the probes touch their points and the reading stays up for a moment before the next test
let moveT = 0;
export const testValue = s => (typeof s === 'number' ? { v: Math.round(stringVoc(s)).toLocaleString('en-IN'), u: 'V DC' } : s === 'earth' ? { v: TEST_READINGS.earth.toFixed(1), u: '\u03a9' } : { v: String(TEST_READINGS.ir), u: 'M\u03a9' });
export function measure(s) {
  const b0 = F.build; if (!b0 || F.testing || b0.measured.includes(s) || b0.done.includes('meas')) return;
  if (s !== nextTest(b0)) { toast('b.t.order', 'hint'); return; }
  const r = testValue(s); set({ testing: s, marks: [] }); X.showTester({ ...TEST_AT[s].tester, text: r.v, unit: r.u, ok: true }); sfx('tap');
  clearTimeout(moveT); moveT = setTimeout(() => {
    set({ testing: null }); if (F.build !== b0) return;
    const b = structuredClone(b0); b.measured.push(s); sfx('correct');
    if (TESTS.every(x => b.measured.includes(x))) b.done.push('meas');
    X.showTester(null); sync(b);
  }, 2600);
}
// string Voc from the engine right now (inverter still off, strings joined at the AJB)
export function stringVoc(n) { const o = lab.lab.out; const s = o && o.strings && o.strings[n - 1]; return s ? s.curve.voc : 0; }
export function pressSwitch(sw) {
  const b = structuredClone(F.build), next = SWITCH_ORDER[b.switches.length];
  if (b.switches.includes(sw)) return;
  if (sw !== next) { sfx('wrong'); toast(sw === 'inv' ? 'b.sw.orderInv' : 'b.sw.order', 'hint'); return; }
  b.switches.push(sw); sfx('tap');
  if (b.switches.length === SWITCH_ORDER.length) { b.done.push('sw'); finish(b); return; }
  sync(b);
}
// 3D taps during the installation; returns true when handled (other taps do nothing)
export function buildPick(id) {
  const b = F.build; if (!b) return false;
  const { cur } = buildView(b); if (!cur) return false;
  if (id === 'build:' + cur.id) { complete(cur.id); return true; }
  if (cur.kind === 'measure') { const n = nextTest(b); if (id === TEST_AT[n].pick) measure(n); return true; }
  if (cur.kind === 'switch') { const sw = { 'component:acdist': 'ac', 'component:protection': 'dc', 'component:inverter': 'inv' }[id]; if (sw) { pressSwitch(sw); return true; } }
  if (cur.kind === 'switchAll' && id === 'component:inverter') { complete('dOn'); return true; }
  return true;
}
