// The lesson flow, matched to the reference prototype ("Swiftee Solar PV Lab", see source/reference/reference-flow.md):
//   16 steps in 7 phases (Explore · Experiment · Configure · Install · Operate · Diagnose · Assess), in the order of the client review of
//   24 Dec 2026: film s01 → roof dangers + PPE s02 → parts s03 → levels s04 → inside a module s05 → sunlight and heat s06 → tilt s07 →
//   series / parallel s08 → 8-panel array s09 → install s00 → test and switch on s00t → shadow s10 → hot spot s11 → inverter s12 →
//   find the fault s13 → assessment s14 (ids are names, not positions). Each with one instruction, a task
//   checklist (acceptance conditions), its own controls + live readings in the right column, and 0–2 checks for understanding (CFUs)
//   asked when the learner presses Next. Next stays disabled until the tasks are done, reads "Check" while a CFU is pending and
//   "Finish" on the last step → score (3 stars) → "What you learned" (7 tiles) → trainer report.
//   Stall demo (?mode=demo): d0–d7, ~4 minutes, no CFUs, auto-restart after 75 s idle. Trainer (?trainer=1): every step unlocked.
// Physics, 3D and look are OURS (pvlib-port engine, rooftop model, ConveGenius design tokens); only the flow follows the reference.
import { state } from './state.js';
import { t, say, stopAudio } from './audio.js';
import { $ } from './dom.js';
import * as sc from './scene.js';
import * as lab from './lab.js';
import * as X from './extras.js';
import { Labels } from './labels.js';
import { F, set, onChange, newProgress, progress } from './fstate.js';
import { CFUS, cfuDone, recordAttempt, revealCfu, computeReport, level } from './cfu.js';
import { startBuild, endBuild, buildPick, buildInstr, buildDone, VIEWS } from './build.js';
import { WIDGETS, h, tf, n0, n1, hm } from './widgets.js';
import { startMission, finishMission, tankShadeTime, DX } from './mission.js';
import { toast, hideToast } from './toast.js';
import { sfx } from './sfx.js';
import { XAPI, screen as xScreen, question as xQuestion, tapObj } from './xapi.js';
import { frameIds, frameBox } from './cam.js';
import { DEFAULT_TOPO, CRACK, topology, PVSystem } from '../engine/sim/system.js';
import { call } from '../engine/sim/physics.js';
import { optionalJSON } from './env.js';
import * as THREE from 'three';
import { Swiftee } from './swiftee.js';

export const PHASES = ['explore', 'experiment', 'configure', 'install', 'operate', 'diagnose', 'assess'];
export const COMPONENTS = ['module', 'mounting', 'combiner', 'dccable', 'protection', 'inverter', 'acdist', 'meter', 'earthing'];
export const HAZARDS = ['edge', 'cabinet', 'cable', 'panel', 'obstruction'];
export const SECTIONS = ['array', 'dc', 'inverter', 'ac', 'building', 'grid'];
export const LEVELS = ['cell', 'module', 'string', 'array'];
export const LAYERS = ['glass', 'eva', 'cells', 'backsheet', 'frame', 'jbox', 'cables'];   // our hero module's parts (names: s2_*)

// engine inputs of the healthy, finished system: 21 March (equinox), noon, 23° south, 2 strings of 4, inverter on
const HEALTHY = { month: 2, day: 21, hour: 12, tilt: 23, az: 180, faults: [], fault: null, topo: DEFAULT_TOPO, invOn: true, gPOA: null, tCell: null };
const healthy = (p = {}) => { X.setSite('A'); if (F.site !== 'A') set({ site: 'A' }); lab.lab.shadeKey = ''; lab.set({ ...HEALTHY, ...p }); };
const componentOf = id => {
  if (id.startsWith('module:') || id.startsWith('cell:')) return 'module';
  if (id.startsWith('component:')) return id.split(':')[1];
  return null;
};
let film = Promise.resolve();
export const filmDone = () => film;                                                    // the tour waits for the opening film
const PARTS_VIEW = { at: [-1.7, .9, -1.1], d: 19, az: 34, el: 27 };
// roof dangers: each one has its own close view, the whole roof is framed so that all five are in sight
const HZ_VIEW = { ppe: { at: [-7.35, .55, -1.05], d: 3, az: 8, el: 24 }, all: { at: [-1.7, .8, -.4], d: 19.5, az: 40, el: 30 }, edge: { at: [-6.3, 2.2, -2.1], d: 7.5, az: 24, el: 20 }, cabinet: { at: [-4.1, 1.35, -3.35], d: 2.9, az: 58, el: 10, wall: 70 },
  cable: { at: [1.5, .08, 2.35], d: 3, az: 10, el: 32 }, panel: { at: [4.05, .95, 0], d: 6, az: 16, el: 32 }, obstruction: { at: [-3.1, .15, 2.7], d: 3.8, az: 8, el: 30 } };
const ppeOn = () => F.progress.ppe.length >= X.PPE.length;
const info = (title, body, extra = {}) => set({ info: { title, body, ...extra } });
const later = (fn, ms) => { const k = setTimeout(fn, ms); timers.push(k); return k; };
let timers = [], labels = null, leaveFns = [];
const onLeave = fn => leaveFns.push(fn);

// ===================================================================================================================================
export const STEPS = [
  { id: 's01', phase: 'explore', controls: ['readoutsLite'],
    enter() { sc.setMode('site'); healthy(); X.setFlow(true, .6); sc.view('overview', 10); if (!F.introShown && !state.langSwitch) { F.introShown = true; film = playIntro().then(() => { if (cur().id === 's01') sc.view('overview', 1200); }); } },
    leave() { X.setFlow(false); },
    tasks: () => [{ label: 's01.btn', done: !!F.progress.tasks.explore }],
    action: { label: 's01.btn', run() { progress(p => { p.tasks.explore = true; }); next(); } }, cfus: [] },
  { id: 's02', phase: 'explore', controls: ['ppeList', 'hazardList'],
    instr: () => ({ key: ppeOn() ? 's02.instr' : 's02.ppe' }),
    enter() { sc.setMode('site'); healthy(); X.show('hazards', true); X.show('ppe', true); X.setPpe(F.progress.ppe); F.progress.hazards.forEach(z => X.hazardFound(z, true));
      safetyMarks(); if (ppeOn()) guideHazard(1200); else sc.focusOn(HZ_VIEW.ppe, 1200); },
    leave() { X.show('hazards', false); X.show('ppe', false); X.highlight([]); },
    onPick(id) {
      let z = null;
      if (id.startsWith('ppe:')) { wearPpe(id.slice(4)); return true; }
      if (id === 'object:ppe') return true;
      if (id.startsWith('hazard:')) z = id.split(':')[1];
      else if (id.startsWith('module:') || id.startsWith('cell:')) z = 'panel';
      if (!z) return false; selectHazard(z); return true;
    },
    tasks: () => [{ label: 'ppe.task', done: ppeOn(), n: F.progress.ppe.length, total: X.PPE.length }, { label: 'c.hazards', done: F.progress.hazards.length >= 5, n: F.progress.hazards.length, total: 5 }], cfus: ['01'] },
  { id: 's03', phase: 'explore', controls: ['componentList'], labels: true,
    enter() { sc.setMode('site'); healthy(); sc.focusOn(PARTS_VIEW, 1200); X.show('la', true); },
    onPick(id) { const c = componentOf(id); if (!c || !COMPONENTS.includes(c)) return false; selectComponent(c); return true; },
    tasks: () => [{ label: 'c.components', done: COMPONENTS.every(c => F.progress.components.includes(c)), n: COMPONENTS.filter(c => F.progress.components.includes(c)).length, total: COMPONENTS.length }], cfus: ['02'] },
  { id: 's04', phase: 'explore', controls: ['hierarchy'],
    enter() { sc.setMode('site'); healthy(); showLevel('cell'); },
    leave() { lab.setHighlight(null); X.highlight([]); },
    tasks: () => [{ label: 'c.hierarchy', done: LEVELS.every(l => F.progress.levels.includes(l)), n: F.progress.levels.length, total: 4 }], cfus: ['03'] },
  { id: 's05', phase: 'explore', controls: ['explode', 'layers'], hero: true,
    enter() {
      sc.setMode('hero'); sc.showSky(false); lab.setThermal(false); sc.heroEnter(!state.langSwitch);
      const open = !!F.progress.tasks.exploded; set({ explode: open ? 1 : 0, solo: null }); if (!open) { sc.HERO.wait = 0; sc.HERO.pTo = 0; }   // starts closed: the learner opens it
      heroLabels();
    },
    leave() { sc.heroSway(false); sc.heroFocus(null); sc.heroGutter(null); set({ cellZoom: false }); sc.setMode('site'); },
    onPick(id) { if (!id.startsWith('layer:')) return false; selectLayer(id.split(':')[1]); return true; },
    tasks: () => { const tk = F.progress.tasks; return [{ label: 'c.explode', done: !!tk.exploded }, { label: 'c.layers', done: F.progress.layers.length >= 3, n: Math.min(3, F.progress.layers.length), total: 3 }, { label: 'c.cellZoom', done: !!tk.cellZoom }]; },
    cfus: ['04'] },
  { id: 's06', phase: 'experiment', controls: ['predict', 'sunHeat', 'ivCurve'],
    enter() { sc.setMode('site'); healthy({ gPOA: 1000, tCell: 25 }); sc.view('array', 1200); },
    leave() { lab.set({ gPOA: null, tCell: null }); },
    tasks: () => { const tk = F.progress.tasks; return [{ label: 'c.predict', done: !!tk.predicted06 }, { label: 'c.irradiance', done: !!tk.irrChanged }, { label: 'c.temperature', done: !!tk.tempChanged }]; },
    cfus: ['05'] },
  { id: 's07', phase: 'experiment', controls: ['readoutsLite', 'tilt', 'azimuth', 'hour', 'orientGoals'],
    // starts from a poor position (almost flat, facing south-west, 09:30) so both goals have to be found
    enter() { sc.setMode('site'); healthy({ hour: 9.5, tilt: 5, az: 240 }); sky(true); sc.view('wide', 1300); },
    leave() { lab.set({ tilt: 23, az: 180, hour: 12 }); sky(false); },
    tasks: () => { const tk = F.progress.tasks; return [{ label: 'c.goalNowTask', done: !!tk.orientChallenge }, { label: 'c.goalDayTask', done: !!tk.dayBest }]; },
    cfus: ['06'] },
  { id: 's08', phase: 'configure', controls: ['wiring', 'benchReadings'],
    enter() { sc.setMode('site'); healthy(); X.show('bench', true); set({ wiringMode: 'bench' }); wiringSync('bench');
      sc.focusOn({ at: [-5.6, .85, 4.6], d: 6.4, az: 6, el: 44 }, 1200); },
    leave() { X.show('bench', false); set({ wiringMode: null }); X.setCables('bench', [], false); },
    tasks: () => { const tk = F.progress.tasks; return [{ label: 's08.didSeries', done: !!tk.benchSeries }, { label: 's08.didParallel', done: !!tk.benchParallel }]; },
    cfus: ['07', '08'] },
  { id: 's09', phase: 'configure', controls: ['wiring', 'readouts'],
    enter() { sc.setMode('site'); healthy({ topo: [] }); lab.refreshNow(); set({ wiringMode: 'roof' }); X.showRoofTerminals(true); wiringSync('roof');
      frameBox(sc.moduleBox([0, 1, 2, 3, 4, 5, 6, 7]), { az: 0, el: 58, k: .9 }); },
    leave() { X.showRoofTerminals(false); set({ wiringMode: null }); if (!F.roofOk()) { lab.set({ topo: DEFAULT_TOPO }); } },
    tasks: () => [{ label: 'topo.ok', vars: { s: 4, p: 2 }, done: F.roofOk() }], cfus: ['09p'] },
  { id: 's00', phase: 'install', hideTasks: true, controls: ['build'],
    instr: () => buildInstr(), enter() { sc.setMode('site'); startBuild('full'); }, leave() { endBuild(); },
    onPick: id => buildPick(id), tasks: () => [{ label: 'b.task', done: buildDone() }], cfus: [] },
  { id: 's00t', phase: 'install', hideTasks: true, controls: ['build'],
    instr: () => buildInstr(), enter() { sc.setMode('site'); startBuild('test'); }, leave() { endBuild(); },
    onPick: id => buildPick(id), tasks: () => [{ label: 'b.task', done: buildDone() }], cfus: ['00'] },
  { id: 's10', phase: 'operate', controls: ['readoutsLite', 'hour', 'shadeCases', 'xrayToggle', 'site', 'shadeStats'], tank: true,
    enter() { sc.setMode('site'); const st = tankShadeTime(); healthy({ month: st.month, day: st.day, hour: 12 }); sky(true);
      frameIds(['object:tank', 'component:module'], { az: 28, el: 30, k: 1.0 }); },
    leave() { setOverlay('xray', false); setSite('A'); sky(false); },
    tasks: () => { const tk = F.progress.tasks; return [{ label: 'c.hour', done: !!tk.sawShade }, { label: 'ov.xray', done: !!tk.xrayShade }, { label: 'c.site', done: !!tk.triedSiteB }]; },
    cfus: ['09'] },
  { id: 's11', phase: 'operate', controls: ['readoutsLite', 'temperature', 'graphTemp', 'thermalToggle'],
    enter() { sc.setMode('site'); healthy({ faults: ['hotspot'] }); sc.view('arrayClose', 1200); },
    leave() { setOverlay('thermal', false); lab.set({ faults: [], tCell: null }); lab.setHighlight(null); },
    onPick(id) {
      if (!F.overlays.thermal || !id.startsWith('cell:')) return false;
      const [, mod, idx] = id.split(':'), c = +idx, d = Math.max(Math.abs((c % 6) - (CRACK.cell % 6)), Math.abs(((c / 6) | 0) - ((CRACK.cell / 6) | 0)));
      if (mod === 'M' + (CRACK.module + 1) && d <= 2) { progress(p => { p.tasks.hotspotFound = true; }); sfx('correct'); toast('s11.found', 'ok');
        const hi = Array.from({ length: 8 }, () => new Float32Array(144)); hi[CRACK.module][CRACK.cell] = 1; lab.setHighlight(hi); frameBox(sc.cellBox(CRACK.module, CRACK.cell, 1.2), { az: 10, el: 50, k: 1.4 }); }
      else { sfx('wrong'); toast('s11.notHot', 'hint'); }
      return true;
    },
    tasks: () => { const tk = F.progress.tasks; return [{ label: 'c.temperature', done: !!tk.tempChanged11 }, { label: 'ov.thermal', done: !!tk.hotspotFound }]; },
    cfus: ['10'] },
  { id: 's12', phase: 'operate', controls: ['sections', 'waveform'],
    enter() { sc.setMode('site'); healthy(); X.setFlow(true, 1); sc.focusOn(PARTS_VIEW, 1200); },
    leave() { X.setFlow(false); X.highlight([]); },
    onPick(id) {
      const map = { 'component:dccable': 'dc', 'component:protection': 'dc', 'component:combiner': 'dc', 'component:inverter': 'inverter', 'component:acdist': 'ac', 'component:meter': 'grid', 'object:stair': 'building' };
      let s = map[id]; if (!s && (id.startsWith('module:') || id.startsWith('cell:'))) s = 'array';
      if (!s) return false; selectSection(s); return true;
    },
    tasks: () => [{ label: 'c.sections', done: SECTIONS.every(s => F.progress.sections.includes(s)), n: F.progress.sections.length, total: SECTIONS.length }], cfus: ['11'] },
  { id: 's13', phase: 'diagnose', controls: ['readoutsLite', 'mission'],
    enter() { sc.setMode('site'); healthy(); if (!F.mission || F.mission.kind !== 'mission') startMission({ kind: 'mission', faults: F.trainerFault ? [F.trainerFault] : null, seed: F.missionSeed ?? (Date.now() % 100000) }); sc.view('overview', 1200); },
    leave() { finishMission(); },
    tasks: () => [{ label: 'm.task', done: !!((F.mission && F.mission.stage === 'done') || (F.missionResult && F.missionResult.stage === 'done')) }], cfus: ['12'] },
  { id: 's14', phase: 'assess', controls: ['readoutsLite', 'mission', 'reportBtn'], last: true,
    enter() { sc.setMode('site'); healthy(); set({ hintsReduced: true });
      const prev = F.missionResult ? F.missionResult.faults.map(f => f.id) : [];
      startMission({ kind: 'assessment', count: 2, exclude: prev, seed: (F.missionSeed ?? (Date.now() % 100000)) + 7 }); sc.view('overview', 1200); },
    leave() { finishMission(); set({ hintsReduced: false }); },
    tasks: () => [{ label: 'm.task', done: !!((F.mission && F.mission.stage === 'done') || (F.assessmentResult && F.assessmentResult.stage === 'done')) }], cfus: [] },
];

// four-minute stall route (Vibrant Gujarat booth)
export const DEMO = [
  { id: 'd0', hideTasks: true, controls: ['build'], instr: () => buildInstr(),
    enter() { sc.setMode('site'); startBuild('demo'); }, leave() { endBuild(); }, onPick: id => buildPick(id), tasks: () => [{ label: 'b.task', done: buildDone() }] },
  { id: 'd1', instr: 'demo.1', controls: ['readoutsLite'],
    enter() { sc.setMode('site'); healthy(); X.setFlow(true, .8); sc.view('overview', 1500); },
    leave() { X.setFlow(false); },
    action: { label: 'demo.1.btn', run() { swiftee.ask(swiftee.tl('gu', 'sw.chip.solar'), { forceLang: 'gu' }); progress(p => { p.tasks.demoAsked = true; }); } },
    tasks: () => [{ label: 'demo.1.btn', done: !!F.progress.tasks.demoAsked }] },
  { id: 'd2', instr: 'demo.2', controls: ['explode', 'layers'], hero: true,
    enter() { set({ swifteeOpen: false }); sc.setMode('hero'); sc.heroEnter(true); set({ explode: 1 }); heroLabels(); },
    leave() { sc.heroSway(false); sc.heroFocus(null); sc.heroGutter(null); set({ cellZoom: false }); sc.setMode('site'); },
    onPick(id) { if (!id.startsWith('layer:')) return false; selectLayer(id.split(':')[1]); return true; }, tasks: () => [] },
  { id: 'd3', instr: 'demo.3', controls: ['readoutsLite', 'tilt', 'azimuth'],
    enter() { sc.setMode('site'); healthy({ hour: 10, tilt: 10, az: 230 }); sky(true); sc.view('wide', 1300); }, leave() { sky(false); }, tasks: () => [] },
  { id: 'd4', instr: 'demo.4', controls: ['readoutsLite', 'hour', 'shadeStats'], tank: true,
    enter() { sc.setMode('site'); const st = tankShadeTime(); healthy({ month: st.month, day: st.day, hour: 12 }); sky(true); frameIds(['object:tank', 'component:module'], { az: 28, el: 30, k: 1.0 }); },
    leave() { sky(false); }, tasks: () => [] },
  { id: 'd5', instr: 'demo.5', controls: ['readoutsLite', 'hour', 'shadeStats', 'xrayToggle'],
    enter() { sc.setMode('site'); const st = tankShadeTime(); healthy({ month: st.month, day: st.day, hour: st.hour }); setOverlay('xray', true); sc.view('arrayClose', 1300); },
    leave() { setOverlay('xray', false); }, tasks: () => [] },
  { id: 'd6', instr: 'demo.6', controls: ['readoutsLite', 'mission'],
    enter() { sc.setMode('site'); healthy(); startMission({ kind: 'demo', faults: ['openString'] }); sc.view('overview', 1300); swiftee.say('demo.6'); },
    tasks: () => [{ label: 'm.task', done: !!(F.mission && F.mission.stage === 'done') }] },
  { id: 'd7', instr: 'demo.7', controls: ['readoutsLite', 'mission'], last: true,
    enter() { X.setFlow(true, 1); sc.view('overview', 1500); swiftee.say('demo.done'); }, leave() { X.setFlow(false); set({ mission: null }); }, tasks: () => [] },
];

// ===================================================================================================================================
const list = () => (F.mode === 'demo' ? DEMO : STEPS);
const cur = () => list()[F.idx];
export const swiftee = new Swiftee({ get step() { return cur(); }, go: i => go(i), openCfu: id => openCfu(id), list });
let hud = null;

export function begin() {
  if (!hud) buildHud();
  F.entered = false;
  if (F.mode === 'demo') demoIdle();
  go(F.idx || 0);
}
export function rerender() { if (!hud) return; renderStep(true); }
export function go(idx, { keepSim = false } = {}) {
  const L = list(); idx = Math.max(0, Math.min(L.length - 1, idx));
  const prev = cur();
  if (F.entered && prev && prev.leave) { try { prev.leave(); } catch (e) { console.error(e); } }
  cleanupStep();
  F.entered = true;
  const s = L[idx];
  set({ idx, cfuOpen: null, info: null, selected: null, overlays: { xray: false, thermal: false, flow: false }, endScreen: null, marks: [], solo: null, wireGuide: false, testing: null });
  F.idx = idx;
  if (!keepSim && s.enter) { try { s.enter(); } catch (e) { console.error('[enter ' + s.id + ']', e); } }
  try { lab.refreshNow(); } catch (e) { console.error(e); }            // widgets and task checks start from this step's own readings
  if (s.labels) componentLabels();
  if (s.tank) tankLabel();
  if (!state.langSwitch) xScreen(s.id, 'SCENE', s.phase || 'demo', idx);
  renderStep();
}
export function next() {
  const s = cur(), done = id => cfuDone(F.progress.cfu[id]);
  // Next always works (client, 24 Dec 2026): an unfinished step or an open question is simply left behind; a finished step asks its question first
  if (F.cfuOpen && !done(F.cfuOpen.id)) set({ cfuOpen: null });
  else if (F.cfuOpen) {
    const rest = (s.cfus || []).filter(id => !done(id));
    if (rest.length) { openCfu(rest[0]); return; }
    set({ cfuOpen: null });
  } else if (tasksDone()) {
    const pending = (s.cfus || []).filter(id => !done(id));
    if (pending.length && F.mode !== 'demo') { openCfu(pending[0]); return; }
  }
  if (s.last) {
    if (F.mode === 'demo') { restartDemo(); return; }
    if (s.leave) { try { s.leave(); } catch (e) { console.error(e); } F.entered = false; }
    set({ endScreen: 'score' }); return;
  }
  go(F.idx + 1);
}
export function back() { go(F.idx - 1); }
export function replayStep() {                                         // start this step again from its beginning
  const id = cur().id, m = { s00: 'full', s00t: 'test', d0: 'demo' }[id];
  if (m) { const b = { ...F.builds }; delete b[m]; set({ build: null, builds: b }); }
  if (id === 's01') F.introShown = false;
  if (id === 's02') { progress(p => { p.ppe = []; p.hazards = []; }); X.resetHazards(); }
  go(F.idx);
}
export function playAgain() {
  set({ progress: newProgress(), mission: null, missionResult: null, assessmentResult: null, messages: [], build: null, builds: {}, endScreen: null, reportOpen: false,
    bench: { cables: [], sel: null, topo: { valid: false, code: 'empty' }, v: 0, i: 0, p: 0 }, roof: { cables: [], sel: null, topo: { valid: false, code: 'empty' } }, introShown: true });
  X.resetHazards(); F.entered = !!F.entered; go(0);
}
export function restartDemo() {
  set({ progress: newProgress(), messages: [], mission: null, swifteeOpen: false, endScreen: null, build: null, builds: {} });
  hideToast(); go(0);
}
const tasksDone = () => (cur().tasks ? cur().tasks() : []).every(x => x.done);
function canContinue() {
  if (F.cfuOpen) return cfuDone(F.progress.cfu[F.cfuOpen.id]);
  if (F.mode === 'demo' || F.role === 'trainer') return true;                    // ?dev=1 keeps the gate: its Skip button completes a step
  return tasksDone();
}
export const devSkip = () => {                                       // ?dev=1: complete the current step's gate (tasks + CFUs) and move on
  const s = cur(); (s.cfus || []).forEach(id => { const r = F.progress.cfu[id] || (F.progress.cfu[id] = { attempts: 1, correct: true, firstTry: true, hints: 0 }); r.correct = true; });
  set({ cfuOpen: null });
  if (s.last) { set({ endScreen: 'score' }); return; }
  go(F.idx + 1);
};

// ---- CFUs -------------------------------------------------------------------------------------------------------------------------
const shuffle = a => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
export function openCfu(id) {
  const def = CFUS[id], st = { id, feedback: null, order: [], wrong: [], attempts: 0 };
  if (def.type === 'order') { let b = shuffle(def.items); for (let k = 0; k < 50 && b.some((x, i) => x === def.items[i]); k++) b = shuffle(def.items); st.shuffled = b; }
  if (def.type === 'choice') st.shuffled = shuffle(def.options);
  set({ cfuOpen: st, info: null, solo: null }); if (labels) { labels.resetAll(); if (cur().hero) { hideLabels(); sc.heroFocus(null); } }
  if (def.type === 'pick' && !cur().hero) { X.highlight([]); sc.view('overview', 1100); }   // the whole roof, so the part has to be found
  xQuestion('cfu_' + id, def.type.toUpperCase(), cur().phase, F.idx);
  say(def.q, tf(def.q));
}
function answerCfu(value) {
  const open = F.cfuOpen, def = CFUS[open.id];
  if (cfuDone(F.progress.cfu[open.id])) return;
  if (def.precondition && !def.precondition()) { set({ cfuOpen: { ...open, feedback: { kind: 'hint', key: def.preconditionMsg, retry: false } } }); sfx('wrong'); return; }
  let ok = false;
  if (def.type === 'choice') ok = value === def.correct;
  else if (def.type === 'pick') ok = def.correct(value);
  else if (def.type === 'order') ok = JSON.stringify(value) === JSON.stringify(def.items);
  else if (def.type === 'numeric') ok = Math.abs(Number(String(value).replace(/,/g, '')) - def.answer) <= def.tolerance;
  else if (def.type === 'task') ok = def.check();
  const res = recordAttempt(open.id, ok);
  const opts = def.type === 'choice' ? (open.shuffled || def.options) : def.list || [];
  const text = def.type === 'choice' ? t(value) : def.type === 'pick' ? pickLabel(value) : String(value ?? '');
  XAPI.answered(tapObj('cfu_' + open.id, text, opts.indexOf(value), (def.options || def.list || []).indexOf(value)), ok, res.attempts);
  let fb; const wrong = [...(open.wrong || [])];
  if (!ok && (def.type === 'choice' || def.type === 'pick') && !wrong.includes(value)) wrong.push(value);
  if (ok) { fb = { kind: 'ok', key: def.explain }; sfx('correct'); }
  else if (res.attempts >= 2 && def.type !== 'task') { revealCfu(open.id); fb = { kind: 'reveal', key: def.explain }; sfx('wrong'); }
  else { fb = { kind: 'hint', key: F.hintsReduced && res.attempts < 2 ? 'hint.limited' : def.hint }; sfx('wrong'); }
  set({ cfuOpen: { ...open, feedback: fb, wrong, order: def.type === 'order' && !ok && fb.kind !== 'reveal' ? [] : open.order, attempts: res.attempts } });
  if (ok || fb.kind === 'reveal') say(def.explain, (ok ? t('cfu.correct') : t('cfu.answerIs')) + ' ' + tf(def.explain)); else say(fb.key, tf(fb.key));
}
const pickLabel = v => { const [k, n] = String(v).split(':'); return k === 'layer' ? t('s2_' + n) : t('comp.' + n); };

// ---- picks (3D taps and list buttons) -------------------------------------------------------------------------------------------
export function handlePick(p) {
  const id = typeof p === 'string' ? p : p.id, cell = typeof p === 'string' ? null : p.cell;
  if (F.endScreen || F.reportOpen) return;
  const open = F.cfuOpen;
  if (open && CFUS[open.id].type === 'pick' && !cfuDone(F.progress.cfu[open.id])) {
    let v = id; const c = componentOf(id); if (c) v = 'component:' + c;
    if (id.startsWith('layer:')) { v = id; sc.heroFocus(id.split(':')[1]); } else X.highlight([v === 'component:module' ? 'module:M1' : v]);
    answerCfu(v); return;
  }
  // while a question is open the model is a picture to look at: nothing in it can be changed (a hands-on question is the exception)
  if (open && CFUS[open.id].type !== 'task' && /^(term|cable|build|ppe):/.test(id)) { toast('wire.locked', 'hint'); return; }
  if (id.startsWith('term:')) { const [, ctx, tm] = id.split(':'); pickTerminal(ctx, tm); return; }
  if (id.startsWith('cable:')) { const [, ctx, k] = id.split(':'); if (F.wiringMode === ctx) removeCable(ctx, +k); return; }
  const s = cur();
  if (s.onPick && (s.onPick(cell || id) || (cell && s.onPick(id)))) return;
  const c = componentOf(id);
  if (c) { info('comp.' + c, 'comp.' + c + '.f'); set({ selected: 'component:' + c }); X.highlight([c === 'module' ? id.replace(/^cell:(M\d).*/, 'module:$1') : 'component:' + c]); }
  else if (id === 'component:la') { info('comp.la', 'comp.la.f'); X.highlight(['component:la']); }
  else if (id === 'object:tank') info('obj.tank', 'hint.tankShade');
}
// PPE first: four items, each tapped on its own; only then is the roof open for the inspection
export function wearPpe(id) {
  if (F.progress.ppe.includes(id)) { info('ppe.' + id, 'ppe.' + id + '.f'); set({ selected: 'ppe:' + id }); return; }
  progress(p => { p.ppe.push(id); }); X.setPpe(F.progress.ppe); sfx(ppeOn() ? 'sparkle' : 'correct');
  info('ppe.' + id, 'ppe.' + id + '.f'); set({ selected: 'ppe:' + id }); say('ppe.' + id + '.f', t('ppe.' + id) + '. ' + t('ppe.' + id + '.f')); safetyMarks();
  if (ppeOn()) { toast('ppe.done', 'ok'); quiet = performance.now() + 5200; later(() => guideHazard(2200), 1800); later(() => narrateNow(), 5200); }
}
// step 2 always shows ONE place to tap: the camera is close to it, the arrow stands over it and its label says "Tap here"
const nextHazard = () => HAZARDS.find(z => !F.progress.hazards.includes(z));
function safetyMarks(wait = false) {
  if (!ppeOn()) { const nx = X.PPE.find(p => !F.progress.ppe.includes(p));
    set({ marks: X.PPE.filter(p => !F.progress.ppe.includes(p)).map(p => ({ id: 'ppe:' + p, name: p === nx ? ['lb.tap', { key: 'ppe.' + p }] : ['ppe.' + p], pos: () => X.X.ppe[p].getWorldPosition(new THREE.Vector3()), now: p === nx, pick: 'ppe:' + p })) }); return; }
  const nx = wait ? null : nextHazard();
  set({ marks: HAZARDS.filter(z => z === nx || F.progress.hazards.includes(z)).map(z => ({ id: 'hz:' + z, name: z === nx ? ['lb.danger'] : ['hazard.' + z], pos: () => X.X.markers[z].position, now: z === nx, done: z !== nx, pick: 'hazard:' + z })) });
}
let hzRun = 0;
function guideHazard(ms = 1500) {                                       // fly to the next danger that is still to be found; none left: the whole roof
  if (cur().id !== 's02' || F.cfuOpen || !ppeOn()) return; const z = nextHazard();
  set({ info: null, selected: null }); X.highlight([]); lab.setHighlight(null); sc.focusOn(HZ_VIEW[z || 'all'], ms); safetyMarks();
}
export function selectHazard(z) {
  if (!ppeOn()) { sfx('wrong'); toast('ppe.first', 'hint'); return; }
  const first = !F.progress.hazards.includes(z);
  progress(p => { if (!p.hazards.includes(z)) p.hazards.push(z); });
  X.hazardFound(z, true); if (first) sfx(F.progress.hazards.length >= 5 ? 'sparkle' : 'correct');
  info('hazard.' + z, 'hazard.' + z + '.f', { note: 'hazard.trainerNote' }); set({ selected: 'hazard:' + z });
  X.highlight(z === 'panel' ? [] : ['hazard:' + z]); if (z === 'panel') { const hi = Array.from({ length: 8 }, () => new Float32Array(144)); hi[7].fill(.7); lab.setHighlight(hi); } else lab.setHighlight(null);
  safetyMarks(true); sc.focusOn(HZ_VIEW[z], 900);
  const run = ++hzRun; later(() => { if (run === hzRun) guideHazard(); }, 6000);   // time to read why it is unsafe, then on to the next one
  say('hazard.' + z + '.f', t('hazard.' + z) + '. ' + t('hazard.' + z + '.f'));
}
const COMP_VIEW = { combiner: VIEWS.ajb, protection: { ...VIEWS.south, at: [-6.55, 1.38, -2.5], d: 2 }, inverter: { ...VIEWS.south, at: [-5.55, 1.38, -2.5], d: 2.2 }, acdist: { ...VIEWS.east, at: [-4.2, 1.34, -3.35], d: 2 }, meter: { ...VIEWS.east, at: [-4.2, 1.5, -4], d: 2 },
  earthing: VIEWS.earth, module: { at: [-2.88, .9, 0], d: 5.2, az: 14, el: 34 }, mounting: { at: [-3.4, .4, .3], d: 5, az: -48, el: 6 }, dccable: { at: [-5.2, .45, -1.5], d: 5.2, az: 30, el: 24 } };
export function selectComponent(c) {
  if (F.solo === c) { showAllLabels(); return; }                         // the same label again: all the names come back
  const first = !F.progress.components.includes(c);
  progress(p => { if (!p.components.includes(c)) p.components.push(c); }); if (first) sfx(COMPONENTS.every(x => F.progress.components.includes(x)) ? 'sparkle' : 'tap');
  info('comp.' + c, 'comp.' + c + '.f'); set({ selected: 'component:' + c, solo: c });
  X.highlight([c === 'module' ? 'module:M2' : 'component:' + c]); if (c === 'module') { const hi = Array.from({ length: 8 }, () => new Float32Array(144)); hi[1].fill(.7); lab.setHighlight(hi); } else lab.setHighlight(null);
  sc.focusOn(COMP_VIEW[c], 1200);
  if (labels) { labels.setDone(c, true); labels.setActive(c, true); }
  say('comp.' + c + '.f', t('comp.' + c) + '. ' + t('comp.' + c + '.f'));
}
// label sections (system parts, module layers): one label chosen = the others step aside, a line says how to bring them back
function showAllLabels() {
  const hero = !!cur().hero; set({ solo: null, selected: null, info: null }); stopAudio(); X.highlight([]); lab.setHighlight(null);
  if (labels) labels.resetAll();
  if (hero) { sc.heroFocus(null); sc.heroLook(null, 1000, true); } else sc.focusOn(PARTS_VIEW, 1200);
}
function hideLabels() { if (labels) labels.items.forEach(l => labels.setFaded(l, true)); }
export function showLevel(l) {
  progress(p => { if (!p.levels.includes(l)) p.levels.push(l); });
  info('h.' + l, 'h.' + l + '.f'); set({ selected: l });
  const hi = Array.from({ length: 8 }, () => new Float32Array(144)), mods = { cell: [0], module: [0], string: [0, 1, 2, 3], array: [0, 1, 2, 3, 4, 5, 6, 7] }[l];
  if (l === 'cell') hi[0][14 * 6 + 2] = 1; else mods.forEach(m => hi[m].fill(.85));
  lab.setHighlight(hi);
  if (l === 'cell') frameBox(sc.cellBox(0, 14 * 6 + 2, .9), { az: 6, el: 52, k: 1.4 });
  else frameBox(sc.moduleBox(mods), { az: 12, el: 38, k: l === 'module' ? 1.4 : 1.1 });
  say('h.' + l + '.f', t('h.' + l) + '. ' + t('h.' + l + '.f'));
}
export function selectLayer(n) {
  if (F.solo === n) { showAllLabels(); return; }
  progress(p => { if (!p.layers.includes(n)) p.layers.push(n); });
  if (F.explode < .6) setExplode(1);                                     // a layer can only be seen in the open stack
  info('s2_' + n, 's2_' + n + 'D'); set({ selected: 'layer:' + n, cellZoom: false, solo: n });
  sc.heroSway(false); sc.heroFocus(n); sc.heroLook(n, 1100);
  if (labels) { labels.setActive(n, true); labels.setDone(n, true); }
  say('s2_' + n + 'D', t('s2_' + n) + '. ' + t('s2_' + n + 'D'));
}
export function selectSection(s) {
  progress(p => { if (!p.sections.includes(s)) p.sections.push(s); });
  const o = lab.lab.out || {};
  info('route.' + s, 'route.' + s + '.f', { vars: { v: n0(o.vDC), i: (o.iDC || 0).toFixed(1) } }); set({ selected: 'route:' + s });
  const ids = { array: ['component:module'], dc: ['component:combiner', 'component:dccable', 'component:protection'], inverter: ['component:inverter'], ac: ['component:acdist'], building: ['object:stair'], grid: ['component:meter'] }[s];
  X.highlight(ids.filter(i => i !== 'object:stair'));
  sc.focusOn({ array: { at: [0, .8, 0], d: 13, az: 18, el: 28 }, dc: COMP_VIEW.dccable, inverter: COMP_VIEW.inverter, ac: COMP_VIEW.acdist, building: { at: [-6.3, 1.4, -3.4], d: 10, az: 34, el: 18 }, grid: COMP_VIEW.meter }[s], 1100);
}
// cell zoom (s05): a cross-section of one cell in the detail card, camera on the cell layer
function cellZoom(on) {
  hideLabels(); set({ solo: null, selected: null, cellZoom: on, info: on ? { title: 'xs.title', body: 'xs.stylised', xs: true } : null });
  if (on) { progress(p => { p.tasks.cellZoom = true; }); sc.heroFocus('cells'); } else sc.heroFocus(null);
}
function setExplode(v) { if (F.solo) { sc.heroFocus(null); sc.heroLook(null, 800, true); } hideLabels(); set({ explode: v, solo: null, info: null, selected: null }); sc.HERO.pTo = v; sc.HERO.wait = 0; sc.S.explodeTo = v; sc.wake(2000); }

// ---- overlays, site, sky ---------------------------------------------------------------------------------------------------------
function xrayPaint() {
  const o = lab.lab.out; if (!o || !F.overlays.xray) return;
  const hi = o.modules.map((md, m) => { const a = new Float32Array(144), sh = lab.lab.sys.inp.shade; for (let c = 0; c < 144; c++) { const g = ((c % 6) / 2) | 0; a[c] = md.diodeOn && md.diodeOn[g] ? .9 : sh[m * 144 + c] > .3 ? .45 : 0; } return a; });
  lab.setHighlight(hi);
}
function setOverlay(k, on) {
  set({ overlays: { ...F.overlays, [k]: on } });
  if (k === 'thermal') lab.setThermal(on);
  if (k === 'xray') { if (on) xrayPaint(); else lab.setHighlight(null); }
}
function setSite(s) {
  set({ site: s }); X.setSite(s); lab.lab.shadeKey = ''; lab.schedule();
  if (s === 'B') progress(p => { p.tasks.triedSiteB = true; });
}
function sky(on) { sc.showSky(on); if (on) sc.setSunPath(lab.sunPath()); }

// ---- virtual wiring (bench s08 + roof s09) -----------------------------------------------------------------------------------------
const W = ctx => (ctx === 'bench' ? F.bench : F.roof);
const IDS = { bench: ['A', 'B'], roof: [1, 2, 3, 4, 5, 6, 7, 8].map(i => 'M' + i) };
let benchMod = null;
function benchCurve() { if (!benchMod) benchMod = call('moduleIV', { cellIrr: new Float32Array(144).fill(1000), tCell: 25, points: 120 }); return benchMod; }
const wiringLocked = () => !!F.cfuOpen && (CFUS[F.cfuOpen.id].type !== 'task' || cfuDone(F.progress.cfu[F.cfuOpen.id]));
const lockedNow = () => { if (!wiringLocked()) return false; sfx('wrong'); toast('wire.locked', 'hint'); return true; };
function pickTerminal(ctx, tm) {
  if (F.wiringMode !== ctx || lockedNow()) return;
  const w = { ...W(ctx) }; sfx('tap');
  if (!w.sel) { w.sel = tm; w.msg = null; }
  else if (w.sel === tm) w.sel = null;
  else {
    const a = w.sel, b = tm, mod = x => x.replace(/[+-]$/, '');
    let block = null;
    if (mod(a) === mod(b) && a !== b) block = 'topo.short_module';
    else if ((a === 'IN+' && b === 'IN-') || (a === 'IN-' && b === 'IN+')) block = 'topo.short_load';
    else if (w.cables.some(c => (c[0] === a && c[1] === b) || (c[0] === b && c[1] === a))) block = 'topo.duplicate';
    if (block) { w.msg = block; sfx('wrong'); } else { w.cables = [...w.cables, [a, b]]; w.msg = null; }
    w.sel = null;
  }
  set({ [ctx]: w }); wiringSync(ctx);
}
function removeCable(ctx, k) { if (lockedNow()) return; const w = { ...W(ctx) }; w.sel = null; w.cables = w.cables.filter((_, i) => i !== k); w.msg = null; set({ [ctx]: w }); wiringSync(ctx); sfx('tap'); }
function clearWiring() { const ctx = F.wiringMode; if (!ctx || lockedNow()) return; set({ [ctx]: { ...W(ctx), cables: [], sel: null, msg: null } }); wiringSync(ctx); }
function wiringSync(ctx) {
  const w = W(ctx), tp = topology(IDS[ctx], w.cables);
  X.setCables(ctx, w.cables, true); X.setTermSelected(ctx, w.sel);
  if (ctx === 'bench') {
    let v = 0, i = 0, p = 0;
    if (tp.valid) { const m = benchCurve(), s = tp.strings.map(st => st.length > 1 ? call('seriesIV', st.map(() => m)) : m), a = s.length > 1 ? call('parallelIV', s) : s[0], mp = call('mpp', a); v = mp.vmp; i = mp.imp; p = mp.pmp; }
    set({ bench: { ...w, topo: tp, v, i, p } });
    if (tp.valid && tp.series === 2) progress(q => { if (!q.tasks.benchSeries) { q.tasks.benchSeries = { v, i, p, cables: w.cables }; sfx('correct'); toast('wire.seriesOk', 'ok', { v: n1(v), i: i.toFixed(1) }, 7000); F.wireGuide = false; } });
    if (tp.valid && tp.parallel === 2) progress(q => { if (!q.tasks.benchParallel) { q.tasks.benchParallel = { v, i, p, cables: w.cables }; sfx('correct'); toast('wire.parallelOk', 'ok', { v: n1(v), i: i.toFixed(1) }, 7000); } });
  } else {
    set({ roof: { ...w, topo: tp } });
    const topo = tp.valid ? tp.strings.map(s => s.map(id => +id.slice(1) - 1)) : [];
    lab.set({ topo, invOn: true }); const o = lab.refreshNow();
    set({ invRunning: o.status === 'ok' });
    if (F.roofOk()) sfx('sparkle');
  }
}

// ---- 3D labels --------------------------------------------------------------------------------------------------------------------
const LBL = { module: 'array.M02', mounting: 'array.rails', combiner: 'bos.junction', dccable: 'bos.tray', protection: 'bos.dcdb', inverter: 'bos.inverter', acdist: 'bos.acdb', meter: 'bos.meter', earthing: 'bos.earth' };
const keepOut = () => { const r = sc.panelRect(); return r && sc.cardKind(r) === 'left' ? r.right : 0; };
function componentLabels() {
  labels = new Labels($('#labels'), COMPONENTS.map(c => ({ id: c, text: t('comp.' + c), pos: sc.stickTo(() => { const n = sc.node(LBL[c]); return n ? [n] : X.objectsOf('component:' + c); }, () => sc.nodeWorld(LBL[c])) })), { keepOut, lift: 40, onClick: c => { sfx('tap'); handlePick('component:' + c); } });
  COMPONENTS.forEach(c => labels.setDone(c, F.progress.components.includes(c)));
  const f = () => labels && labels.update(); sc.onFrame.fns.add(f); onLeave(() => sc.onFrame.fns.delete(f)); setTimeout(() => sc.wake(400), 50);
}
// names over the 3D scene for this moment (F.marks: next target with the arrow, fitted parts, tool readings, the revealed fault)
let markL = null, markKey = '';
function syncMarks() {
  const M = F.cfuOpen ? [] : F.marks || [], key = state.lang + JSON.stringify(M.map(m => [m.id, m.name, m.text, !!m.now, !!m.done])); if (key === markKey) return; markKey = key;
  if (markL) { markL.destroy(); sc.onFrame.fns.delete(markL.fn); markL = null; }
  M.forEach(m => { const id = m.on || m.pick || (m.done && 'build:' + m.id); if (id && !m.stuck) { const seed = m.pos; m.pos = sc.stickTo(() => X.meshesFor(id), () => seed()); m.stuck = true; } });   // the dot sits on the part itself
  const now = M.find(m => m.now); X.pointAt(now ? now.pos : null); if (!M.length) return;
  markL = new Labels($('#labels'), M.map(m => ({ id: m.id.replace(/\W/g, '_'), text: m.text || tf(m.name[0], m.name[1] && m.name[1].key ? { n: t(m.name[1].key) } : m.name[1]), pos: Object.defineProperty(() => m.pos() || new THREE.Vector3(0, -99, 0), 'hidden', { get: () => m.pos.hidden }), always: !!m.now, lift: m.now ? 142 : m.lift || 46 })),
    { keepOut, onClick: id => { const m = M.find(x => x.id.replace(/\W/g, '_') === id); if (m && m.pick) handlePick(m.pick); } });
  M.forEach((m, i) => { const l = markL.items[i]; l.el.classList.toggle('done', !!m.done); if (m.now) { l.el.classList.add('highlight'); markL.setLineColor(l, true); } if (!m.pick) l.el.classList.add('static'); });
  const L = markL; L.fn = () => L.update(); sc.onFrame.fns.add(L.fn); sc.wake(600);
}
function tankLabel() {
  const L = new Labels($('#labels'), [{ id: 'tank', text: t('obj.tank'), pos: sc.stickTo(() => X.objectsOf('object:tank'), () => sc.nodeWorld('site.tank').add(new THREE.Vector3(0, .8, 0))) }], { keepOut, lift: 30 });
  const f = () => L.update(); sc.onFrame.fns.add(f); onLeave(() => { sc.onFrame.fns.delete(f); L.destroy(); });
}
function heroLabels() {
  const gutter = () => Math.round(Math.min((labels ? labels.maxWidth() : 160) + 34, innerWidth * .3));
  labels = new Labels($('#labels'), LAYERS.map(id => ({ id, text: t('s2_' + id), pos: () => sc.heroAnchor(id) })),
    { onClick: id => { sfx('tap'); handlePick('layer:' + id); }, layout: 'column', project: sc.projectRef, colX: () => innerWidth - sideW() - gutter() + 8 });
  sc.heroGutter(() => gutter() + sideW());
  LAYERS.forEach(id => labels.setDone(id, F.progress.layers.includes(id))); hideLabels();   // the exploded view stays clean: a name appears when its layer is chosen
  const f = () => labels && labels.update(); sc.onFrame.fns.add(f); onLeave(() => sc.onFrame.fns.delete(f));
  sc.heroWhenOpen(() => { if (!F.progress.layers.length) setTimeout(() => sc.heroSway(true), 900); });
}
const sideW = () => { const s = $('#side'); return s && !s.hidden && innerWidth > 760 ? innerWidth - s.getBoundingClientRect().left + 12 : 0; };
function cleanupStep() {
  timers.forEach(clearTimeout); timers = []; stopAudio(); hideToast();
  leaveFns.splice(0).forEach(f => { try { f(); } catch (e) { console.error(e); } });
  if (labels) { try { labels.destroy(); } catch (e) {} labels = null; }
  if (markL) { sc.onFrame.fns.delete(markL.fn); markL.destroy(); markL = null; } markKey = ''; X.pointAt(null); X.showTester(null);
  document.querySelectorAll('#labels > *').forEach(e => e.remove());
  X.highlight([]); lab.setHighlight(null); lab.setThermal(false); sc.lockCamera(false);
}

// ---- intro film (Cycles flythrough) before s01, cross-dissolving into the live scene; only when assets.json switches it on -------------
function playIntro() {
  return new Promise(async res => {
    const j = await optionalJSON('intro', 'assets/video/intro_end_pose.json');
    const V3 = a => Array.isArray(a) && a.length >= 3 ? { x: +a[0], y: +a[1], z: +a[2] } : a && a.x != null ? a : null;
    const pos = j && V3(j.position || j.pos || j.camera || j.eye), tgt = j && V3(j.target || j.tgt || j.look_at || j.lookAt);
    if (!pos || !tgt) { res(false); return; }
    let fov = +(j.fov || j.fov_deg || j.vfov || 0); if (!fov && j.lens_mm) { const hh = 2 * Math.atan(18 / j.lens_mm); fov = 2 * Math.atan(Math.tan(hh / 2) / (16 / 9)) * 180 / Math.PI; }
    const wrap = h('div', { class: 'intro', id: 'intro' }), v = h('video', { playsinline: true, preload: 'auto' }); v.muted = true; v.playsInline = true;
    if (j.poster !== false) v.poster = j.poster || 'assets/video/intro_poster.jpg'; v.src = j.video || 'assets/video/intro.mp4';
    const skip = h('button', { class: 'btn btn-sm intro-skip', type: 'button' }, t('tSkip')); const cap = h('p', { class: 'intro-cap' }, t('s01.film')); wrap.append(v, cap, skip); document.body.append(wrap); if (F.narration) say('s01.film', t('s01.film'));
    let ended = false;
    const end = () => { if (ended) return; ended = true; sc.setPose(sc.vec3(pos), sc.vec3(tgt), fov || null); wrap.classList.add('out'); setTimeout(() => wrap.remove(), 1100); res(true); };
    v.addEventListener('ended', end); v.addEventListener('error', end); skip.onclick = () => { stopAudio(); end(); };
    onLeave(() => { if (!ended) { ended = true; wrap.remove(); res(false); } });
    const pl = v.play(); if (pl && pl.catch) pl.catch(() => end());
    setTimeout(() => { if (!ended && v.readyState < 2) end(); }, 6000);
  });
}

// ===================================================================================================================================
// HUD: identity (step title) · #panel task card (phase, instruction, tasks, detail, CFU, action) · #side readings + controls ·
// dock (Previous · 6 phase dots · "Step n of 15" · Next / Check / Finish) · toast · thermal / X-ray legend · Swiftee drawer · end screens
let widgets = [], els = {};
function buildHud() {
  hud = true;
  els.panel = $('#panel'); els.side = $('#side'); els.legend = $('#legend'); els.end = $('#endOv'); els.rep = $('#repOv'); els.lhint = h('div', { id: 'labelHint', role: 'status', hidden: true, onclick: () => showAllLabels() }); document.body.append(els.lhint);
  $('#prev').onclick = () => { stopAudio(); sfx('tap'); back(); };
  $('#next').onclick = () => { stopAudio(); sfx('tap'); next(); };
  X.onPick(p => handlePick(p));
  onChange(update);
  lab.on(() => { widgets.forEach(w => { try { w.update(); } catch (e) { console.error(e); } }); tick(); });
  addEventListener('keydown', e => { if (e.key === 'Escape') set({ info: null, swifteeOpen: false, reportOpen: false }); });
  swiftee.mount($('#drawer'), $('#swb'));
}
// live task checks that depend on the engine state
function tick() {
  const s = cur(), o = lab.lab.out; if (!o || !s) return;
  if (s.id === 's10') {
    let n = 0; const sh = lab.lab.sys.inp.shade; for (let k = 0; k < sh.length; k++) n += sh[k];
    const p = {}; if (n > 4 && F.progress.tasks.hourMoved && !F.progress.tasks.sawShade) p.sawShade = true;
    if (n > 4 && F.overlays.xray && !F.progress.tasks.xrayShade) p.xrayShade = true;
    if (Object.keys(p).length) progress(q => Object.assign(q.tasks, p));
  }
  if (F.overlays.xray) xrayPaint();
  if (s.id === 's09') set({ invRunning: o.status === 'ok' });
}
const ctx = { wearPpe, removeCable, wiringLocked, speak: f => { say(f.sub ? f.key + '#' + f.sub : f.vars ? f.key + '#v' : f.key, tf(f.key, f.vars) + (f.sub ? ' ' + t(f.sub) : '')); }, HAZARDS, COMPONENTS, LEVELS, LAYERS, SECTIONS, selectHazard, handlePick, showLevel, selectSection, setExplode, cellZoom, pickTerminal, clearWiring, setSite, setOverlay, shadeTime: tankShadeTime };

function renderStep(keep = false) {
  const s = cur(), demo = F.mode === 'demo';
  // panel skeleton
  const p = els.panel; p.innerHTML = ''; p.className = 'flow'; p.hidden = false;
  els.eyebrow = h('div', { class: 'eyebrow' }, demo ? tf('demo.step', { n: F.idx + 1, total: DEMO.length }) : t('phase.' + s.phase));
  els.instr = h('p', { class: 'instr' }); els.tasks = h('ul', { class: 'tasks' }); els.detail = h('div', { class: 'detail-wrap' }); els.cfu = h('div', { class: 'cfu-wrap' });
  els.actions = h('div', { class: 'actions' });
  els.actionBtn = s.action ? h('button', { class: 'btn go', type: 'button', onclick: () => { stopAudio(); sfx('tap'); s.action.run(); } }, t(s.action.label)) : null;
  if (els.actionBtn) els.actions.append(els.actionBtn);
  p.append(els.eyebrow, els.instr, els.tasks, els.detail, els.cfu, els.actions);
  p.scrollTop = 0;
  // side column
  widgets = (s.controls || []).map(id => { const w = WIDGETS[id](ctx); w.id = id; return w; });
  els.side.replaceChildren(...widgets.map(w => w.el)); els.side.hidden = !widgets.length; els.side.scrollTop = 0;
  // dock
  const n = demo ? DEMO.length : PHASES.length, steps = $('#steps');
  steps.replaceChildren(...Array.from({ length: n }, () => h('i', {}))); steps.hidden = false; steps.setAttribute('aria-valuemax', String(n));
  $('#stepLabel').hidden = false; $('#bl').hidden = false; $('#prev').hidden = F.idx === 0; $('#next').hidden = false;
  els.cfuKey = els.infoKey = els.instrKey = null; els.endKey = els.repKey = null;
  update(); if (!keep) narrate();
}
let lastSaid = '', quiet = 0;
export function narrateNow() { lastSaid = ''; narrate(); }
function narrate() {
  if (state.tourActive) return;
  const s = cur(), ins = typeof s.instr === 'function' ? s.instr() : { key: s.instr || s.id + '.instr' };
  const k = ins.key + JSON.stringify(ins.vars || {}) + state.lang;
  if (k === lastSaid || F.endScreen) return; lastSaid = k;
  if (!F.narration) return;
  if (performance.now() < quiet) { lastSaid = ''; return; }             // let the explanation of the last tap finish
  say(ins.vars && ins.vars.n ? ins.key + '#' + ins.vars.n : ins.key, tf(ins.key, ins.vars));
}
function update() {
  if (!hud || !els.instr) return;
  const s = cur(), demo = F.mode === 'demo';
  widgets.forEach(w => { try { w.update(); } catch (e) { console.error(e); } });
  $('#idTitle').textContent = demo ? t('demo.t' + F.idx) : t(s.id + '.title');
  const ins = typeof s.instr === 'function' ? s.instr() : { key: s.instr || s.id + '.instr' };
  const it = tf(ins.key, ins.vars); if (els.instr.textContent !== it) { els.instr.textContent = it; narrate(); }
  const tasks = s.tasks ? s.tasks() : [];
  els.tasks.replaceChildren(...tasks.map(tk => h('li', { class: tk.done ? 'done' : '' }, tf(tk.label, tk.vars), tk.total ? h('small', {}, ' · ' + tf('task.progress', { n: tk.n, total: tk.total })) : '')));
  els.tasks.hidden = !tasks.length || s.hideTasks || (tasks.length === 1 && s.action && tasks[0].label === s.action.label);
  // dock
  const curDot = demo ? F.idx : PHASES.indexOf(s.phase);
  [...$('#steps').children].forEach((d, i) => { d.className = i === curDot ? 'on' : i < curDot ? 'done' : ''; });
  $('#steps').setAttribute('aria-valuenow', String(curDot + 1));
  $('#stepLabel').textContent = tf('shell.step', { n: F.idx + 1, total: list().length });
  const pending = (s.cfus || []).filter(id => !cfuDone(F.progress.cfu[id]));
  const showCheck = !F.cfuOpen && pending.length > 0 && tasksDone() && !demo;
  const nb = $('#next');
  nb.textContent = demo && s.last ? t('btn.restart') : showCheck ? t('btn.check') : s.last ? t('shell.finish') : t('shell.next');
  nb.disabled = false; nb.title = ''; nb.classList.toggle('early', !canContinue());
  nb.setAttribute('aria-label', nb.textContent);
  $('#prev').textContent = t('shell.prev'); $('#prev').hidden = F.idx === 0 || (demo && F.idx === 0);
  if (els.actionBtn) els.actionBtn.hidden = !!F.cfuOpen;
  renderCfu(); renderInfo(); syncMarks();
  els.lhint.hidden = !F.solo; if (F.solo) els.lhint.textContent = t('lbl.again');
  els.side.style.display = F.cfuOpen && CFUS[F.cfuOpen.id].type === 'order' ? 'none' : '';
  legend(); renderEnd(); renderReport(); swiftee.render();
  if (F.overlays.xray) xrayPaint();
}

function renderCfu() {
  const open = F.cfuOpen, rec = open ? F.progress.cfu[open.id] : null, key = open ? JSON.stringify(open) + state.lang + JSON.stringify(rec || {}) : null;
  if (key === els.cfuKey) return; els.cfuKey = key; els.cfu.replaceChildren(); if (!open) return;
  const def = CFUS[open.id], done = cfuDone(rec), revealed = !!(rec && rec.revealed && !rec.correct), wrong = open.wrong || [], body = [];
  if (def.type === 'choice' || def.type === 'pick') {
    const opts = def.type === 'choice' ? (open.shuffled || def.options) : def.list;
    if (def.type === 'pick') body.push(h('p', { class: 'cfu-note' }, t('cfu.pickHint') + ' ' + t('cfu.pickList')));
    body.push(...opts.map(o => { const right = def.type === 'choice' ? o === def.correct : def.correct(o), cls = done && right ? 'ok' : wrong.includes(o) ? 'no' : '';
      return h('button', { class: 'opt ' + cls, type: 'button', disabled: done || wrong.includes(o), onclick: () => { sfx('tap'); if (def.type === 'pick') handlePick(o); else answerCfu(o); } }, h('span', { class: 'opt-t' }, def.type === 'pick' ? pickLabel(o) : t(o))); }));
  } else if (def.type === 'order') {
    const chosen = done ? def.items : (open.order || []), rem = (open.shuffled || def.items).filter(i => !chosen.includes(i));
    body.push(h('p', { class: 'cfu-note' }, t('cfu.03.tap')));
    body.push(h('div', { class: 'order' }, h('div', { class: 'slots' }, def.items.map((_, i) => h('div', { class: 'slot' + (chosen[i] ? ' filled' : '') }, chosen[i] ? t(chosen[i]) : String(i + 1)))),
      h('div', { class: 'chips' }, rem.map(it => h('button', { class: 'chip', type: 'button', disabled: done, onclick: () => { sfx('tap'); const nx = [...chosen, it]; if (nx.length === def.items.length) answerCfu(nx); else set({ cfuOpen: { ...open, order: nx, feedback: null } }); } }, t(it))))));
  } else if (def.type === 'numeric') {
    const inp = h('input', { type: 'number', inputmode: 'numeric', 'aria-label': t('cfu.numeric'), placeholder: t('cfu.numeric'), disabled: done, value: revealed ? String(def.answer) : null });
    body.push(h('form', { class: 'num-row', onsubmit: e => { e.preventDefault(); answerCfu(inp.value); } }, inp, h('button', { class: 'btn', type: 'submit', disabled: done }, t('btn.submit'))));
  } else if (def.type === 'task') {
    body.push(h('p', { class: 'cfu-note' }, t(def.note)));
    body.push(h('button', { class: 'btn', type: 'button', disabled: done, onclick: () => answerCfu() }, t('btn.submit')));
  }
  let fb = null; const f = open.feedback;
  if (f) {
    if (f.kind === 'ok') fb = h('p', { class: 'fb ok' }, h('b', {}, t('cfu.correct') + ' '), tf(f.key));
    else if (f.kind === 'reveal') fb = h('p', { class: 'fb ' + (def.critical ? 'critical' : 'no') }, h('b', {}, t('cfu.answerIs') + ' '), tf(f.key), def.critical ? h('span', { class: 'muted' }, ' ' + t('cfu.remediate')) : null);
    else fb = h('p', { class: 'fb hint' }, h('b', {}, t('cfu.notQuite') + ' '), tf(f.key), f.retry === false ? null : h('span', { class: 'muted' }, ' ' + t('cfu.tryAgain') + '.'));
  }
  els.cfu.append(h('div', { class: 'cfu-card' + (done ? ' answered' : '') }, h('div', { class: 'cfu-tag' }, t('cfu.title'), def.critical ? h('span', { class: 'crit' }, t('sum.safety')) : null), h('p', { class: 'cfu-q' }, tf(def.q)), ...body, fb));
  if (done) setTimeout(() => $('#next').focus({ preventScroll: true }), 50);
  requestAnimationFrame(() => { els.panel.scrollTop = els.panel.scrollHeight; });
}
function renderInfo() {
  const i = F.info, key = i ? JSON.stringify(i) + state.lang : null; if (key === els.infoKey) return; els.infoKey = key;
  els.detail.replaceChildren(); if (!i) return;
  els.detail.append(h('div', { class: 'detail' }, h('button', { class: 'x', type: 'button', 'aria-label': t('btn.close'), onclick: () => set({ info: null }) }, '×'),
    h('h4', {}, t(i.title)), i.xs ? crossSection() : null, h('p', {}, tf(i.body, i.vars)), i.note && F.role === 'trainer' ? h('p', { class: 'note' }, t(i.note)) : null));
}
// stylised cross-section of one cell (s05 cell zoom)
function crossSection() {
  const rows = [['xs.arc', '#2f5fd0', 6], ['xs.nType', '#5b8fd6', 14], ['xs.junction', '#ffb81c', 4], ['xs.pType', '#335c80', 34], ['xs.backContact', '#9aa3ab', 8]];
  let y = 6; const svg = ['<svg viewBox="0 0 300 92" class="xs" role="img" aria-label="' + t('xs.title') + '">'];
  rows.forEach(([k, c, hh]) => { svg.push(`<rect x="6" y="${y}" width="120" height="${hh}" rx="2" fill="${c}"/><text x="136" y="${y + hh / 2 + 4}" font-size="11" fill="currentColor">${t(k)}</text>`); y += hh + 2; });
  svg.push('<path d="M40 0 L52 14 M70 0 L82 14" stroke="#ffcf4d" stroke-width="2"/></svg>');
  const d = h('div', { class: 'xs-wrap' }); d.innerHTML = svg.join(''); return d;
}
function legend() {
  const k = F.overlays.thermal ? 'thermal' : F.overlays.xray ? 'xray' : ''; if (k === els.legKey) return; els.legKey = k;
  const L = els.legend; L.hidden = !k;
  if (k === 'thermal') { const [lo, hi] = lab.lab.out ? lab.thermalRange(lab.lab.out) : [15, 85]; L.replaceChildren(h('div', { class: 'legend-bar' }), h('div', { class: 'legend-lbl' }, h('span', {}, lo + ' °C'), h('span', {}, hi + ' °C')), h('small', {}, t('c.thermalLegend'))); }
  else if (k === 'xray') L.replaceChildren(h('div', { class: 'sw3' }, h('i', { class: 'byp' }), t('misc.bypass')), h('small', {}, t('c.xrayLegend')));
}

// ---- end screens: score -> what you learned; trainer report ------------------------------------------------------------------------
function renderEnd() {
  const which = F.endScreen, ov = els.end; ov.hidden = !which; document.body.classList.toggle('qs-open', !!which || !!F.reportOpen);
  if (!which) { els.endKey = null; return; }
  const key = which + state.lang; if (key === els.endKey) return; els.endKey = key; stopAudio();
  if (which === 'score') {
    const ids = Object.keys(CFUS), recs = ids.map(id => F.progress.cfu[id]).filter(Boolean);
    const first = recs.filter(r => r.correct && r.firstTry).length, retried = recs.filter(r => !(r.correct && r.firstTry)).length;
    const rep = computeReport(), stars = rep.total >= 85 ? 3 : rep.total >= 60 ? 2 : rep.total >= 30 ? 1 : 0, ratio = ids.length ? first / ids.length : 0;
    const starEls = [0, 1, 2].map(() => h('span', {}, '\u2605'));
    const ring = h('div', { class: 'qs-ring', style: { background: `conic-gradient(var(--ok) ${ratio * 360}deg, var(--track) 0)` } }, h('div', {}, h('b', {}, Math.round(ratio * 100) + '%'), h('small', {}, t('score.firstTry'))));
    ov.replaceChildren(h('div', { class: 'qs-card', role: 'dialog', 'aria-label': t('score.title') }, h('h3', {}, t('score.title')), h('div', { class: 'qs-stars three', 'aria-label': stars + ' / 3' }, starEls),
      h('div', { class: 'qs-row' }, ring, h('div', { class: 'qs-stats' },
        h('div', {}, h('span', { style: { borderColor: 'var(--ok)', color: 'var(--ok)' } }, '\u2713'), h('div', {}, h('b', {}, String(first).padStart(2, '0')), h('small', {}, t('score.correct')))),
        h('div', {}, h('span', { style: { borderColor: 'var(--cta)', color: 'var(--cta)' } }, '!'), h('div', {}, h('b', {}, String(retried).padStart(2, '0')), h('small', {}, t('score.retried')))))),
      h('button', { class: 'qs-btn', type: 'button', onclick: () => { sfx('tap'); set({ endScreen: 'summary' }); } }, t('score.continue'))));
    starEls.slice(0, stars).forEach((el, i) => later(() => { el.classList.add('on'); burst(el); sfx('tap'); }, 450 + i * 380));
    sfx('finish'); xScreen('score', 'CELEBRATION', 'assessment');
  } else {
    const ICON = { safety: '⚠', install: '⚒', parts: '▤', wiring: '⇄', sun: '☀', shade: '◐', faults: '⌕' };
    const rows = ['safety', 'install', 'parts', 'wiring', 'sun', 'shade', 'faults'].map(k => h('li', {}, h('i', { class: 'sum-ic' }, ICON[k]), h('div', {}, h('b', {}, t('sum.' + k)), h('span', {}, t('sum.' + k + 'B')))));
    ov.replaceChildren(h('div', { class: 'qs-card qs-sum', role: 'dialog', 'aria-label': t('sum.title') }, h('h3', {}, t('sum.title')), h('p', { class: 'qs-lead' }, t('sum.lead')), h('ul', { class: 'qs-recap' }, rows),
      h('div', { class: 'qs-actions' },
        h('button', { class: 'qs-btn-ghost', type: 'button', onclick: () => { sfx('tap'); set({ endScreen: null }); go(list().length - 1); } }, t('sum.retake')),
        h('button', { class: 'qs-btn', type: 'button', onclick: () => { sfx('tap'); playAgain(); } }, t('sum.again')),
        h('button', { class: 'qs-btn-ghost', type: 'button', onclick: () => { sfx('tap'); set({ endScreen: null, reportOpen: true }); } }, t('sum.report')))));
    xScreen('summary', 'SUMMARY', 'summary');
    if (!els.completed) { els.completed = true; XAPI.completed(); }
    say('sum.lead', t('sum.title') + '. ' + t('sum.lead'));
  }
}
function renderReport() {
  const ov = els.rep; ov.hidden = !F.reportOpen; if (!F.reportOpen) { els.repKey = null; return; }
  const key = state.lang + JSON.stringify(F.progress) + JSON.stringify([F.mission, F.missionResult, F.assessmentResult]); if (key === els.repKey) return; els.repKey = key;
  const rep = computeReport(), pct = v => Math.round(v * 100) + '%';
  const rows = rep.rows.map(r => h('tr', {}, h('td', {}, t('rep.' + r.key)), h('td', {}, r.weight + '%'), h('td', {}, pct(r.score)), h('td', {}, t('rep.level.' + level(r.score)))));
  const outs = rep.missions.filter(m => m.after).map(m => h('li', {}, tf('rep.output', { b: n0(m.before.dc), a: n0(m.after.dc), e: n0(m.after.expected) })));
  const dx = rep.missions.flatMap(m => m.faults.filter(f => f.diagnosed).map(f => h('li', {}, t('dx.' + DX[f.id]))));
  const practice = rep.practice.length ? rep.practice.map(k => t('rep.' + k)).join(', ') : t('rep.none');
  ov.replaceChildren(h('div', { class: 'qs-card wide report', role: 'dialog', 'aria-label': t('rep.title') },
    h('button', { class: 'x', type: 'button', 'aria-label': t('btn.close'), onclick: () => set({ reportOpen: false, endScreen: F.idx === list().length - 1 && !F.mission ? 'summary' : null }) }, '×'),
    h('h3', {}, t('rep.title')), rep.safetyFlag ? h('p', { class: 'fb critical' }, t('rep.safetyFlag')) : null,
    h('table', { class: 'tbl rubric' }, h('thead', {}, h('tr', {}, h('th', {}, t('rep.competency')), h('th', {}, t('rep.weight')), h('th', {}, t('rep.score')), h('th', {}, ''))), h('tbody', {}, rows),
      h('tfoot', {}, h('tr', {}, h('th', {}, t('rep.total')), h('th', {}, '100%'), h('th', {}, Math.round(rep.total) + '%'), h('th', {}, t('rep.level.' + level(rep.total / 100)))))),
    h('p', { class: 'muted small' }, tf('rep.stats', { f: rep.firstTry, n: rep.cfuCount, h: rep.hints, e: rep.evidence })),
    outs.length ? h('ul', { class: 'plain' }, outs) : null,
    h('h4', {}, t('rep.diagnosed')), h('ul', { class: 'plain' }, dx.length ? dx : h('li', { class: 'muted' }, t('misc.none'))),
    h('h4', {}, t('rep.practice')), h('p', { class: 'small' }, practice),
    h('h4', {}, t('rep.followup')), h('p', { class: 'small' }, rep.practice.length ? tf('rep.followupText', { list: practice }) : t('rep.none')),
    h('div', { class: 'qs-actions' }, h('button', { class: 'qs-btn-ghost', type: 'button', onclick: () => print() }, t('btn.print')))));
}
function burst(star) {
  const b = h('i', { class: 'burst', 'aria-hidden': 'true' });
  for (let n = 0; n < 9; n++) { const a = n / 9 * Math.PI * 2 + Math.random() * .4, d = 34 + Math.random() * 22, sp = h('b', {}, '\u2605'); sp.style.setProperty('--x', (Math.cos(a) * d).toFixed(0) + 'px'); sp.style.setProperty('--y', (Math.sin(a) * d).toFixed(0) + 'px'); b.append(sp); }
  star.append(b); setTimeout(() => b.remove(), 1100);
}

// ---- stall demo: restart for the next visitor after 75 s idle (15 s warning) -----------------------------------------------------------
function demoIdle() {
  if (demoIdle.on) return; demoIdle.on = true;
  const q = new URLSearchParams(location.search), IDLE_S = (q.has('dev') && +q.get('idle')) || 75, WARN_S = 15; let idleAt = performance.now(), warned = -1;
  const touch = () => { idleAt = performance.now(); if (warned >= 0) { warned = -1; hideToast(); } };
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'].forEach(ev => addEventListener(ev, touch, { passive: true, capture: true }));
  addEventListener('contextmenu', e => e.preventDefault());
  setInterval(() => {
    const fresh = F.idx === 0 && !(F.build && F.build.done.length) && !F.endScreen;
    if (fresh || document.hidden) { idleAt = performance.now(); return; }
    const idle = (performance.now() - idleAt) / 1000; if (idle < IDLE_S) return;
    const left = Math.ceil(IDLE_S + WARN_S - idle);
    if (left <= 0) { warned = -1; hideToast(); idleAt = performance.now(); restartDemo(); return; }
    if (left !== warned) { warned = left; toast('demo.idle', 'hint', { n: left }, 1500); }
  }, 500);
}
// demo: after the fault is fixed, move on to the "power restored" step by itself
onChange(() => {
  const s = cur(); if (!s || F.mode !== 'demo') return;
  if (s.id === 'd6' && F.mission && F.mission.stage === 'done' && !F._demoAdv) { F._demoAdv = true; setTimeout(() => go(DEMO.findIndex(x => x.id === 'd7'), { keepSim: true }), 1600); }
  if (s.id !== 'd6') F._demoAdv = false;
});

// public API for an LMS / Swiftee adapter (reference integration contract)
export const api = () => swiftee.api;
