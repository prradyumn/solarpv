// Storyboard: 15 classroom scenes (s00–s14) + 8-step stall demo (d0–d7). Each scene sets up shared state, the camera,
// the contextual controls, tasks (acceptance conditions) and CFUs.
import { defaultSimState } from './sim/system.js';
import { buildArrayConnections } from './sim/engine.js';
import { ROOF_MODULE_IDS } from './scene/layout.js';
import { CFUS, recordAttempt, cfuDone, revealCfu } from './cfu.js';
import { sfx } from './platform/sfx.js';
import { XAPI, screen as xScreen, question as xQuestion, tapObj } from './platform/xapi.js';
import { startMission, finishMission } from './mission.js';
import { t } from './i18n.js';
import { cellLocal } from './scene/layout.js';
import { startBuild, endBuild, buildPick, buildInstr, buildDone } from './build.js';

// in the order the energy flows, then the safety parts
const COMPONENTS = ['module', 'mounting', 'combiner', 'dccable', 'protection', 'inverter', 'acdist', 'meter', 'earthing'];
const HAZARDS = ['edge', 'cabinet', 'cable', 'panel', 'obstruction'];
const SECTIONS = ['array', 'dc', 'inverter', 'ac', 'building', 'grid'];
const LEVELS = ['cell', 'module', 'string', 'array'];

const sceneFlags = () => ({
  hazardMode: false, cellHighlight: null, showOrientationAids: false, showSunPath: false, ghost: null, liftModule: false,
  showRouteLabels: false, showTankLabel: false, cabinetClosed: true, wiringMode: null, wiringSelected: null, wiringMessage: null,
  showRoofCables: false, explode: 0, cellZoom: false, info: null, selected: null, cfuOpen: null,
});

function healthySim(patch) {
  const s = defaultSimState();
  if (patch) patch(s);
  return s;
}

function componentOf(id) {
  if (id.startsWith('module:') || id.startsWith('cell:M') || id.startsWith('layer:frame:M')) return 'module';
  if (id.startsWith('component:')) return id.split(':')[1];
  if (id === 'route:ac') return 'acdist';
  return null;
}

function info(ctx, titleKey, bodyKey) {
  ctx.app.set({ info: { title: titleKey, body: bodyKey } });
}

// ------------------------------------------------------------------------------------------------
export const SCENES = [
  {
    // Guided installation first (DGT Solar Technician practicals 123–148): see build.js
    id: 's00', phase: 'install', duration: '3–4 min', view: 'site', camera: 'b_roof', hideTasks: true,
    controls: ['build'],
    instr: (app) => buildInstr(app),
    enter(ctx) { startBuild(ctx, 'full'); },
    leave(ctx) { endBuild(ctx); },
    onPick: (ctx, id) => buildPick(ctx, id),
    tasks: (app) => [{ label: 'b.task', done: buildDone(app) }],
    cfus: ['00'],
  },
  {
    id: 's01', phase: 'explore', duration: '20 sec', view: 'site', camera: 'intro',
    controls: ['readoutsLite'],
    enter(ctx) {
      ctx.app.set({ sim: healthySim((s) => { s.env.hour = 7.2; }), overlays: { flow: true, xray: false, thermal: false } });
      ctx.world.focus('intro', 0);
      // Sunrise → operating installation; skippable.
      ctx.animateSun(7.2, 12, 3.2);
      setTimeout(() => ctx.world.focus('site', 3.2), 200);
      ctx.swiftee.say('s01.swiftee');
    },
    tasks: (app) => [{ label: 's01.btn', done: !!app.state.progress.tasks.explore }],
    action: { label: 's01.btn', run(ctx) { ctx.app.progress((p) => { p.tasks.explore = true; }); ctx.story.next(); } },
    cfus: [],
  },
  {
    id: 's02', phase: 'explore', duration: '1–2 min', view: 'site', camera: 'safety',
    controls: ['hazardList'],
    enter(ctx) {
      ctx.app.set({ sim: healthySim(), hazardMode: true, cabinetClosed: false });
    },
    onPick(ctx, id) {
      let hz = null;
      if (id.startsWith('hazard:')) hz = id.split(':')[1];
      else if (id === 'module:M4' || id.startsWith('cell:M4')) hz = 'panel';
      else if (id === 'object:ppe') { info(ctx, 'hazard.ppe', 'hazard.trainerNote'); return true; }
      if (!hz) return false;
      ctx.story.selectHazard(hz);
      return true;
    },
    tasks: (app) => [{ label: 'c.hazards', done: (app.state.progress.hazards || []).length >= 5, n: (app.state.progress.hazards || []).length, total: 5 }],
    cfus: ['01'],
  },
  {
    id: 's03', labels: true, phase: 'explore', duration: '2 min', view: 'site', camera: 'site',
    controls: ['componentList'],
    enter(ctx) { ctx.app.set({ sim: healthySim() }); },
    onPick(ctx, id) {
      const c = componentOf(id);
      if (!c || !COMPONENTS.includes(c)) return false;
      ctx.story.selectComponent(c);
      return true;
    },
    tasks: (app) => [{ label: 'c.components', done: COMPONENTS.every((c) => app.state.progress.components.includes(c)), n: COMPONENTS.filter((c) => app.state.progress.components.includes(c)).length, total: COMPONENTS.length }],
    cfus: ['02'],
  },
  {
    id: 's04', labels: true, phase: 'explore', duration: '1 min', view: 'site', camera: 'arrayClose',
    controls: ['hierarchy'],
    enter(ctx) { ctx.app.set({ sim: healthySim() }); ctx.story.showLevel('cell'); },
    tasks: (app) => [{ label: 'c.hierarchy', done: LEVELS.every((l) => app.state.progress.levels.includes(l)), n: app.state.progress.levels.length, total: 4 }],
    cfus: ['03'],
  },
  {
    id: 's05', phase: 'explore', duration: '2 min', view: 'inspect', camera: 'inspect',
    controls: ['explode', 'layers'],
    enter(ctx) { ctx.app.set({ sim: healthySim() }); },
    onPick(ctx, id) {
      if (!id.startsWith('layer:')) return false;
      const name = id.split(':')[1];
      ctx.story.selectLayer(name);
      return true;
    },
    tasks: (app) => {
      const tk = app.state.progress.tasks;
      return [
        { label: 'c.explode', done: !!tk.exploded },
        { label: 'c.layers', done: app.state.progress.layers.length >= 3, n: Math.min(3, app.state.progress.layers.length), total: 3 },
        { label: 'c.cellZoom', done: !!tk.cellZoom },
      ];
    },
    cfus: ['04'],
  },
  {
    id: 's06', phase: 'experiment', duration: '2 min', view: 'site', camera: 'array',
    controls: ['predict', 'sunHeat', 'ivCurve'],
    enter(ctx) { ctx.app.set({ sim: healthySim() }); },
    tasks: (app) => {
      const tk = app.state.progress.tasks;
      return [
        { label: 'c.predict', done: !!tk.predicted06 },
        { label: 'c.irradiance', done: !!tk.irrChanged },
        { label: 'c.temperature', done: !!tk.tempChanged },
      ];
    },
    cfus: ['05'],
  },
  {
    id: 's07', phase: 'experiment', duration: '2 min', view: 'site', camera: 'array',
    controls: ['readoutsLite', 'tilt', 'azimuth', 'hour', 'orientGoals'],
    // starts from a poor position (flat, facing south-west) so both goals have to be found
    enter(ctx) { ctx.app.set({ sim: healthySim((s) => { s.env.hour = 9.5; s.rack.tilt = 5; s.rack.azimuth = 240; }), showOrientationAids: true }); },
    leave(ctx) { ctx.app.updateSim((s) => { s.rack.tilt = healthySim().rack.tilt; s.rack.azimuth = 180; }); },
    tasks: (app) => {
      const tk = app.state.progress.tasks;
      return [
        { label: 'c.goalNowTask', done: !!tk.orientChallenge },
        { label: 'c.goalDayTask', done: !!tk.dayBest },
      ];
    },
    cfus: ['06'],
  },
  {
    id: 's08', phase: 'configure', duration: '3 min', view: 'bench', camera: 'bench',
    controls: ['wiring', 'benchReadings'],
    enter(ctx) { ctx.app.updateSim((s) => { s.benchWiring = []; }); ctx.app.set({ wiringMode: 'bench' }); },
    tasks: (app) => {
      const tk = app.state.progress.tasks;
      return [{ label: 's08.didSeries', done: !!tk.benchSeries }, { label: 's08.didParallel', done: !!tk.benchParallel }];
    },
    cfus: ['07', '08'],
  },
  {
    id: 's09', labels: true, phase: 'configure', duration: '2 min', view: 'site', camera: 'arrayBack',
    controls: ['wiring', 'readouts'],
    enter(ctx) {
      ctx.app.set({ sim: healthySim((s) => { s.roofWiring = []; }), wiringMode: 'roof', showRoofCables: true });
    },
    leave(ctx) {
      const tp = ctx.app.roof.topology;
      if (!(tp.valid && tp.series === 2 && tp.parallel === 2)) ctx.app.updateSim((s) => { s.roofWiring = buildArrayConnections(ROOF_MODULE_IDS, 2); });
    },
    tasks: (app) => [{ label: 'topo.ok', vars: { s: 2, p: 2 }, done: app.roof.topology.valid && app.roof.topology.series === 2 && app.roof.topology.parallel === 2 && app.roof.inverterState === 'running' }],
    cfus: ['09p'],
  },
  {
    id: 's10', labels: true, phase: 'experiment', duration: '3 min', view: 'site', camera: 'shade',
    controls: ['readoutsLite', 'hour', 'shadeCases', 'xrayToggle', 'site', 'shadeStats'],
    enter(ctx) { ctx.app.set({ sim: healthySim(), showTankLabel: true, showSunPath: true }); },
    tasks: (app) => {
      const tk = app.state.progress.tasks;
      return [
        { label: 'c.hour', done: !!tk.sawShade },
        { label: 'ov.xray', done: !!tk.xrayShade },
        { label: 'c.site', done: !!tk.triedSiteB },
      ];
    },
    cfus: ['09'],
  },
  {
    id: 's11', labels: true, phase: 'experiment', duration: '2 min', view: 'site', camera: 'arrayClose',
    controls: ['readoutsLite', 'temperature', 'graphTemp', 'thermalToggle'],
    enter(ctx) {
      ctx.app.set({ sim: healthySim((s) => { s.modules.M2.defects = { 26: 0.7 }; s.modules.M2.hotspotCell = 26; }) });
    },
    leave(ctx) { ctx.app.updateSim((s) => { s.modules.M2.defects = null; s.modules.M2.hotspotCell = null; }); ctx.app.setOverlay('thermal', false); },
    onPick(ctx, id) {
      if (!ctx.app.state.overlays.thermal || !id.startsWith('cell:')) return false;
      const [, mod, idx] = id.split(':');
      const near = mod === 'M2' && dist(+idx, 26) <= 1.6;
      if (near) {
        ctx.app.progress((p) => { p.tasks.hotspotFound = true; });
        ctx.app.set({ cellHighlight: { cell: { module: 'M2', index: 26 } } });
        ctx.ui.toast('s11.found', 'ok');
      } else ctx.ui.toast('s11.notHot', 'hint');
      return true;
    },
    tasks: (app) => {
      const tk = app.state.progress.tasks;
      return [{ label: 'c.temperature', done: !!tk.tempChanged11 }, { label: 'ov.thermal', done: !!tk.hotspotFound }];
    },
    cfus: ['10'],
  },
  {
    id: 's12', phase: 'experiment', duration: '1–2 min', view: 'site', camera: 'route',
    controls: ['sections', 'waveform'],
    enter(ctx) { ctx.app.set({ sim: healthySim(), showRouteLabels: true, overlays: { flow: true, xray: false, thermal: false } }); },
    onPick(ctx, id) {
      const map = { 'route:array': 'array', 'module:M1': 'array', 'component:dccable': 'dc', 'component:protection': 'dc', 'route:dc': 'dc', 'component:inverter': 'inverter', 'route:inverter': 'inverter', 'route:ac': 'ac', 'component:acdist': 'ac', 'component:meter': 'grid', 'route:grid': 'grid', 'route:building': 'building' };
      let sec = map[id];
      if (!sec && (id.startsWith('module:') || id.startsWith('cell:'))) sec = 'array';
      if (!sec) return false;
      ctx.story.selectSection(sec);
      return true;
    },
    tasks: (app) => [{ label: 'c.sections', done: SECTIONS.every((s) => app.state.progress.sections.includes(s)), n: app.state.progress.sections.length, total: SECTIONS.length }],
    cfus: ['11'],
  },
  {
    id: 's13', labels: true, phase: 'diagnose', duration: '3–5 min', view: 'site', camera: 'mission',
    controls: ['readoutsLite', 'mission'],
    enter(ctx) {
      const pre = ctx.app.state.trainerFault;
      startMission(ctx.app, { kind: 'mission', faults: pre ? [pre] : null, seed: ctx.app.state.missionSeed ?? (Date.now() % 100000) });
    },
    leave(ctx) { finishMission(ctx.app); },
    tasks: (app) => [{ label: 'm.allSolved', done: app.state.mission?.stage === 'done' }],
    cfus: ['12'],
  },
  {
    id: 's14', labels: true, phase: 'assess', duration: '3–5 min', view: 'site', camera: 'mission',
    controls: ['readoutsLite', 'mission', 'reportBtn'],
    enter(ctx) {
      const prev = ctx.app.state.missionResult?.faults.map((f) => f.id) || [];
      startMission(ctx.app, { kind: 'assessment', count: 2, exclude: prev, seed: (ctx.app.state.missionSeed ?? Date.now() % 100000) + 7 });
    },
    leave(ctx) { finishMission(ctx.app); },
    tasks: (app) => [{ label: 'm.allSolved', done: app.state.mission?.stage === 'done' }],
    cfus: [],
    last: true,
  },
];

function dist(a, b) {
  const p = cellLocal(a), q = cellLocal(b);
  return Math.hypot(p.x - q.x, p.z - q.z) / 0.158;
}

// ------------------------------------------------------------------------------------------------
// Four-minute stall script (brief §Trainer usage & Vibrant Gujarat demo)
export const DEMO = [
  {
    id: 'd0', instr: (app) => buildInstr(app), view: 'site', camera: 'array', controls: ['build'], timing: '0:00–0:30', // opener added to the brief's script (about +30 s) hideTasks: true,
    enter(ctx) { startBuild(ctx, 'demo'); },
    leave(ctx) { endBuild(ctx); },
    onPick: (ctx, id) => buildPick(ctx, id),
    tasks: (app) => [{ label: 'b.task', done: buildDone(app) }],
  },
  {
    id: 'd1', instr: 'demo.1', view: 'site', camera: 'site', controls: ['readoutsLite'], timing: '0:30–0:50',
    enter(ctx) { ctx.app.set({ sim: healthySim(), overlays: { flow: true, xray: false, thermal: false } }); ctx.world.focus('intro', 0); setTimeout(() => ctx.world.focus('site', 2.5), 100); },
    action: { label: 'demo.1.btn', run(ctx) { ctx.swiftee.ask(t('sw.chip.solar'), { forceLang: 'gu' }); ctx.app.progress((p) => { p.tasks.demoAsked = true; }); } },
    tasks: (app) => [{ label: 'demo.1.btn', done: !!app.state.progress.tasks.demoAsked }],
  },
  {
    id: 'd2', instr: 'demo.2', view: 'inspect', camera: 'inspect', controls: ['explode', 'layers'], timing: '0:20–0:50',
    enter(ctx) { ctx.app.set({ swifteeOpen: false }); ctx.animateExplode(0, 1, 2.2); },
    onPick(ctx, id) { if (!id.startsWith('layer:')) return false; ctx.story.selectLayer(id.split(':')[1]); return true; },
    tasks: () => [],
  },
  {
    id: 'd3', instr: 'demo.3', view: 'site', camera: 'array', controls: ['readoutsLite', 'tilt', 'azimuth'], timing: '0:50–1:30',
    enter(ctx) { ctx.app.set({ sim: healthySim((s) => { s.env.hour = 10; s.rack.tilt = 10; s.rack.azimuth = 230; }), showOrientationAids: true }); },
    tasks: () => [],
  },
  {
    id: 'd4', instr: 'demo.4', view: 'site', camera: 'shade', controls: ['readoutsLite', 'hour', 'shadeStats'], timing: '1:30–2:10',
    enter(ctx) { ctx.app.set({ sim: healthySim((s) => { s.env.hour = 12; }), showTankLabel: true, showSunPath: true }); },
    tasks: () => [],
  },
  {
    id: 'd5', labels: true, instr: 'demo.5', view: 'site', camera: 'arrayClose', controls: ['readoutsLite', 'hour', 'shadeStats', 'xrayToggle'], timing: '2:10–2:40',
    enter(ctx) {
      // Seeded case: at 14:30 the tank shadow covers one cell group, so a bypass diode visibly conducts.
      ctx.app.updateSim((s) => { s.env.hour = 14.5; s.rack.site = 'A'; });
      ctx.app.setOverlay('xray', true);
    },
    tasks: () => [],
  },
  {
    id: 'd6', labels: true, instr: 'demo.6', view: 'site', camera: 'mission', controls: ['readoutsLite', 'mission'], timing: '2:40–3:30',
    enter(ctx) {
      ctx.app.set({ overlays: { flow: true, xray: false, thermal: false } });
      startMission(ctx.app, { kind: 'demo', faults: ['openString'] });
      ctx.swiftee.say('demo.6');
    },
    tasks: (app) => [{ label: 'm.allSolved', done: app.state.mission?.stage === 'done' }],
  },
  {
    id: 'd7', instr: 'demo.7', view: 'site', camera: 'room', controls: ['readoutsLite', 'mission'], timing: '3:30–4:00',
    enter(ctx) { ctx.swiftee.say('demo.done'); },
    tasks: () => [],
    last: true,
  },
];

// ------------------------------------------------------------------------------------------------
export class Story {
  constructor(ctx) {
    this.ctx = ctx;
    ctx.story = this;
  }

  get list() { return this.ctx.app.state.mode === 'demo' ? DEMO : SCENES; }
  get scene() { return this.list[this.ctx.app.state.sceneIdx]; }

  go(idx, { keepSim = false } = {}) {
    const { app, world, ui } = this.ctx;
    const list = this.list;
    idx = Math.max(0, Math.min(list.length - 1, idx));
    const prev = this.scene;
    if (prev?.leave && this._entered) prev.leave(this.ctx);
    this._entered = true;
    const sc = list[idx];
    app.set({ ...sceneFlags(), sceneIdx: idx, view: sc.view, camView: sc.camera, overlays: { ...app.state.overlays, xray: false, thermal: false } });
    world.focus(sc.camera);
    world.labelsOn = !!sc.labels; // 3D name tags only where the task needs them (minimal text)
    if (!keepSim) sc.enter?.(this.ctx);
    app.log('scene', { id: sc.id });
    xScreen(sc.id, 'SCENE', sc.phase || 'demo', idx);
    ui.renderScene();
  }

  replay() {
    if (['s00', 'd0'].includes(this.scene?.id)) this.ctx.app.set({ build: null }); // start the installation again
    this.go(this.ctx.app.state.sceneIdx);
  }

  /** Continue: open pending CFUs first, then advance. The last scene leads to the score and summary screens. */
  next() {
    const { app } = this.ctx;
    const sc = this.scene;
    const done = (id) => cfuDone(app.state.progress.cfu[id]);
    const pending = (sc.cfus || []).filter((id) => !done(id));
    if (pending.length && !app.state.cfuOpen) { this.openCfu(pending[0]); return; }
    if (app.state.cfuOpen) {
      if (!done(app.state.cfuOpen.id)) return;
      const rest = (sc.cfus || []).filter((id) => !done(id));
      if (rest.length) { this.openCfu(rest[0]); return; }
      app.set({ cfuOpen: null });
    }
    if (sc.last) {
      if (app.state.mode === 'demo') { this.restartDemo(); return; }
      app.set({ endScreen: 'score' });
      return;
    }
    this.go(app.state.sceneIdx + 1);
  }

  /** "Play again" from the summary: clear progress and start from scene 1 (no dead ends, playbook §4). */
  playAgain() {
    const { app } = this.ctx;
    app.set({ progress: { hazards: [], components: [], cfu: {}, tasks: {}, sections: [], layers: [], levels: [], events: [], safetyFlag: false }, mission: null, missionResult: null, assessmentResult: null, messages: [], build: null });
    app.resetEnergy();
    this.go(0);
  }

  back() { this.go(this.ctx.app.state.sceneIdx - 1); }

  tasksDone() {
    const sc = this.scene;
    return (sc.tasks?.(this.ctx.app) || []).every((tk) => tk.done);
  }

  canContinue() {
    const { app } = this.ctx;
    if (app.state.cfuOpen) return cfuDone(app.state.progress.cfu[app.state.cfuOpen.id]);
    if (app.state.mode === 'demo') return true;
    if (app.state.role === 'trainer' || app.state.usage === 'demo') return true;
    return this.tasksDone();
  }

  openCfu(id) {
    const def = CFUS[id];
    const st = { id, feedback: null, order: [], attempts: 0, wrong: [] };
    const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
    if (def.type === 'order') { // no chip may start in its correct place (otherwise part of the answer is given away)
      let b = shuffle(def.items);
      for (let k = 0; k < 50 && b.some((x, i) => x === def.items[i]); k++) b = shuffle(def.items);
      st.shuffled = b;
    }
    if (def.type === 'choice') st.shuffled = shuffle(def.options);
    this.ctx.app.set({ cfuOpen: st, info: null });
    xQuestion(`cfu_${id}`, def.type.toUpperCase(), this.scene.phase, this.ctx.app.state.sceneIdx);
    this.ctx.ui.renderScene();
  }

  /**
   * Answer the open CFU. Feedback that teaches (playbook §11): a wrong first try shows a hint for that answer and lets the
   * learner try again (the wrong option is crossed out); a second wrong try reveals the right answer with its explanation.
   * Task CFUs (do it in 3D) are never revealed: the hint repeats until the task is done.
   */
  answerCfu(value) {
    const { app, ui } = this.ctx;
    const open = app.state.cfuOpen;
    const def = CFUS[open.id];
    if (cfuDone(app.state.progress.cfu[open.id])) return;
    if (def.precondition && !def.precondition(app)) {
      app.set({ cfuOpen: { ...open, feedback: { kind: 'hint', key: def.preconditionMsg, retry: false } } });
      return;
    }
    let correct = false;
    if (def.type === 'choice') correct = value === def.correct;
    else if (def.type === 'pick') correct = def.correct(value);
    else if (def.type === 'order') correct = JSON.stringify(value) === JSON.stringify(def.items);
    else if (def.type === 'numeric') correct = Math.abs(Number(value) - def.answer) <= def.tolerance;
    else if (def.type === 'task') correct = def.check(app);
    const res = recordAttempt(app, open.id, correct);
    const opts = def.type === 'choice' ? (open.shuffled || def.options) : def.list || [];
    const pickKey = (v) => { const [kind, name] = String(v).split(':'); return `${kind === 'layer' ? 'layer' : 'comp'}.${name}`; };
    const text = def.type === 'choice' ? t(value) : def.type === 'pick' ? t(pickKey(value)) : String(value ?? '');
    XAPI.answered(tapObj(`cfu_${open.id}`, text, opts.indexOf(value), (def.options || def.list || []).indexOf(value)), correct, res.attempts);
    let fb;
    const wrong = [...(open.wrong || [])];
    if (!correct && (def.type === 'choice' || def.type === 'pick') && !wrong.includes(value)) wrong.push(value);
    if (correct) {
      fb = { kind: 'ok', key: def.explain };
      sfx('correct');
    } else if (res.attempts >= 2 && def.type !== 'task') {
      revealCfu(app, open.id);
      fb = { kind: 'reveal', key: def.explain };
      sfx('wrong');
    } else {
      fb = { kind: 'hint', key: app.state.hintsReduced && res.attempts < 2 ? 'hint.limited' : def.hint };
      XAPI.hint(`cfu_${open.id}`);
      sfx('wrong');
    }
    app.set({ cfuOpen: { ...open, feedback: fb, wrong, order: def.type === 'order' && !correct && fb.kind !== 'reveal' ? [] : open.order, attempts: res.attempts } });
    ui.announce(correct ? `${t('cfu.correct')} ${t(def.explain)}` : t(fb.key));
    if (correct || fb.kind === 'reveal') this.ctx.swiftee.speakIfVoice(`${correct ? t('cfu.correct') : t('cfu.answerIs')} ${t(def.explain)}`);
  }

  // ------------------------------------------------------------ interactions shared by scenes / UI lists
  handlePick(id) {
    const { app } = this.ctx;
    const st = app.state;
    // Pick-type CFU answers come first.
    if (st.cfuOpen && CFUS[st.cfuOpen.id].type === 'pick' && !cfuDone(st.progress.cfu[st.cfuOpen.id])) {
      let v = id;
      const c = componentOf(id);
      if (c) v = `component:${c}`;
      if (id.startsWith('layer:')) v = `layer:${id.split(':')[1]}`;
      this.ctx.world.highlight([v]);
      this.ctx.world.ensureVisible(v);
      this.answerCfu(v);
      return;
    }
    // Wiring
    if (id.startsWith('term:')) {
      const [, ctxName, term] = id.split(':');
      app.pickTerminal(ctxName, term);
      return;
    }
    if (id.startsWith('cable:')) {
      const [, ctxName, idx] = id.split(':');
      if (st.wiringMode === ctxName) app.removeCable(ctxName, +idx);
      return;
    }
    if (this.scene.onPick?.(this.ctx, id)) return;
    // Default: show what the object is.
    const c = componentOf(id);
    if (c && t(`comp.${c}`) !== `comp.${c}`) {
      app.set({ info: { title: `comp.${c}`, body: `comp.${c}.f` }, selected: `component:${c}` });
      const hid = c === 'module' ? `module:${(id.split(':')[1] || 'M2').replace(/^layer$/, 'M2')}` : `component:${c}`;
      this.ctx.world.highlight([hid]);
      this.ctx.world.ensureVisible(hid);
    } else if (id === 'object:tank') {
      app.set({ info: { title: 'obj.tank', body: 'hint.tankShade' } });
    }
  }

  selectHazard(hz) {
    const { app, world } = this.ctx;
    app.progress((p) => { if (!p.hazards.includes(hz)) p.hazards.push(hz); });
    app.set({ info: { title: `hazard.${hz}`, body: `hazard.${hz}.f`, note: 'hazard.trainerNote' }, selected: `hazard:${hz}` });
    world.highlight([`hazard:${hz}`]);
    const target = world.resolve(`hazard:${hz}`);
    if (target) world.focus(target, 1);
    app.log('hazard', { hz });
  }

  selectComponent(c) {
    const { app, world } = this.ctx;
    app.progress((p) => { if (!p.components.includes(c)) p.components.push(c); });
    app.set({ info: { title: `comp.${c}`, body: `comp.${c}.f` }, selected: `component:${c}`, liftModule: c === 'module' });
    world.highlight([`component:${c}`]);
    world.focus(`component:${c}`, 1);
    app.log('component', { c });
  }

  showLevel(level) {
    const { app, world } = this.ctx;
    const hl = {
      cell: { cell: { module: 'M1', index: 32 } },
      module: { modules: ['M1'] },
      string: { modules: ['M1', 'M2'] },
      array: { modules: ['M1', 'M2', 'M3', 'M4'] },
    }[level];
    app.progress((p) => { if (!p.levels.includes(level)) p.levels.push(level); });
    app.set({ cellHighlight: hl, info: { title: `h.${level}`, body: `h.${level}.f` }, selected: level });
    world.highlight(level === 'array' ? ['module:M1', 'module:M2', 'module:M3', 'module:M4'] : level === 'string' ? ['module:M1', 'module:M2'] : level === 'module' ? ['module:M1'] : []);
    const cam = { cell: { pos: [-1.4, 2.2, 2.3], target: [-1.55, 1.0, 0.5] }, module: { pos: [-1.2, 2.8, 3.6], target: [-1.55, 1.0, 0.5] }, string: { pos: [-0.6, 3.4, 5.2], target: [-1.0, 0.9, 0.5] }, array: { pos: [2.5, 4.4, 7.5], target: [0, 0.9, 0.5] } }[level];
    world.constructor.PRESETS[`lvl_${level}`] = cam;
    world.focus(`lvl_${level}`, 1);
  }

  selectLayer(name) {
    const { app, world } = this.ctx;
    app.progress((p) => { if (!p.layers.includes(name)) p.layers.push(name); });
    app.set({ info: { title: `layer.${name}`, body: `layer.${name}.f` }, selected: `layer:${name}` });
    world.highlight([`layer:${name}`]);
  }

  selectSection(sec) {
    const { app, world } = this.ctx;
    app.progress((p) => { if (!p.sections.includes(sec)) p.sections.push(sec); });
    app.set({ info: { title: `route.${sec}`, body: `route.${sec}.f` }, selected: `route:${sec}` });
    world.highlight([`route:${sec}`]);
    world.focus(sec === 'building' ? 'room' : sec === 'array' ? 'array' : 'equipment', 1);
  }

  restartDemo() {
    const { app } = this.ctx;
    app.set({ progress: { hazards: [], components: [], cfu: {}, tasks: {}, sections: [], layers: [], levels: [], events: [], safetyFlag: false }, messages: [], mission: null, swifteeOpen: false, endScreen: null, build: null });
    app.resetEnergy();
    this._entered = false;
    this.go(0);
  }
}

export { COMPONENTS, HAZARDS, SECTIONS, LEVELS };
