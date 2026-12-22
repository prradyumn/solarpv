// Boot (playbook §13–14): WebGL check → app + 3D world → GLB models behind the progress bar → start screen
// ("Let's start" only at 100 %) → guided tour on first launch → storyboard. A stall-based watchdog in index.html
// shows a localized error with Retry if anything here throws or stops making progress.
import '@fontsource/noto-sans-gujarati/400.css';
import '@fontsource/noto-sans-gujarati/600.css';
import './styles.css';
import { App } from './app.js';
import { World } from './scene/world.js';
import { Story } from './story.js';
import { Hud } from './ui/hud.js';
import { Swiftee, createApi } from './swiftee.js';
import { setLang, t } from './i18n.js';
import { loadModelLibrary } from './scene/assets.js';
import { dressWorld } from './scene/dress.js';
import { loadProgress, hideLoader, showStartScreen, Tour } from './ui/shell.js';
import { XAPI } from './platform/xapi.js';
import { Narrator } from './narration.js';

const DEV = new URLSearchParams(location.search).get('dev') === '1';
const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const webglOK = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } };

if (!webglOK()) window.bootFail?.(window.bootText?.[window.bootLang?.() || 'en']?.webgl);
else boot().catch((e) => { console.error(e); window.bootFail?.(null, e?.message); });

async function boot() {
const app = new App();
setLang(app.state.lang);
document.documentElement.dataset.mode = app.state.mode || 'learn'; // CSS: the stall demo scales its HUD on a large display
loadProgress(8, t('shell.loading'));
await frame();

const ctx = { app, narrator: new Narrator() };
const world = new World(document.getElementById('stage'));
ctx.world = world;
loadProgress(22);
await frame();
const story = new Story(ctx);
const hud = new Hud(ctx, document.getElementById('hud'));
new Swiftee(ctx);
ctx.api = createApi(ctx);
window.SolarLab = ctx.api; // Swiftee / host integration contract
if (new URLSearchParams(location.search).has('debug') || DEV) window.__lab = ctx; // QA automation only
loadProgress(30);

// ---- animation helpers used by scenes
let sunAnim = null, explodeAnim = null;
ctx.animateSun = (from, to, seconds) => {
  if (app.state.reducedMotion) { app.updateSim((s) => { s.env.hour = to; }); return; }
  sunAnim = { from, to, t: 0, seconds };
};
ctx.animateExplode = (from, to, seconds) => {
  if (app.state.reducedMotion) { app.set({ explode: to }); return; }
  explodeAnim = { from, to, t: 0, seconds };
};

// ---- picking → storyboard
world.onPick((id) => story.handlePick(id));

// ---- state → visuals / HUD / auto-detected task completion
app.subscribe(() => {
  world.reducedMotion = app.state.reducedMotion;
  world.setWiringEnabled('bench', app.state.wiringMode === 'bench');
  world.setWiringEnabled('roof', app.state.wiringMode === 'roof');
  world.setWiringSelected(app.state.wiringMode || 'bench', app.state.wiringSelected);
  world.sync(app);
  hud.update();
  autoTasks();
});

function autoTasks() {
  const st = app.state;
  const tk = st.progress.tasks;
  const sc = story.scene;
  const patch = {};
  if (sc.id === 's08' && app.bench.topology.valid) {
    const rec = { v: app.bench.dcV, i: app.bench.dcI, p: app.bench.dcW };
    if (app.bench.topology.series === 2 && !tk.benchSeries) patch.benchSeries = rec;
    if (app.bench.topology.parallel === 2 && !tk.benchParallel) patch.benchParallel = rec;
  }
  if (sc.id === 's10' || sc.id === 'd4' || sc.id === 'd5') {
    const shaded = app.roof.shade.some((m) => m.some((v) => v > 0));
    if (shaded && !tk.sawShade) patch.sawShade = true;
    if (shaded && st.overlays.xray && !tk.xrayShade) patch.xrayShade = true;
    if (st.sim.rack.site === 'B' && st.sim.env.hour >= 14 && !tk.triedSiteB) {
      patch.triedSiteB = true;
      if (sc.id === 's10') setTimeout(() => hud.toast('s10.lesson', 'ok', null, 6500), 900); // the take-away, once
    }
  }
  if (sc.id === 's09') {
    const tp = app.roof.topology;
    const want = tp.valid ? (tp.strings.length ? tp.strings.flat().map((m) => `module:${m}`) : []) : [];
    const key = want.join(',');
    if (key !== world._s09Key) { world._s09Key = key; world.highlight(want); }
  }
  // Demo: advance automatically once the fault case is solved.
  if (sc.id === 'd6' && st.mission?.stage === 'done' && !st._demoAdvanced) {
    app.state._demoAdvanced = true;
    setTimeout(() => story.go(story.list.findIndex((x) => x.id === 'd7'), { keepSim: true }), 1600);
  }
  if (sc.id !== 'd6' && st._demoAdvanced) app.state._demoAdvanced = false;
  if (Object.keys(patch).length) app.progress((p) => Object.assign(p.tasks, patch));
}

// ---- frame tick for clock-driven state
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (sunAnim) {
    sunAnim.t += dt / sunAnim.seconds;
    const k = Math.min(1, sunAnim.t);
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    app.updateSim((s) => { s.env.hour = +(sunAnim.from + (sunAnim.to - sunAnim.from) * e).toFixed(3); });
    if (k >= 1) sunAnim = null;
  }
  if (explodeAnim) {
    explodeAnim.t += dt / explodeAnim.seconds;
    const k = Math.min(1, explodeAnim.t);
    app.set({ explode: explodeAnim.from + (explodeAnim.to - explodeAnim.from) * k });
    if (k >= 1) explodeAnim = null;
  }
  app.tick(dt);
  hud.tick(app);
  requestAnimationFrame(loop);
}

// ---- keyboard: Escape closes overlays; demo guards against accidental navigation
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !ctx.tour?.active) app.set({ info: null, swifteeOpen: false, trainerOpen: false, reportOpen: false });
});
if (app.state.mode === 'demo') {
  window.addEventListener('beforeunload', (e) => { if (!window.__allowLeave) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('click', (e) => { if (e.target.closest('a[href]')) window.__allowLeave = true; }, true);
  window.addEventListener('contextmenu', (e) => e.preventDefault());

  // Stall reset: a visitor who walks away mid-demo must not leave a half-finished screen for the next one.
  // After IDLE_S without a touch the demo warns for WARN_S, then restarts from step 1. Any touch cancels.
  const IDLE_S = 75, WARN_S = 15;
  let idleAt = performance.now(), warned = -1;
  const touch = () => { idleAt = performance.now(); if (warned >= 0) { warned = -1; hud.hideToast(); } };
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, touch, { passive: true, capture: true });
  setInterval(() => {
    const st = app.state;
    const fresh = st.sceneIdx === 0 && !st.build?.done?.length && !st.endScreen; // nothing to reset yet
    if (!ctx.started || fresh || document.hidden) { idleAt = performance.now(); return; }
    const idle = (performance.now() - idleAt) / 1000;
    if (idle < IDLE_S) return;
    const left = Math.ceil(IDLE_S + WARN_S - idle);
    if (left <= 0) { warned = -1; hud.hideToast(); idleAt = performance.now(); story.restartDemo(); return; }
    if (left !== warned) { warned = left; hud.toast('demo.idle', 'hint', { n: left }, 1500); }
  }, 500);
}

// ---- preview behind the start screen (scene 1 is entered only after "Let's start")
hud.renderAll();
world.focus('intro', 0);
requestAnimationFrame(loop);

// ---- GLB models behind the bar; procedural geometry stays if any model fails
const lib = await loadModelLibrary((d, n) => loadProgress(30 + (65 * d) / n, t('shell.loadingModels')));
try { dressWorld(world, lib); world.sync(app); } catch (e) { console.warn('[models] dressing failed', e); }
loadProgress(100);
await frame();
hideLoader();

// ---- start screen → tour (first launch) → scene 1
const tour = new Tour({ speak: (text) => ctx.swiftee.speakIfVoice(text) });
ctx.tour = tour;
showStartScreen({
  lang: app.state.lang,
  onLang: (l) => hud.switchLang(l),
  onStart: () => {
    XAPI.launched();
    ctx.started = true;
    const begin = () => story.go(0);
    if (app.state.mode === 'demo' || Tour.seen()) begin();
    else tour.start(begin);
  },
});

// ---- ?dev=1: skip the current step (tour, gated scene, last scene → score)
if (DEV) {
  const skip = document.getElementById('devSkip');
  skip.hidden = false;
  skip.onclick = () => {
    if (tour.active) { tour.end(); return; }
    if (app.state.endScreen === 'score') { app.set({ endScreen: 'summary' }); return; }
    if (story.scene.last) { app.set({ cfuOpen: null, endScreen: 'score' }); return; }
    story.go(app.state.sceneIdx + 1);
  };
}
}
