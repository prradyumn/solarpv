// The lesson screens S1–S5 (S6 quiz + summary are in router.js). Each screen keeps its progress in ST so Previous / Next and a
// language change redraw it exactly as the student left it. All numbers on screen come from the engine (lab.out).
import { state, later } from './state.js';
import { t, say, stopAudio } from './audio.js';
import { $, E, banner, panel, btn } from './dom.js';
import { sfx } from './sfx.js';
import * as sc from './scene.js';
import * as lab from './lab.js';
import { Labels } from './labels.js';
import { choose } from './choose.js';
import { IVChart } from './chart.js';
import { segmented, slider, dial } from './ui.js';
import { chip, enableCanvasDrag, clearProps } from './props.js';
import { drawScreen } from './inverterScreen.js';
import { setNav, onLeave, fmt, TOUCH } from './router.js';
import { XAPI, screen as xScreen, question as xQuestion, tapObj } from './xapi.js';
import { FAULTS, CRACK } from '../engine/sim/system.js';
import { call } from '../engine/sim/physics.js';
import { optionalJSON } from './env.js';

let ST = {};
export const resetScreens = () => { ST = {}; };
const first = k => { const f = !state.seen.has(k); state.seen.add(k); return f; };
const n1 = v => (Math.round(v * 10) / 10).toFixed(1);
const hm = h => { const H = Math.floor(h), M = Math.round((h - H) * 60); return String(M === 60 ? H + 1 : H).padStart(2, '0') + ':' + String(M === 60 ? 0 : M).padStart(2, '0'); };
const fault = () => (state.fault = state.fault || (new URLSearchParams(location.search).get('fault')) || FAULTS[Math.floor(Math.random() * FAULTS.length)]);
const labelsBox = () => $('#labels');
const keepOutLeft = () => { const r = sc.panelRect(); return r && sc.cardKind(r) === 'left' ? r.right : 0; };
function attachLabels(L) { const f = () => L.update(); sc.onFrame.fns.add(f); onLeave(() => { sc.onFrame.fns.delete(f); L.destroy(); }); later(() => sc.wake(400), 50); return L; }
const listen = fn => { const off = lab.on(fn); onLeave(off); return off; };

// ===================================================================================================================================
// S1 · Mission — fly over the rooftop, the system is under-performing (the hidden fault is already active)
export function mission({ next }) {
  sc.setMode('site'); sc.showSky(false); lab.setThermal(false); lab.setHighlight(null);
  const f = fault();
  lab.set({ month: 11, day: 21, hour: 11.5, tilt: 20, az: 180, fault: f });
  const out = lab.refreshNow();
  if (!state.langSwitch) xScreen('mission', 'MISSION', 'tutorial');
  const exp = out.dayKWh, now = exp * lab.lab.sys.faultFactor(f);
  setNav(null, next);
  const L = attachLabels(new Labels(labelsBox(), [
    { id: 'array', text: t('s1_lblArray'), pos: () => sc.nodeWorld('array.M05') },
    { id: 'inverter', text: t('s1_lblInverter'), pos: () => sc.nodeWorld('bos.inverter') },
    { id: 'dcdb', text: t('s1_lblDcdb'), pos: () => sc.nodeWorld('bos.dcdb') },
    { id: 'tank', text: t('s1_lblTank'), pos: () => sc.nodeWorld('site.tank').add({ x: 0, y: .6, z: 0 }) },
    { id: 'mc4', text: t('s1_lblMc4'), pos: () => sc.nodeWorld('bos.mc4.S1.pos') },
    { id: 'acdb', text: t('s1_lblAcdb'), pos: () => sc.nodeWorld('bos.acdb') },
    { id: 'meter', text: t('s1_lblMeter'), pos: () => sc.nodeWorld('bos.meter') },
    { id: 'earth', text: t('s1_lblEarth'), pos: () => sc.nodeWorld('bos.earth') },
  ], { keepOut: keepOutLeft, lift: 46 }));
  // flythrough: overview -> array -> inverter -> overview (skipped on a language switch: the camera stays where it is)
  // V2: one continuous eased spline (no stops) through the same poses; the Cycles intro film (if present) plays first and dissolves
  // into the live scene at its last camera pose
  const fly = () => {
    const k = ['overview', 'array', 'inverter', 'overview'].map(n => sc.viewPose(n)).filter(Boolean);
    sc.flyPath(k, 13000, () => sc.view('overview', 10));
  };
  let waitCard = false;
  if (!state.langSwitch) {
    const w = sc.viewPose('wide'); sc.setPose(w.pos, w.tgt, w.fov);
    if (!ST.introShown) {
      ST.introShown = true; waitCard = true;
      playIntro().then(started => {
        if (started) { lab.set({ hour: 16.95, tilt: 22 }); lab.refreshNow(); }       // the film is a golden-hour shot: the live scene continues in the same light
        if (state.mode === '' && ST.missionLive !== false) { fly(); card(); }
      });
    }
    else fly();
  }
  const card = () => panel(p => {
    p.classList.add('tp', 'mission');
    E('h3', '', p, t('s1_title'));
    E('p', 'lead', p, fmt(t('s1_body'), { exp: n1(exp), now: n1(now) }));
    const inv = E('div', 'kpi-row', p);
    kpi(inv, t('s3_ac'), Math.round(lab.lab.out.pAC).toLocaleString('en-IN'), 'W', 'live-ac');
    kpi(inv, t('s3_energy'), n1(now), 'kWh');
    E('p', 'plan', p, t('s1_plan'));
    btn(p, t('s1_start'), next).classList.add('go');
  });
  if (!waitCard) card();
  listen(o => { const el = document.querySelector('.live-ac b'); if (el) el.textContent = Math.round(o.pAC).toLocaleString('en-IN'); });
  say('s1_vo', t('s1_vo'));
}
// ---- intro film (A3's Cycles flythrough): muted, skippable, cross-dissolves into the live scene at the matching camera pose ----------
const V3 = a => Array.isArray(a) && a.length >= 3 ? { x: +a[0], y: +a[1], z: +a[2] } : a && a.x != null ? a : null;
function poseFrom(j) {
  const pos = V3(j.position || j.pos || j.camera || j.eye), tgt = V3(j.target || j.tgt || j.look_at || j.lookAt);
  let fov = +(j.fov || j.fov_deg || j.vfov || 0);
  if (!fov && j.lens_mm) { const h = 2 * Math.atan(18 / j.lens_mm); fov = 2 * Math.atan(Math.tan(h / 2) / (16 / 9)) * 180 / Math.PI; }   // 36 mm sensor, 16:9
  return pos && tgt ? { pos, tgt, fov: fov || null } : null;
}
function playIntro() {
  return new Promise(async res => {
    const j = await optionalJSON('intro', 'assets/video/intro_end_pose.json'), pose = j && poseFrom(j);
    if (!pose || state.mode !== '') { ST.introDone = true; res(false); return; }
    const wrap = E('div', 'intro', document.body); wrap.id = 'intro';
    const v = E('video', '', wrap); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.setAttribute('playsinline', '');
    if (j.poster !== false) v.poster = j.poster || 'assets/video/intro_poster.jpg';
    v.src = j.video || 'assets/video/intro.mp4';
    const skip = E('button', 'btn btn-sm intro-skip', wrap, t('tSkip')); skip.type = 'button';
    let ended = false;
    const end = () => {
      if (ended) return; ended = true;
      sc.setPose(sc.vec3(pose.pos), sc.vec3(pose.tgt), pose.fov);
      wrap.classList.add('out'); setTimeout(() => wrap.remove(), 1100);
      ST.introDone = true; res(true);
    };
    v.addEventListener('ended', end); v.addEventListener('error', end); skip.onclick = () => { stopAudio(); end(); };
    onLeave(() => { if (!ended) { ended = true; ST.missionLive = false; wrap.remove(); ST.introDone = true; res(false); } });
    const pl = v.play(); if (pl && pl.catch) pl.catch(() => end());
    setTimeout(() => { if (!ended && v.readyState < 2) end(); }, 6000);       // stalled download: go live
  });
}
function kpi(par, label, value, unit, cls = '') {
  const d = E('div', 'kpi ' + cls, par); E('small', '', d, label); const v = E('div', 'kv', d); E('b', '', v, value); E('span', '', v, unit); return d;
}

// ===================================================================================================================================
// S2 · Inside a module — exploded hero module, tap each layer label
const LAYER_IDS = ['glass', 'eva', 'cells', 'backsheet', 'frame', 'jbox', 'cables'];
export function module({ prev, next }) {
  const S2 = ST.s2 = ST.s2 || { sel: null, q: null, qDone: false };
  const fresh = !state.langSwitch;                                         // a language switch redraws the screen where it stands
  sc.setMode('hero'); sc.showSky(false); lab.setThermal(false);
  if (fresh) xScreen('module', 'EXPLORE', 'explore');
  sc.heroEnter(fresh);                                                     // the closed module settles in, then opens layer by layer
  const seenAll = () => LAYER_IDS.every(id => state.seen.has('s2:' + id));
  const nav = () => setNav(prev, next, !seenAll()); nav();
  const names = t('s2_layers');
  // labels: one tidy column in a gutter kept free at the right edge (the camera frames the stack in the rest), leaders run level
  const L = attachLabels(new Labels(labelsBox(), LAYER_IDS.map((id, i) => ({ id, text: (Array.isArray(names) ? names[i] : '') || t('s2_' + id), pos: () => sc.heroAnchor(id) })),
    { onClick: id => { sfx('tap'); pick(id === S2.sel ? null : id); }, layout: 'column', project: sc.projectRef, colX: () => innerWidth - gutter() + 8 }));
  const gutter = () => Math.round(Math.min(L.maxWidth() + 34, innerWidth * .36));
  sc.heroGutter(gutter); onLeave(() => sc.heroGutter(null));
  const box = labelsBox();
  if (fresh) {                                                               // the labels arrive once the stack stands open, then the slow sway begins
    box.classList.add('hold'); later(() => box.classList.remove('hold'), 8000);
    sc.heroWhenOpen(() => { box.classList.remove('hold'); if (!S2.tapped) later(() => sc.heroSway(true), 900); });
  }
  onLeave(() => box.classList.remove('hold'));
  LAYER_IDS.forEach(id => L.setDone(id, state.seen.has('s2:' + id)));
  const progress = () => fmt(t('explored'), { n: LAYER_IDS.filter(id => state.seen.has('s2:' + id)).length, t: 7 });
  function pick(id, voice = true, move = true) {
    if (id) S2.tapped = true;
    sc.heroSway(false);
    S2.sel = id; L.resetAll(); sc.heroFocus(id);
    if (!id) { if (move) sc.heroLook(null, 1000, true); home(voice); return; }
    L.setActive(id);
    const firstTime = first('s2:' + id); L.setDone(id); nav();
    if (firstTime && seenAll()) later(() => sfx('sparkle'), 250);
    XAPI.answered(tapObj('module_layer:' + id, t('s2_' + id), LAYER_IDS.indexOf(id), LAYER_IDS.indexOf(id)), true, 1);
    panel(p => {
      p.classList.add('tp');
      E('h3', '', p, t('s2_' + id)); E('p', '', p, t('s2_' + id + 'D'));
      E('p', 'label-back', p, t('labelsBack'));
      E('p', 'progress', p, progress());
    });
    if (move) sc.heroLook(id, 1100);
    if (voice) say('s2_' + id + 'D', t('s2_' + id) + '. ' + t('s2_' + id + 'D'));
  }
  function home(voice) {
    banner(t('s2_hint') + '  ' + progress());
    panel(p => {
      p.classList.add('tp');
      E('h3', '', p, t('s2_title')); E('p', '', p, t('s2_lead'));
      E('p', 'spec', p, t('s2_spec'));
      E('p', 'progress', p, progress());
      if (seenAll()) {                                                            // check question once every part is explored
        const box = E('div', 'mcq', p); E('h4', '', box, t('s2_q'));
        S2.q = S2.q || {};
        if (!state.langSwitch && !S2.q.order) xQuestion('s2_bypass', 'MCQ', 'practice');
        choose(box, t('s2_qo'), 0, t('s2_qok'), t('s2_qno'), () => { S2.qDone = true; next(); },
          { ui: S2.q, hints: t('s2_qh'), hintKey: () => 's2_qh', shuffle: true, explain: ok => ok ? 's2_qok' : 's2_qno', onAnswer: (n, ok, tries, label, pos) => XAPI.answered(tapObj('s2_q:' + n, label, pos, n), ok, tries) });
      } else E('p', 'hint-line', p, t('exploreAll'));
    });
    if (voice) say(seenAll() ? 's2_q' : 's2_vo', seenAll() ? t('s2_q') : t('s2_vo'));
  }
  if (!fresh && S2.sel) pick(S2.sel, true, false); else { S2.sel = null; home(true); }
  onLeave(() => { sc.heroSway(false); sc.heroFocus(null); });
}

// ===================================================================================================================================
// S3 · Sun, tilt & direction — real sun over Ahmedabad, tilt + direction dials, live power, predict-the-best task
export function sun({ prev, next }) {
  const S3 = ST.s3 = ST.s3 || { date: 0, hour: 12.5, tilt: 5, az: 120, checked: null, q: null, best: null };
  sc.setMode('site'); sc.showSky(true); lab.setThermal(false); lab.setHighlight(null);
  lab.set({ month: lab.DATES[S3.date][0], day: lab.DATES[S3.date][1], hour: S3.hour, tilt: S3.tilt, az: S3.az, fault: null });
  sc.setSunPath(lab.sunPath());
  if (!state.langSwitch) { xScreen('sun', 'SIMULATION', 'explore'); sc.view('sky', 1400); }
  setNav(prev, next, !S3.checked);
  banner(t('s3_lead'));
  const dirName = az => { const n = t('s3_dirNames'), i = Math.round(((az % 360) + 360) % 360 / 90) % 4; return (Array.isArray(n) ? n[i] : '') + ' · ' + Math.round(az) + '°'; };
  let R = {};
  panel(p => {
    p.classList.add('tp', 'wide', 'sunp');
    E('h3', '', p, t('s3_title'));
    // date + time
    E('div', 'ctl-l', p, t('s3_date'));
    R.seg = segmented(p, t('s3_dates'), S3.date, i => { S3.date = i; lab.set({ month: lab.DATES[i][0], day: lab.DATES[i][1] }); sc.setSunPath(lab.sunPath()); note(); }, t('s3_date'));
    R.note = E('p', 'note', p, '');
    R.time = slider(p, { label: t('s3_time'), min: 6, max: 19, step: .25, value: S3.hour, fmt: hm, onInput: v => { S3.hour = v; lab.set({ hour: v }); } });
    // tilt + direction dials
    const dials = E('div', 'dials', p);
    R.tilt = dial(dials, { kind: 'tilt', label: t('s3_tilt'), value: S3.tilt, onInput: v => { S3.tilt = v; lab.set({ tilt: v }); } });
    const dd = dial(dials, { kind: 'dir', label: t('s3_dir'), value: S3.az, marks: (t('s3_dirs') || ['N', 'E', 'S', 'W']).map((l, i) => [l, i * 90]), onInput: v => { S3.az = v; lab.set({ az: v }); } });
    dd.setFmt(dirName); R.dir = dd;
    // live readouts
    const g = E('div', 'kpi-grid', p);
    R.poa = kpi(g, t('s3_poa'), '0', 'W/m²'); R.dc = kpi(g, t('s3_dc'), '0', 'W'); R.ac = kpi(g, t('s3_ac'), '0', 'W'); R.en = kpi(g, t('s3_energy'), '0', 'kWh');
    R.sunH = E('p', 'sunh', p, '');
    // predict task
    const task = E('div', 'task', p); E('h4', '', task, t('s3_predictQ')); E('p', 'hint-line', task, t('s3_predictHint'));
    R.fb = E('div', 'fbbox', task);
    const chk = btn(task, t('s3_check'), check); chk.classList.add('btn-sm');
    R.mcq = E('div', 'mcq', p);
  });
  function note() { R.note.textContent = t(['s3_noteMar', 's3_noteJun', 's3_noteDec'][S3.date]); }
  note();
  function check() {
    sfx('tap');
    const sys = lab.lab.sys;
    if (!S3.best) { let b = 0; for (const tl of [15, 20, 23, 26, 30]) b = Math.max(b, sys.yearKWh(tl, 180)); S3.best = b; }
    const mine = sys.yearKWh(S3.tilt, S3.az), pct = Math.min(100, Math.round(mine / S3.best * 100));
    const dA = Math.abs(((S3.az - 180 + 540) % 360) - 180);
    const key = dA > 30 ? 's3_fbDir' : S3.tilt < 15 ? 's3_fbFlat' : S3.tilt > 30 ? 's3_fbSteep' : 's3_fbBest';
    S3.checked = { pct, key, ok: key === 's3_fbBest' };
    XAPI.answered(tapObj('s3_predict:' + S3.tilt + '/' + S3.az, pct + '%', 0, 0), S3.checked.ok, (S3.tries = (S3.tries || 0) + 1));
    sfx(S3.checked.ok ? 'correct' : 'wrong'); showFb(true); setNav(prev, next, false);
  }
  function showFb(voice) {
    const c = S3.checked; if (!c) return;
    R.fb.innerHTML = '';
    const b = E('p', 'fb ' + (c.ok ? 'ok' : 'no'), R.fb, fmt(t('s3_fbScore'), { pct: c.pct }) + ' ' + t(c.key) + (c.key === 's3_fbFlat' ? ' ' + t('s3_fbDust') : ''));
    b.setAttribute('role', 'status');
    E('p', 'rule', R.fb, t('s3_rule'));
    if (voice) say(c.key, t(c.key));
    // check question after the task
    R.mcq.innerHTML = ''; E('h4', '', R.mcq, t('s3_q'));
    S3.q = S3.q || {};
    if (!state.langSwitch && !S3.q.order) xQuestion('s3_south', 'MCQ', 'practice');
    choose(R.mcq, t('s3_qo'), 0, t('s3_qok'), t('s3_qno'), () => next(), { ui: S3.q, hints: t('s3_qh'), hintKey: () => 's3_qh', shuffle: true, explain: ok => ok ? 's3_qok' : 's3_qno', onAnswer: (n, ok, tries, label, pos) => XAPI.answered(tapObj('s3_q:' + n, label, pos, n), ok, tries) });
  }
  if (S3.checked) showFb(false);
  later(() => { if (!S3.best) { let b = 0; for (const tl of [15, 20, 23, 26, 30]) b = Math.max(b, lab.lab.sys.yearKWh(tl, 180)); S3.best = b; } }, 2500);   // ready before Check
  const upd = o => {
    // controls follow the model when it is changed from elsewhere (tour, dev tools, a preset button)
    const inp = lab.get(), di = lab.DATES.findIndex(([m, d]) => m === inp.month && d === inp.day);
    if (Math.abs(inp.hour - S3.hour) > 1e-3) { S3.hour = inp.hour; R.time.set(inp.hour); }
    if (inp.tilt !== S3.tilt) { S3.tilt = inp.tilt; R.tilt.set(inp.tilt); }
    if (inp.az !== S3.az) { S3.az = inp.az; R.dir.set(inp.az); }
    if (di >= 0 && di !== S3.date) { S3.date = di; R.seg.set(di); note(); sc.setSunPath(lab.sunPath()); }
    R.poa.querySelector('b').textContent = Math.round(o.poa.poaGlobal);
    R.dc.querySelector('b').textContent = Math.round(o.pDC).toLocaleString('en-IN');
    R.ac.querySelector('b').textContent = Math.round(o.pAC).toLocaleString('en-IN');
    R.en.querySelector('b').textContent = n1(o.dayKWh);
    const el = o.sun.apparentElevation ?? o.sun.elevation;
    R.sunH.textContent = el > 0 ? fmt(t('s3_sunH'), { deg: Math.round(el) }) : t('s3_night');
  };
  listen(upd); upd(lab.refreshNow());
  if (!S3.checked) say('s3_vo', t('s3_vo'));
  onLeave(() => { sc.showSky(false); sc.setSunPath(null); });
}

// ===================================================================================================================================
// S4 · Shading lab — leaf / dropping / paper on the glass, morning tank shadow, live I-V + P-V, bypass diodes
export function shade({ prev, next }) {
  const S4 = ST.s4 = ST.s4 || { view: 'module', pred: null, res: null, task2: null, q: null, step: 1 };
  sc.setMode('site'); sc.showSky(false); lab.setThermal(false);
  lab.set({ month: 2, day: 21, hour: 12.5, tilt: 20, az: 180, fault: null });
  if (!state.langSwitch) { xScreen('shade', 'SIMULATION', 'explore'); sc.view('arrayClose', 1300); }
  setNav(prev, next, !S4.res);
  banner(t('s4_lead'));
  const R = {};
  const focusModule = o => {                                       // the module the chart shows: the most shaded / covered one
    let best = 2, bs = 0;
    o.modules.forEach((m, i) => { const s = 1 - m.gMean / Math.max(1, o.poa.poaGlobal); if (s > bs + 1e-3) { bs = s; best = i; } });
    return best;
  };
  panel(p => {
    p.classList.add('tp', 'wide', 'shadep');
    E('h3', '', p, t('s4_title'));
    const tray = E('div', 'tray', p);
    [['leaf', 's4_leaf'], ['dropping', 's4_dropping'], ['paper', 's4_paper']].forEach(([k, key]) => { const b = E('button', 'chip prop-' + k, tray); b.type = 'button'; E('i', 'pic', b); E('span', '', b, t(key)); chip(b, k); });
    const acts = E('div', 'row-btns', p);
    const tk = E('button', 'btn-ghost btn-sm', acts, t('s4_tankShadow')); tk.type = 'button'; tk.onclick = tankShadow;
    const cl = E('button', 'btn-ghost btn-sm', acts, t('s4_clear')); cl.type = 'button'; cl.onclick = () => { sfx('tap'); clearProps(); S4.zoomed = false; lab.set({ month: 2, day: 21, hour: 12.5 }); R.msg.textContent = ''; sc.view('arrayClose', 1000); };
    R.seg = segmented(p, [t('s4_viewModule'), t('s4_viewArray')], S4.view === 'module' ? 0 : 1, i => { S4.view = i ? 'array' : 'module'; draw(lab.lab.out); });
    const lg = E('div', 'legend', p); E('span', 'lg i', lg, t('s4_chartIV')); E('span', 'lg p', lg, t('s4_chartPV'));
    R.chart = new IVChart(p, { v: t('s4_axisV'), i: t('s4_axisI'), p: t('s4_axisP'), isc: t('s4_isc'), voc: t('s4_voc'), pmp: t('s4_pmp') });
    const g = E('div', 'kpi-grid k3', p);
    R.isc = kpi(g, t('s4_isc') + ' · ' + t('s4_iscD'), '0', 'A'); R.voc = kpi(g, t('s4_voc') + ' · ' + t('s4_vocD'), '0', 'V'); R.pmp = kpi(g, t('s4_pmp') + ' · ' + t('s4_pmpD'), '0', 'W');
    const dio = E('div', 'diodes', p); R.dio = [0, 1, 2].map(k => { const d = E('div', 'diode', dio); E('i', 'led', d); E('b', '', d, fmt(t('s4_diode'), { n: k + 1 })); E('small', '', d, t('s4_diodeOff')); return d; });
    R.msg = E('p', 'msg', p, '');
    R.task = E('div', 'task', p);
  });
  onLeave(() => R.chart && R.chart.destroy());
  onLeave(enableCanvasDrag(p => { lab.schedule(); if (p && p.o && !S4.zoomed) { S4.zoomed = true; sc.lookAtBox(sc.moduleBox([Math.max(0, p.o.m - 1), p.o.m, Math.min(7, p.o.m + 1)]), 1000, 0, 50, .95); } }));
  onLeave(() => { clearProps(); lab.setHighlight(null); });
  function tankShadow() {
    sfx('tap'); const b = lab.bestTankShadow();
    lab.set({ month: b.month, day: b.day, hour: b.hour }); sc.view('array', 1400); S4.tank = true;
  }
  // tasks: 1 predict (leaf on one cell), 2 paper over a column pair, then the check question
  function renderTask(voice) {
    const p = R.task; p.innerHTML = '';
    if (!S4.res) {
      E('h4', '', p, t('s4_task1'));
      E('p', '', p, t('s4_predictQ'));
      const opts = t('s4_predictO');
      const row = E('div', 'pred', p);
      (Array.isArray(opts) ? opts : []).forEach((o, i) => { const b = E('button', 'opt' + (S4.pred === i ? ' sel' : ''), row, o); b.type = 'button'; b.onclick = () => { sfx('tap'); S4.pred = i; renderTask(false); XAPI.answered(tapObj('s4_predict:' + i, o, i, i), i === 1, 1); if (!state.langSwitch) say('predictWatch', t('predictWatch')); }; });
      if (S4.pred != null) E('p', 'hint-line', p, t('predictWatch') + ' → ' + t('s4_leaf'));
      if (voice) say('s4_vo', t('s4_vo'));
    } else if (!S4.task2) {
      resultLine(p);
      E('h4', '', p, t('s4_task2'));
      if (voice) say('s4_task2', t('s4_task2'));
    } else {
      resultLine(p);
      const d = E('p', 'fb ok', p, fmt(t('s4_task2Done'), { n: S4.task2 })); d.setAttribute('role', 'status');
      const box = E('div', 'mcq', p); E('h4', '', box, t('s4_q'));
      S4.q = S4.q || {};
      if (!state.langSwitch && !S4.q.order) xQuestion('s4_series', 'MCQ', 'practice');
      choose(box, t('s4_qo'), 0, t('s4_qok'), t('s4_qno'), () => next(), { ui: S4.q, hints: t('s4_qh'), hintKey: () => 's4_qh', shuffle: true, explain: ok => ok ? 's4_qok' : 's4_qno', onAnswer: (n, ok, tries, label, pos) => XAPI.answered(tapObj('s4_q:' + n, label, pos, n), ok, tries) });
      if (voice) say('s4_q', t('s4_q'));
    }
  }
  function resultLine(p) {
    const r = S4.res, ok = S4.pred === 1;
    const fb = E('p', 'fb ' + (ok ? 'ok' : 'no'), p, (ok ? t('predictYes') : t('predictNotQuite')) + ' ' + fmt(t('s4_predictRes'), { pct: r.pct }) + ' ' + t('s4_predictExpl'));
    fb.setAttribute('role', 'status');
  }
  let refCache = { key: '', ref: null };
  function draw(o) {
    if (!o) return;
    const m = focusModule(o), md = o.modules[m];
    const key = Math.round(o.poa.poaGlobal) + ':' + o.tMod.toFixed(1);
    if (key !== refCache.key) { refCache = { key, ref: call('moduleIV', { cellIrr: new Float32Array(144).fill(o.poa.poaGlobal), tCell: o.tMod }) }; refCache.arr = null; }
    const curve = S4.view === 'module' ? md.curve : o.array;
    let ref = refCache.ref;
    if (S4.view === 'array') { if (!refCache.arr) { const s = call('seriesIV', [ref, ref, ref, ref]); refCache.arr = call('parallelIV', [s, s]); } ref = refCache.arr; }
    R.chart.set(curve, ref);
    R.isc.querySelector('b').textContent = curve.isc.toFixed(2); R.voc.querySelector('b').textContent = curve.voc.toFixed(1); R.pmp.querySelector('b').textContent = Math.round(curve.pmp);
    const dOn = md.curve.diodeOn || [false, false, false];
    R.dio.forEach((d, k) => { d.classList.toggle('on', !!dOn[k]); d.querySelector('small').textContent = t(dOn[k] ? 's4_diodeOn' : 's4_diodeOff'); });
    // highlight the cell groups that are bypassed (on every module)
    let anyOn = false; const hi = o.modules.map(mm => { const a = new Float32Array(144); (mm.curve.diodeOn || []).forEach((on, k) => { if (on) { anyOn = true; for (let c = 0; c < 144; c++) if (((c % 6) >> 1) === k) a[c] = .55; } }); return a; });
    const sig = o.modules.map(mm => (mm.curve.diodeOn || []).map(Number).join('')).join('|');
    if (sig !== R.sig) { R.sig = sig; lab.setHighlight(anyOn ? hi : null); }
    // messages
    const msgs = [];
    if (dOn.some(Boolean)) msgs.push(t('s4_step'));
    let tank = 0; for (let k = 0; k < o.modules.length * 144; k++) tank += lab.lab.sys.inp.shade[k];
    if (tank > 2) msgs.push(t('s4_tankMsg'));
    const cp = md.curve.cellPower; if (cp && Math.max(...cp) > 3) msgs.push(t('s4_hotspot'));
    R.msg.textContent = msgs.join(' ');
    // task progress (engine numbers only)
    const props = lab.lab.props;
    if (!S4.res && S4.pred != null && props.some(q => q.o.kind === 'leaf')) {
      const leafMod = props.find(q => q.o.kind === 'leaf').o.m, mc = o.modules[leafMod].curve;
      const pct = Math.round((1 - mc.pmp / Math.max(1, ref === refCache.ref ? ref.pmp : refCache.ref.pmp)) * 1000) / 10;
      S4.res = { pct: pct.toFixed(1) }; sfx(S4.pred === 1 ? 'correct' : 'wrong'); setNav(prev, next, false); renderTask(true);
      say(S4.pred === 1 ? 'predictYes' : 'predictNotQuite', fmt(t('s4_predictRes'), { pct: S4.res.pct }) + ' ' + t('s4_predictExpl'));
    } else if (S4.res && !S4.task2 && props.some(q => q.o.kind === 'paper')) {
      const pm = props.find(q => q.o.kind === 'paper').o.m, on = (o.modules[pm].curve.diodeOn || []).findIndex(Boolean);
      if (on >= 0) { S4.task2 = on + 1; sfx('correct'); renderTask(true); }
    }
  }
  listen(draw);
  renderTask(!state.langSwitch || true);
  draw(lab.refreshNow());
  if (!state.langSwitch && !S4.res) { /* first visit: put the student's eye on the tray */ }
}

// ===================================================================================================================================
// S5 · Troubleshoot — hidden fault, tools -> evidence, cause + action
const TOOLS = [['inv', 's5_toolInv'], ['clampS1', 's5_toolClampS1'], ['clampS2', 's5_toolClampS2'], ['thermal', 's5_toolThermal'], ['visual', 's5_toolVisual']];
export function fix({ prev, next }) {
  const f = fault();
  const S5 = ST.s5 = ST.s5 || { used: [], ev: [], tool: null, cause: null, action: null, result: null, fixed: false, tries: 0 };
  sc.setMode('site'); sc.showSky(false); lab.setHighlight(null);
  lab.set({ month: 11, day: 21, hour: 11.5, tilt: 20, az: 180, fault: S5.fixed ? null : f });
  lab.setThermal(S5.tool === 'thermal');
  if (!state.langSwitch) { xScreen('fix', 'TROUBLESHOOT', 'practice'); xQuestion('s5_fault', 'DIAGNOSE', 'practice'); sc.view('overview', 1200); }
  setNav(prev, next, !S5.fixed);
  banner(t('s5_lead'));
  const R = {};
  const o = () => lab.lab.out;
  const evText = tool => {
    const out = o();
    switch (tool) {
      case 'inv': return fmt(t('s5_evInv'), { kwh: n1(out.todayKWh), s1: n1(out.iS1), s2: n1(out.iS2) }) + ' ' + t('s5_fault_' + f + '_inv');
      case 'clampS1': return fmt(t('s5_evClamp'), { a: n1(out.iS1), s: 'S1' }) + ' ' + t('s5_fault_' + f + '_clamp');
      case 'clampS2': return fmt(t('s5_evClamp'), { a: n1(out.iS2), s: 'S2' }) + ' ' + t('s5_fault_' + f + '_clamp');
      case 'thermal': return t('s5_fault_' + f + '_thermal');
      case 'visual': return t('s5_fault_' + f + '_visual');
    }
    return '';
  };
  function useTool(tool, voice = true) {
    S5.tool = tool;
    lab.setThermal(tool === 'thermal');
    if (!S5.used.includes(tool)) { S5.used.push(tool); S5.ev.push(tool); XAPI.answered(tapObj('s5_tool:' + tool, tool, 0, 0), true, 1); }
    // camera per tool
    if (tool === 'inv') sc.view('inverter', 1100);
    else if (tool === 'clampS1' || tool === 'clampS2') sc.view(tool === 'clampS1' ? 'mc4' : 'mc4S2', 1100);
    else if (tool === 'thermal') { if (f === 'mc4') sc.view('mc4', 1100); else if (f === 'crack') sc.lookAtBox(sc.moduleBox([4, 5, 6]), 1100, 0, 55, .9); else sc.view('arrayTop', 1100); }
    else if (tool === 'visual') {
      if (f === 'mc4') sc.view('mc4', 1100);
      else if (f === 'crack') sc.lookAtBox(sc.cellBox(CRACK.module, CRACK.cell, .5), 1100, 6, 58, 1);
      else if (f === 'soiling') sc.lookAtBox(sc.moduleBox([0, 1, 2, 3]), 1100, 0, 48, .95);
      else sc.view('arrayClose', 1100);
    }
    render(voice);
  }
  function render(voice) {
    panel(p => {
      p.classList.add('tp', 'wide', 'fixp');
      E('h3', '', p, t('s5_title'));
      if (!S5.fixed) {
        const sf = E('details', 'safety', p); sf.open = !S5.ev.length; E('summary', '', sf, '⚠ ' + t('s5_safetyT'));
        const ul = E('ul', '', sf); for (let k = 1; k <= 4; k++) E('li', '', ul, t('s5_safety' + k));
      }
      E('div', 'ctl-l', p, t('s5_tools'));
      const tb = E('div', 'tools', p);
      TOOLS.forEach(([id, key]) => { const b = E('button', 'tool t-' + id + (S5.used.includes(id) ? ' used' : '') + (S5.tool === id ? ' on' : ''), tb); b.type = 'button'; E('i', 'ti', b); E('span', '', b, t(key)); b.disabled = S5.fixed; b.onclick = () => { sfx('tap'); useTool(id); }; });
      // tool view
      const tv = E('div', 'toolview', p);
      if (S5.tool === 'inv') { const im = E('canvas', 'lcd', tv); im.width = 512; im.height = 288; drawScreen(im, o()); R.lcd = im; }
      else if (S5.tool === 'clampS1' || S5.tool === 'clampS2') {
        const s = S5.tool === 'clampS1' ? 'S1' : 'S2', a = s === 'S1' ? o().iS1 : o().iS2;
        const cm = E('div', 'clamp', tv); E('i', 'jaw', cm); const scr = E('div', 'scr', cm); E('small', '', scr, 'DC A · ' + s); R.clamp = E('b', '', scr, n1(a));
        E('p', 'note', tv, t('s5_clampNote'));
      } else if (S5.tool === 'thermal') {
        const rg = lab.thermalRange(o()), lg = E('div', 'tlegend', tv); E('span', '', lg, rg[0] + ' °C'); E('i', 'bar', lg); E('span', '', lg, rg[1] + ' °C');
        E('p', 'note', tv, t('s5_thermalNote'));
      }
      // evidence list
      E('div', 'ctl-l', p, t('s5_evidence') + (S5.ev.length ? ' · ' + fmt(t('s5_evCount'), { n: S5.ev.length }) : ''));
      const ev = E('ul', 'evidence', p);
      if (!S5.ev.length) E('li', 'none', ev, t('s5_evNone'));
      S5.ev.forEach(tool => E('li', 'ev-' + tool, ev, evText(tool)));
      // decision
      if (S5.fixed) {
        const ok = E('p', 'fb ok', p, t('s5_fault_' + f + '_ok') + ' ' + t('s5_fixed')); ok.setAttribute('role', 'status');
        const dl = E('dl', 'facts', p); E('dt', '', dl, t('s5_causeQ')); E('dd', '', dl, t('s5_fault_' + f + '_name') + ' — ' + t('s5_fault_' + f + '_cause'));
        E('dt', '', dl, t('s5_actionQ')); E('dd', '', dl, t('s5_fault_' + f + '_action'));
        E('p', 'note', p, t('s5_safetySim'));
        btn(p, t('cont'), next);
      } else if (S5.ev.length < 2) E('p', 'hint-line', p, t('s5_evNeed'));
      else {
        const d = E('div', 'decide', p); E('h4', '', d, t('s5_choose'));
        const grp = (q, opts, sel, set) => { E('p', 'ql', d, q); const g = E('div', 'opts', d); (opts || []).forEach((txt, i) => { const b = E('button', 'opt' + (sel === i ? ' sel' : ''), g, txt); b.type = 'button'; b.onclick = () => { sfx('tap'); set(i); S5.result = null; render(false); }; }); };
        grp(t('s5_causeQ'), t('s5_causeO'), S5.cause, i => { S5.cause = i; });
        grp(t('s5_actionQ'), t('s5_actionO'), S5.action, i => { S5.action = i; });
        if (S5.result) { const r = E('p', 'fb no', d, S5.result); r.setAttribute('role', 'status'); }
        const sb = btn(p, t('submit'), submit); sb.disabled = S5.cause == null || S5.action == null;
      }
    });
    if (voice && S5.tool && !S5.fixed) say('ev_' + S5.tool, evText(S5.tool));
  }
  function submit() {
    const ids = t('s5_causeIds'), fi = (Array.isArray(ids) ? ids : FAULTS).indexOf(f);
    S5.tries++;
    const ok = S5.cause === fi && S5.action === fi;
    XAPI.answered(tapObj('s5_fault:' + S5.cause + '/' + S5.action, (t('s5_causeO') || [])[S5.cause], S5.cause, S5.cause), ok, S5.tries);
    if (ok) { sfx('correct'); doFix(); return; }
    sfx('wrong');
    if (S5.cause === fi) S5.result = t('s5_pairWrong');
    else {
      const unused = TOOLS.find(([id]) => !S5.used.includes(id) && !(id === 'clampS2' && S5.used.includes('clampS1')) && !(id === 'clampS1' && S5.used.includes('clampS2')));
      S5.result = t('s5_wrong') + ' ' + (unused ? fmt(t('s5_hintUnused'), { tool: t(unused[1]) }) : t('s5_fault_' + f + '_hint'));
    }
    render(false); say('s5_wrong', S5.result);
  }
  function doFix() {
    S5.fixed = true; lab.setThermal(false); S5.tool = null;
    // fix animation: soiling -> the dust wipes away module by module; others -> the camera shows the repaired spot, then power comes back
    if (f === 'soiling') { sc.lookAtBox(sc.moduleBox([0, 1, 2, 3]), 900, 0, 48, .95); later(() => lab.set({ fault: null }), 1300); }
    else if (f === 'mc4') { sc.view('mc4', 900); later(() => lab.set({ fault: null }), 1100); }
    else if (f === 'crack') { const b = sc.moduleBox([CRACK.module]); sc.lookAtBox(b, 900, 0, 55, .9); later(() => lab.set({ fault: null }), 1200); }
    else { sc.view('dcdb', 900); later(() => lab.set({ fault: null }), 1100); }
    later(() => { sc.view('inverter', 1200); sfx('sparkle'); }, 2300);
    setNav(prev, next, false);
    render(false); say('s5_fault_' + f + '_ok', t('s5_fault_' + f + '_ok') + ' ' + t('s5_fixed'));
  }
  listen(out => { if (R.lcd && document.body.contains(R.lcd)) drawScreen(R.lcd, out); if (R.clamp && document.body.contains(R.clamp)) R.clamp.textContent = n1(S5.tool === 'clampS1' ? out.iS1 : out.iS2); });
  lab.refreshNow();
  render(!state.langSwitch || !!S5.tool);
  if (!S5.tool && !S5.fixed) say('s5_vo', t('s5_vo'));
  onLeave(() => { lab.setThermal(false); });
}

export const screens = { mission, module, sun, shade, fix };
