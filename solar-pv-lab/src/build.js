// Guided installation — the first scene (s00) and the stall-demo opener (d0).
// Order follows the DGT curricula: Solar Technician (Electrical) CTS practicals 123–148 and
// Rooftop Solar PV (Installation & Maintenance) practicals 15–20:
//   PPE → place the base → mounting structure (tilt ≈ latitude, facing south) → mount 4 × 250 W modules →
//   earthing of frames and structure + lightning arrester with its own earth (before any string is live) →
//   MC4 strings → array junction box (AJB) → DC cable + DCDB → inverter → ACDB with its AC earth → net meter (DISCOM) →
//   pre-commissioning tests (string Voc and polarity, earth resistance, insulation resistance) → first switch-on in the safe order.
// One target at a time: the next part glows as a ghost in its real place; tapping it installs it.
// Power stays off (no wiring, inverter unavailable) until the switch-on step.
import { buildArrayConnections, REF } from './sim/engine.js';
import { ROOF_MODULE_IDS } from './scene/layout.js';
import { sfx } from './platform/sfx.js';

/** Illustrative open-circuit voltage of one 250 W, 60-cell module (V). Teaching value, needs SME sign-off. */
export const MODULE_VOC = REF.voc;
export const GOOD_TILT = REF.refTilt; // ≈ latitude of Gujarat (22–24° N)
export const TILT_CHOICES = [10, 23, 45];
const SWITCH_ORDER = ['ac', 'dc', 'inv'];

const FULL = [
  { id: 'ppe', step: 1, kind: 'ppe', cam: 'b_ppe', instr: 'b.ppe', highlight: ['object:ppe'] },
  { id: 'ballast', step: 2, parts: ['ballast'], ghost: 'clone', cam: 'b_roof', instr: 'b.ballast' },
  { id: 'structure', step: 3, parts: ['structure'], ghost: 'clone', cam: 'b_roof', instr: 'b.structure' },
  { id: 'tilt', step: 3, kind: 'tilt', cam: 'array', instr: 'b.tilt' },
  ...ROOF_MODULE_IDS.map((m, i) => ({ id: `mod:${m}`, step: 4, parts: [`mod:${m}`], ghost: 'clone', cam: 'array', instr: 'b.mod', vars: { n: i + 1 } })),
  // frames and structure are bonded to earth before the strings are joined (modules are live once in sunlight)
  { id: 'earth', step: 5, parts: ['earth'], ghost: 'clone', cam: 'b_earth', instr: 'b.earth' },
  { id: 'la', step: 5, parts: ['la'], ghost: 'clone', cam: 'b_la', instr: 'b.la' },
  { id: 'str:0', step: 6, ghost: 'string', string: ['M1', 'M2'], cam: 'b_str1', instr: 'b.str', vars: { n: 1 } },
  { id: 'str:1', step: 6, ghost: 'string', string: ['M3', 'M4'], cam: 'b_str2', instr: 'b.str', vars: { n: 2 } },
  { id: 'ajb', step: 6, parts: ['ajb'], ghost: 'clone', cam: 'b_back', instr: 'b.ajb' },
  { id: 'dcdb', step: 7, parts: ['dcdb'], ghost: 'clone', cam: 'equipment', instr: 'b.dcdb' },
  { id: 'inverter', step: 7, parts: ['inverter'], ghost: 'clone', cam: 'equipment', instr: 'b.inverter' },
  { id: 'acdb', step: 7, parts: ['acdb', 'acEarth'], ghost: 'clone', cam: 'equipment', instr: 'b.acdb' },
  { id: 'meter', step: 7, parts: ['meter'], ghost: 'clone', cam: 'equipment', instr: 'b.meter' },
  { id: 'meas', step: 8, kind: 'measure', cam: 'b_back', instr: 'b.meas', highlight: ['component:combiner'] },
  { id: 'sw', step: 9, kind: 'switch', cam: 'equipment', instr: 'b.sw', highlight: ['component:acdist', 'component:protection', 'component:inverter'] },
];
const FULL_STEPS = 9;

// Stall demo: three taps (array, board, switch on)
const DEMO = [
  { id: 'dArray', step: 1, parts: ['ballast', 'structure', ...ROOF_MODULE_IDS.map((m) => `mod:${m}`), 'ajb'], ghost: 'clone', cam: 'array', instr: 'b.dArray' },
  { id: 'dBoard', step: 2, parts: ['dcdb', 'inverter', 'acdb', 'acEarth', 'meter', 'earth', 'la'], ghost: 'clone', cam: 'equipment', instr: 'b.dBoard' },
  { id: 'dOn', step: 3, kind: 'switchAll', cam: 'equipment', instr: 'b.dOn', highlight: ['component:inverter'] },
];

const PRESETS = {
  b_ppe: { pos: [-3.5, 1.7, -3.9], target: [-4.5, 0.55, -5.55] },
  b_roof: { pos: [4.4, 4.8, 6.8], target: [0, 0.35, 0.5] },
  b_earth: { pos: [4.6, 3.6, 5.4], target: [0.2, 0.4, -0.4] },
  b_back: { pos: [-0.7, 2.3, -3.5], target: [-2.6, 0.5, 0.6] },
  // behind the array, looking at each MC4 link on the upper rail (string 1 = M1→M2 west, string 2 = M3→M4 east)
  b_str1: { pos: [-0.35, 2.0, -2.5], target: [-1.05, 0.95, 0.2] },
  b_str2: { pos: [1.75, 2.0, -2.5], target: [1.05, 0.95, 0.2] },
  b_la: { pos: [6.6, 3.4, 3.4], target: [2.4, 1.5, -1.0] },
};

export const newBuild = (mode) => ({ mode, done: [], tilt: null, measured: [], switches: [], complete: false });

export function buildTargets(b) { return b?.mode === 'demo' ? DEMO : FULL; }
export function buildStepCount(b) { return b?.mode === 'demo' ? DEMO.length : FULL_STEPS; }

/** Current state: next target, installed part keys, step number. */
export function buildView(b) {
  const list = buildTargets(b);
  const cur = list.find((tg) => !b.done.includes(tg.id)) || null;
  const parts = new Set();
  for (const tg of list) if (b.done.includes(tg.id)) for (const p of tg.parts || []) parts.add(p);
  if (b.done.includes('ppe')) parts.add('ppe');
  return { cur, parts, step: cur ? cur.step : buildStepCount(b) + 1 };
}

export function buildInstr(app) {
  const b = app.state.build;
  if (!b) return { key: 's00.instr' };
  const { cur } = buildView(b);
  return cur ? { key: cur.instr, vars: cur.vars } : { key: 'b.done' };
}

/** Simulation for the current installation state: power only after the safe switch-on. */
function simPatch(b, s) {
  const d = (id) => b.done.includes(id);
  s.env.hour = 12;
  s.env.irradiance = 1000;
  s.env.weather = 'clear';
  s.rack.site = 'A';
  s.rack.azimuth = 180;
  if (b.mode === 'demo') s.rack.tilt = GOOD_TILT;
  else s.rack.tilt = b.tilt ?? 0;
  const strings = [];
  if (d('str:0')) strings.push(['M1+', 'M2-']);
  if (d('str:1')) strings.push(['M3+', 'M4-']);
  s.roofWiring = d('ajb') || d('dArray') ? buildArrayConnections(ROOF_MODULE_IDS, 2) : strings;
  s.inverterAvailable = !!b.complete;
  s.openStrings = [];
  s.activeFaults = [];
}

/** Push the state to the app (sim), the world (visibility, ghost, camera) and the UI. */
export function syncBuild(ctx, b, { focus = true } = {}) {
  const { app, world } = ctx;
  Object.assign(world.constructor.PRESETS, PRESETS);
  const prevCur = app.state.build ? buildView(app.state.build).cur?.id : undefined;
  app.updateSim((s) => simPatch(b, s));
  app.set({ build: b, showRoofCables: true, overlays: { ...app.state.overlays, flow: !!b.complete, xray: false, thermal: false } });
  const v = buildView(b);
  world.setBuild({
    parts: v.parts,
    target: v.cur && v.cur.ghost ? { id: v.cur.id, parts: v.cur.parts || [], ghost: v.cur.ghost, string: v.cur.string } : (v.cur ? { id: v.cur.id } : null),
    highlight: v.cur?.highlight || [],
  });
  if (focus && v.cur && v.cur.id !== prevCur) {
    world.focus(v.cur.cam, 1.1);
    // after the move, make sure the glowing target is on screen, clear of the panels and big enough to tap
    clearTimeout(world._ghostCheck);
    world._ghostCheck = setTimeout(() => { if (world._ghost?.length) world.ensureVisible(world._ghost, { minFrac: 0.05 }); }, 1250);
  }
}

export function startBuild(ctx, mode) {
  const st = ctx.app.state;
  const b = st.build && st.build.mode === mode ? st.build : newBuild(mode);
  syncBuild(ctx, b, { focus: false });
  const { cur } = buildView(b);
  ctx.world.focus(cur ? cur.cam : 'site', 1.4);
}

export function endBuild(ctx) {
  ctx.world.setBuild(null);
  ctx.world.outline.selectedObjects = [];
}

function finish(ctx, b) {
  b.complete = true;
  sfx('sparkle');
  syncBuild(ctx, b, { focus: false });
  ctx.world.focus('room', 1.6);
  setTimeout(() => { if (ctx.story.scene?.id === 's00' || ctx.story.scene?.id === 'd0') ctx.world.focus('site', 2); }, 3200);
  ctx.ui.toast('b.done', 'ok');
}

function complete(ctx, id) {
  const b = structuredClone(ctx.app.state.build);
  if (b.done.includes(id)) return;
  b.done.push(id);
  const tg = buildTargets(b).find((x) => x.id === id);
  sfx(tg?.kind ? 'correct' : 'tap');
  if (id === 'sw' || id === 'dOn') { b.switches = [...SWITCH_ORDER]; finish(ctx, b); return; }
  syncBuild(ctx, b);
  if (tg?.parts) ctx.world.dropIn(tg.parts);
}

/** Tilt chip. Only ≈ latitude completes the step; the rack still moves so the learner sees the choice. */
export function chooseTilt(ctx, deg) {
  const b = structuredClone(ctx.app.state.build);
  b.tilt = deg;
  if (deg === GOOD_TILT) {
    b.done.push('tilt');
    sfx('correct');
    ctx.ui.toast('b.tilt.ok', 'ok');
  } else {
    sfx('wrong');
    ctx.ui.toast(deg < GOOD_TILT ? 'b.tilt.low' : 'b.tilt.high', 'hint');
  }
  syncBuild(ctx, b);
}

/** Pre-commissioning tests: Voc and polarity of string 1 and 2, earth resistance ('earth'), insulation resistance ('ir'). */
export const TESTS = [1, 2, 'earth', 'ir'];
/** Illustrative readings shown by the virtual testers (limits need SME sign-off: below 5 Ω, above 1 MΩ). */
export const TEST_READINGS = { earth: 2.1, ir: 200 };
export function measureString(ctx, n) {
  const b = structuredClone(ctx.app.state.build);
  if (b.measured.includes(n) || b.done.includes('meas')) return;
  b.measured.push(n);
  sfx('tap');
  if (TESTS.every((x) => b.measured.includes(x))) { b.done.push('meas'); sfx('correct'); }
  syncBuild(ctx, b);
}

export function pressSwitch(ctx, sw) {
  const b = structuredClone(ctx.app.state.build);
  const next = SWITCH_ORDER[b.switches.length];
  if (b.switches.includes(sw)) return;
  if (sw !== next) { sfx('wrong'); ctx.ui.toast(sw === 'inv' ? 'b.sw.orderInv' : 'b.sw.order', 'hint'); return; }
  b.switches.push(sw);
  sfx('tap');
  if (b.switches.length === SWITCH_ORDER.length) { b.done.push('sw'); finish(ctx, b); return; }
  syncBuild(ctx, b, { focus: false });
}

/** 3D taps during the installation. Returns true when handled (other taps are ignored: no detail cards). */
export function buildPick(ctx, id) {
  const b = ctx.app.state.build;
  if (!b) return false;
  const { cur } = buildView(b);
  if (!cur) return false;
  if (cur.kind === 'ppe' && id === 'object:ppe') { complete(ctx, 'ppe'); return true; }
  if (id === `build:${cur.id}`) { complete(ctx, cur.id); return true; }
  if (cur.kind === 'measure' && (id === 'component:combiner' || id.startsWith('module:'))) {
    if (!b.measured.includes(2)) measureString(ctx, b.measured.includes(1) ? 2 : 1);
    return true;
  }
  if (cur.kind === 'switch') {
    const sw = { 'component:acdist': 'ac', 'component:protection': 'dc', 'component:inverter': 'inv' }[id];
    if (sw) { pressSwitch(ctx, sw); return true; }
  }
  if (cur.kind === 'switchAll' && id === 'component:inverter') { complete(ctx, 'dOn'); return true; }
  return true;
}

export const buildDone = (app) => !!app.state.build?.complete;
