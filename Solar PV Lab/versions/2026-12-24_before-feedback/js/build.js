// Guided installation (s00) and the stall-demo opener (d0), in the reference order (DGT Solar Technician CTS practicals 123–148;
// Rooftop Solar PV practicals 15–20): PPE → ballast base → structure (faces south) → tilt ≈ latitude → 8 modules → earthing + LA →
// MC4 strings → AJB → DC cable + DCDB → inverter → ACDB (own AC earth) → net meter → tests (string Voc + polarity, earth,
// insulation) → switch on AC, then DC, then the inverter. One target at a time: the next part glows as a ghost in its real place.
// Power stays off (nothing wired / inverter off) until the switch-on; every reading comes from the engine.
import * as THREE from 'three';
import { F, set } from './fstate.js';
import * as lab from './lab.js';
import * as sc from './scene.js';
import * as X from './extras.js';
import { sfx } from './sfx.js';
import { toast } from './toast.js';
import { frameBox, frameIds } from './cam.js';
import { DEFAULT_TOPO } from '../engine/sim/system.js';

export const GOOD_TILT = 23, TILT_CHOICES = [10, 23, 45];
const SWITCH_ORDER = ['ac', 'dc', 'inv'];
export const TESTS = [1, 2, 'earth', 'ir'];
export const TEST_READINGS = { earth: 2.1, ir: 200 };                 // illustrative tester readings (limits: < 5 Ω, > 1 MΩ; SME sign-off)
const MODS = [1, 2, 3, 4, 5, 6, 7, 8].map(i => 'M' + i);

const FULL = [
  { id: 'ppe', step: 1, kind: 'ppe', instr: 'b.ppe', cam: ['object:ppe'] },
  { id: 'ballast', step: 2, parts: ['ballast'], instr: 'b.ballast' },
  { id: 'structure', step: 3, parts: ['structure'], instr: 'b.structure' },
  { id: 'tilt', step: 3, kind: 'tilt', instr: 'b.tilt', camParts: ['structure'] },
  ...MODS.map((m, i) => ({ id: 'mod:' + m, step: 4, parts: ['mod:' + m], instr: 'b.mod', vars: { n: i + 1 }, camParts: ['structure'] })),
  { id: 'earth', step: 5, parts: ['earth'], instr: 'b.earth' },
  { id: 'la', step: 5, parts: ['la'], instr: 'b.la' },
  { id: 'str:0', step: 6, parts: ['str:0'], instr: 'b.str', vars: { n: 1 } },
  { id: 'str:1', step: 6, parts: ['str:1'], instr: 'b.str', vars: { n: 2 } },
  { id: 'ajb', step: 6, parts: ['ajb'], instr: 'b.ajb' },
  { id: 'dcdb', step: 7, parts: ['dcdb'], instr: 'b.dcdb' },
  { id: 'inverter', step: 7, parts: ['inverter'], instr: 'b.inverter' },
  { id: 'acdb', step: 7, parts: ['acdb'], instr: 'b.acdb' },
  { id: 'meter', step: 7, parts: ['meter'], instr: 'b.meter' },
  { id: 'meas', step: 8, kind: 'measure', instr: 'b.meas', cam: ['component:combiner'] },
  { id: 'sw', step: 9, kind: 'switch', instr: 'b.sw', cam: ['component:acdist', 'component:protection', 'component:inverter'] },
];
const FULL_STEPS = 9;
const DEMO = [
  { id: 'dArray', step: 1, parts: ['ballast', 'structure', ...MODS.map(m => 'mod:' + m), 'str:0', 'str:1', 'ajb'], instr: 'b.dArray' },
  { id: 'dBoard', step: 2, parts: ['dcdb', 'inverter', 'acdb', 'meter', 'earth', 'la'], instr: 'b.dBoard' },
  { id: 'dOn', step: 3, kind: 'switchAll', instr: 'b.dOn', cam: ['component:inverter'] },
];
export const newBuild = mode => ({ mode, done: [], tilt: null, measured: [], switches: [], complete: false });
export const buildTargets = b => (b && b.mode === 'demo' ? DEMO : FULL);
export const buildStepCount = b => (b && b.mode === 'demo' ? DEMO.length : FULL_STEPS);
export function buildView(b) {
  const list = buildTargets(b), cur = list.find(tg => !b.done.includes(tg.id)) || null, parts = new Set();
  for (const tg of list) if (b.done.includes(tg.id)) for (const p of tg.parts || []) parts.add(p);
  if (b.mode === 'demo' && b.complete) X.ALL_PARTS.forEach(p => parts.add(p));
  return { cur, parts, step: cur ? cur.step : buildStepCount(b) + 1 };
}
export function buildInstr() {
  const b = F.build; if (!b) return { key: 's00.instr' };
  const { cur } = buildView(b); return cur ? { key: cur.instr, vars: cur.vars } : { key: 'b.done' };
}
export const buildDone = () => !!(F.build && F.build.complete);

function simPatch(b) {
  const d = id => b.done.includes(id), wired = d('ajb') || d('dArray');
  lab.set({ month: 2, day: 21, hour: 12, az: 180, tilt: b.mode === 'demo' ? GOOD_TILT : (b.tilt ?? 0), faults: [], fault: null, gPOA: null, tCell: null,
    topo: wired ? DEFAULT_TOPO : [], invOn: !!b.complete });
}
// installed parts, the ghost of the next one, the camera on it
function sync(b, { focus = true } = {}) {
  const prev = F.build ? (buildView(F.build).cur || {}).id : undefined;
  simPatch(b); set({ build: b });
  const v = buildView(b);
  const installed = new Set(v.parts); if (b.done.includes('ppe')) installed.add('ppe');
  X.setBuild({ installed, target: v.cur && v.cur.parts ? { id: v.cur.id, parts: v.cur.parts } : null });
  X.show('ppe', !b.done.includes('ppe') && b.mode !== 'demo');
  X.highlight(v.cur && v.cur.cam && v.cur.kind !== 'ppe' ? v.cur.cam : []);
  if (focus && v.cur && v.cur.id !== prev) aim(v.cur);
}
function aim(cur) {
  if (cur.cam) { frameIds(cur.cam, { az: cur.kind === 'switch' ? 30 : 20, el: cur.kind === 'ppe' ? 34 : 22, k: cur.kind === 'ppe' ? 3.2 : 1.5 }); return; }
  const b = new THREE.Box3();
  (cur.parts || cur.camParts || []).forEach(p => (X.PART_NODES[p] || []).forEach(n => { const o = n === 'x.la' ? X.X.groups.la : sc.node(n); if (o) b.union(new THREE.Box3().setFromObject(o)); }));
  if (cur.id.startsWith('mod:') || cur.kind === 'tilt' || ['ballast', 'structure', 'str:0', 'str:1'].includes(cur.id)) { const a = sc.node('array.base'); if (a) b.union(new THREE.Box3().setFromObject(a)); }
  frameBox(b, { az: cur.id.startsWith('str') ? 160 : 22, el: cur.id.startsWith('str') ? 28 : 30, k: b.getSize(new THREE.Vector3()).length() < 2 ? 2.2 : 1.15 });
}
export function startBuild(mode) {
  const b = F.build && F.build.mode === mode ? F.build : newBuild(mode);
  sync(b, { focus: false });
  const { cur } = buildView(b);
  if (cur) aim(cur); else sc.view('overview', 1200);
}
export function endBuild() { X.setBuild(null); X.show('ppe', false); X.highlight([]); lab.set({ invOn: true, topo: DEFAULT_TOPO }); }
function finish(b) {
  b.complete = true; sfx('sparkle'); sync(b, { focus: false });
  sc.view('overview', 1600); toast('b.done', 'ok'); X.setFlow(true, 1);
  setTimeout(() => X.setFlow(false), 6000);
}
function complete(id) {
  const b = structuredClone(F.build); if (b.done.includes(id)) return;
  b.done.push(id);
  const tg = buildTargets(b).find(x => x.id === id);
  sfx(tg && tg.kind ? 'correct' : 'tap');
  if (id === 'sw' || id === 'dOn') { b.switches = [...SWITCH_ORDER]; finish(b); return; }
  sync(b);
  if (tg && tg.parts) X.dropIn(tg.parts);
}
export function chooseTilt(deg) {
  const b = structuredClone(F.build); b.tilt = deg;
  if (deg === GOOD_TILT) { b.done.push('tilt'); sfx('correct'); toast('b.tilt.ok', 'ok'); }
  else { sfx('wrong'); toast(deg < GOOD_TILT ? 'b.tilt.low' : 'b.tilt.high', 'hint'); }
  sync(b);
}
export function measure(s) {
  const b = structuredClone(F.build); if (b.measured.includes(s) || b.done.includes('meas')) return;
  b.measured.push(s); sfx('tap');
  if (TESTS.every(x => b.measured.includes(x))) { b.done.push('meas'); sfx('correct'); }
  sync(b);
}
// string Voc from the engine right now (inverter still off, strings joined at the AJB)
export function stringVoc(n) { const o = lab.lab.out; const s = o && o.strings && o.strings[n - 1]; return s ? s.curve.voc : 0; }
export function pressSwitch(sw) {
  const b = structuredClone(F.build), next = SWITCH_ORDER[b.switches.length];
  if (b.switches.includes(sw)) return;
  if (sw !== next) { sfx('wrong'); toast(sw === 'inv' ? 'b.sw.orderInv' : 'b.sw.order', 'hint'); return; }
  b.switches.push(sw); sfx('tap');
  if (b.switches.length === SWITCH_ORDER.length) { b.done.push('sw'); finish(b); return; }
  sync(b, { focus: false });
}
// 3D taps during the installation; returns true when handled (other taps do nothing)
export function buildPick(id) {
  const b = F.build; if (!b) return false;
  const { cur } = buildView(b); if (!cur) return false;
  if (cur.kind === 'ppe' && id === 'object:ppe') { complete('ppe'); return true; }
  if (id === 'build:' + cur.id) { complete(cur.id); return true; }
  if (cur.kind === 'measure' && (id === 'component:combiner' || id.startsWith('module:'))) { if (!b.measured.includes(2)) measure(b.measured.includes(1) ? 2 : 1); return true; }
  if (cur.kind === 'switch') { const sw = { 'component:acdist': 'ac', 'component:protection': 'dc', 'component:inverter': 'inv' }[id]; if (sw) { pressSwitch(sw); return true; } }
  if (cur.kind === 'switchAll' && id === 'component:inverter') { complete('dOn'); return true; }
  return true;
}
