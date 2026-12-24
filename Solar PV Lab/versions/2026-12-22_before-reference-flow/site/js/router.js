// App flow (template chrome: start screen, tour, cards, banner, dock + stepper, choose() MCQs, score + summary overlays):
//   Loading -> Start -> tour (first launch) -> S1 Mission -> S2 Inside a module -> S3 Sun & tilt -> S4 Shading lab -> S5 Troubleshoot
//   -> S6 Quiz -> score -> "What you learned".  Every screen is rebuilt from state when the language changes (setLang -> state.redo).
import { state, later, clearTimers, setMode, setRedo, setScore, setSummaryOff } from './state.js';
import { LANGS, BCP47 } from './i18n.js';
import { t, say, stopAudio, OPUS } from './audio.js';
import { $, E, banner, panel, btn } from './dom.js';
import * as sc from './scene.js';
import { Tour } from './tour.js';
import { sfx } from './sfx.js';
import { fsSupported, isFullscreen, docFullscreen, isIOS, enterFullscreen, exitFullscreen, onFullscreenChange, standalone } from './fullscreen.js';
import { asset, preload, lessonFiles } from './preload.js';
import { XAPI, screen as xScreen, question as xQuestion, tapObj } from './xapi.js';
import { choose } from './choose.js';
import { screens, resetScreens } from './screens.js';

let tour = null;
export const fmt = (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => o[k] ?? '');
export const TOUCH = matchMedia('(pointer: coarse)').matches;

const GLOBE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="icon-img globe-icon"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>';
export function renderLangButton() {
  const b = $('#langb'); b.innerHTML = GLOBE;
  b.setAttribute('aria-label', t('btnLang') + ': ' + LANGS.find(x => x[0] === state.lang)[1]); b.setAttribute('aria-haspopup', 'dialog');
}
export function setLang(l) {
  stopAudio();
  state.lang = l; document.documentElement.lang = BCP47[l] || l; document.body.dataset.l = l;
  if (state.ready && state.sizes) preload(lessonFiles(state.sizes, state.A, l, OPUS, state.S), state.sizes);
  document.title = t('title');
  const loadText = $('#loadText'); if (loadText && !$('#load').dataset.err) loadText.textContent = t('loading');
  const retry = $('#loadRetry'); if (retry) retry.textContent = t('retry');
  renderLangButton(); updateButtonTitles(); renderChrome();
  $('#rotateTitle').textContent = t('rotateTitle');
  if (state.redo) { state.langSwitch = true; try { state.redo(); } finally { state.langSwitch = false; } }
  if (tour && tour.active) { tour.spokenStep = -1; tour.render(); }
}
export function updateButtonTitles() {
  $('#langb').setAttribute('title', t('btnLang'));
  $('#theme').setAttribute('title', t('btnTheme'));
  $('#replay').setAttribute('title', t('btnReplay'));
  const fsKey = isFullscreen() ? 'btnFullscreenExit' : 'btnFullscreen';
  [['#fs', fsKey], ['#replay', 'btnReplay'], ['#theme', 'btnTheme']].forEach(([s, k]) => $(s).setAttribute('aria-label', t(k)));
  $('#fs').setAttribute('title', t(fsKey));
  $('#c').setAttribute('aria-label', t('a11yCanvas')); $('#tl').setAttribute('aria-label', t('a11ySettings')); $('#bl').setAttribute('aria-label', t('a11yNav'));
  const prev = $('#prev'), next = $('#next');
  if (prev) { prev.setAttribute('title', t('previous')); prev.setAttribute('aria-label', t('previous')); if (!prev.hidden) prev.textContent = t('previous'); }
  if (next) { next.setAttribute('aria-label', t(next.dataset.skip ? 'nextSkip' : 'next')); if (!next.hidden) next.textContent = t('next'); next.title = next.hidden ? '' : t(next.dataset.skip ? 'nextSkip' : 'next'); }
}

// ---------------------------------------------------------------------------------------------------------------
let cleanup = [];
export const onLeave = fn => cleanup.push(fn);
function clearAll() {
  clearTimers(); stopAudio(); banner(); panel(); if (state.summaryOff) { state.summaryOff(); state.summaryOff = null; }
  cleanup.splice(0).forEach(f => { try { f(); } catch (e) { console.error(e); } });
  document.querySelectorAll('#labels > *').forEach(e => e.remove());
  sc.onFrame.fn = null; sc.lockCamera(false);
  setNav(null, null); setSteps(null); state.skip = null;
}
// enter a section: mode = stepper key ('module', 'sun', 'shade', 'fix', 'quiz') or '' (mission)
export function enter(mode, fn) {
  clearAll(); setMode(mode); setRedo(() => enter(mode, fn)); setSteps(mode);
  fn();
  state.skip = DEV_NEXT[mode] || null;
}
export function setNav(prevFn, nextFn, locked = false) {
  const pb = $('#prev'), nb = $('#next');
  const configure = (b, fn, label) => {
    if (!b) return;
    b.hidden = !fn; b.textContent = fn ? t(label) : ''; b.setAttribute('aria-label', fn ? t(label) : ''); b.title = fn ? t(label) : '';
    b.disabled = false; b.onclick = fn ? () => { stopAudio(); fn(); } : null;
  };
  configure(pb, prevFn, 'previous'); configure(nb, nextFn, 'next');
  if (nb) { nb.dataset.skip = nextFn && locked && !state.dev ? '1' : ''; nb.title = nextFn ? t(nb.dataset.skip ? 'nextSkip' : 'next') : ''; nb.setAttribute('aria-label', nb.title); }
  syncDock();
}
const syncDock = () => { const d = $('#bl'); if (d) d.hidden = ['#prev', '#next', '#steps'].every(s => $(s).hidden); };
function renderChrome() { $('#idTitle').textContent = t('title'); $('#hint').textContent = t('hintOrbit'); setSteps(state.mode); }
export const SECTIONS = ['module', 'sun', 'shade', 'fix', 'quiz'];
function setSteps(mode) {
  const el = $('#steps'), i = SECTIONS.indexOf(mode), label = $('#stepLabel');
  document.body.dataset.mode = mode || '';
  el.hidden = label.hidden = i < 0;
  if (i < 0) { syncDock(); return; }
  label.textContent = t(mode);
  [...el.children].forEach((s, n) => { s.className = n < i ? 'done' : n === i ? 'on' : ''; });
  el.setAttribute('aria-valuenow', i + 1);
  el.setAttribute('aria-valuetext', fmt(t('stepOf'), { n: i + 1, t: SECTIONS.length, s: t(mode) }));
  el.title = el.getAttribute('aria-valuetext');
  syncDock();
}
let tipTimer = 0;
function showTip(text) {
  let el = $('#tip'); if (!el) { el = E('div', '', document.body); el.id = 'tip'; el.setAttribute('role', 'status'); el.onclick = () => { el.hidden = true; }; }
  el.textContent = text; el.hidden = false; clearTimeout(tipTimer); tipTimer = setTimeout(() => { el.hidden = true; }, 6000);
}
export function wireChrome() {
  const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
  const EXPAND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>';
  const COMPRESS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/></svg>';
  const REPLAY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>';
  $('#theme').innerHTML = MOON; $('#fs').innerHTML = EXPAND; $('#replay').innerHTML = REPLAY;
  const applyTheme = light => {
    document.documentElement.dataset.theme = light ? 'light' : 'dark'; $('#theme').innerHTML = light ? SUN : MOON; sc.setTheme(!light);
    $('#theme').setAttribute('aria-pressed', String(light));
    document.querySelectorAll('img[data-logo]').forEach(i => { i.src = asset('assets/img/ConveGenius-logo-' + (light ? 'light' : 'dark') + '.webp'); });
  };
  $('#theme').onclick = () => { const light = document.documentElement.dataset.theme !== 'light'; applyTheme(light); try { localStorage.setItem('pvlab-theme', light ? 'light' : 'dark'); } catch (e) {} };
  applyTheme(document.documentElement.dataset.theme === 'light');
  const fsIcon = () => { const on = isFullscreen(), fs = $('#fs'); fs.innerHTML = on ? COMPRESS : EXPAND; fs.setAttribute('aria-label', t(on ? 'btnFullscreenExit' : 'btnFullscreen')); fs.title = t(on ? 'btnFullscreenExit' : 'btnFullscreen'); };
  $('#fs').onclick = () => {
    if (docFullscreen()) { exitFullscreen(); return; }
    if (standalone()) return;
    if (!fsSupported()) { showTip(t(isIOS() ? 'fsTipIOS' : 'fsTip')); return; }
    enterFullscreen();
  };
  onFullscreenChange(fsIcon); fsIcon();
  $('#replay').onclick = () => { replayFromTour(); };
  ['#langb', '#theme', '#fs', '#prev', '#next', '#replay'].forEach(sel => {
    const b = $(sel); if (!b) return;
    let tm; b.addEventListener('click', () => { b.classList.add('flash-gold'); clearTimeout(tm); tm = setTimeout(() => b.classList.remove('flash-gold'), 1000); });
  });
  updateButtonTitles();
  if (state.dev) {
    const b = $('#devSkip'); b.hidden = false;
    b.onclick = () => { stopAudio(); if (tour && tour.active) tour.end(); else if (state.skip) state.skip(); };
  }
}

// ---------------------------------------------------------------------------------------------------------------
export const startFlow = () => {
  $('#replay').classList.add('visible');
  tour = tour || new Tour();
  setRedo(null);
  tour.onEnd = () => { state.tourDone = true; go('mission'); };
  tour.start();
};
const replayFromTour = () => {
  state.replayed = true;
  if (tour && tour.active) { stopAudio(); tour.start(); return; }
  clearAll(); setMode(''); setRedo(null);
  state.seen.clear(); state.quiz = null; setScore(0); state.fault = null; resetScreens();
  later(startFlow, 500);
};
// section order + dev skip
const ORDER = ['mission', 'module', 'sun', 'shade', 'fix', 'quiz'];
export function go(name) {
  if (name === 'quiz') { enter('quiz', quiz); return; }
  if (name === 'summary') { if (!state.quiz) state.quiz = { i: 0, score: 0 }; enter('', summary); return; }
  enter(name === 'mission' ? '' : name, () => screens[name]({ prev: prevOf(name), next: nextOf(name) }));
}
const prevOf = n => { const i = ORDER.indexOf(n); return i > 0 ? () => go(ORDER[i - 1]) : null; };
const nextOf = n => { const i = ORDER.indexOf(n); return i < ORDER.length - 1 ? () => go(ORDER[i + 1]) : () => go('summary'); };
const DEV_NEXT = { '': () => go('module'), module: () => go('sun'), sun: () => go('shade'), shade: () => go('fix'), fix: () => go('quiz'), quiz: () => { if (!state.quiz) state.quiz = { i: 0, score: 0 }; go('summary'); } };

// ---- S6 quiz: 5 MCQ (A1 content), hints per option, score -------------------------------------------------------------------------
const QZ = [['q1', 1], ['q2', 1], ['q3', 0], ['q4', 1], ['q5', 2]];
function quiz() {
  if (!state.quiz || state.quiz.i >= QZ.length) state.quiz = { i: 0, score: 0 };
  setScore(state.quiz.score); setNav(() => go('fix'), null); ask(state.quiz.i);
  sc.setMode('site'); sc.view('wide', 1400);
}
function ask(i) {
  if (i >= QZ.length) { go('summary'); return; }
  state.quiz.i = i;
  if (!state.quiz.ui || state.quiz.ui.i !== i) state.quiz.ui = { i };
  const ui = state.quiz.ui, again = ui.order != null;
  setRedo(() => { setNav(() => go('fix'), null); setSteps('quiz'); ask(i); });
  let feedback = false; stopAudio();
  const [q, c] = QZ[i];
  panel(p => {
    p.classList.add('tp');
    E('h3', '', p, t('question') + ' ' + (i + 1) + '/' + QZ.length); E('p', 'qtext', p, t(q));
    feedback = choose(p, t(q + 'o'), c, t(q + 'ok'), t(q + 'no'), firstTry => { if (firstTry) state.quiz.score++; setScore(state.quiz.score); ask(i + 1); },
      { ui, hints: t(q + 'h'), hintKey: () => q + 'h', shuffle: true, explain: ok => q + (ok ? 'ok' : 'no'),
        onAnswer: (n, ok, tries, label, uiPos) => XAPI.answered(tapObj(`quiz_${q}:${n}`, label, uiPos, n), ok, tries) });
  });
  if (!again) xQuestion('quiz_' + q, 'MCQ', 'assessment', i);
  if (!feedback) say(q, t(q));
}
function summary() {
  panel(); banner(); setNav(null, null); setSteps(null); if (state.summaryOff) { state.summaryOff(); setSummaryOff(null); } setRedo(summary);
  state.quiz.i = QZ.length;
  xScreen('score', 'CELEBRATION', 'assessment');
  const total = QZ.length, ok = state.score, bad = total - ok, pct = Math.round(ok / total * 100), stars = Math.round(ok / total * 5);
  const ov = E('div', 'qs-overlay', document.body), card = E('div', 'qs-card', ov);
  card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', t('qzSummary'));
  document.body.classList.add('qs-open');
  const off = () => { ov.remove(); document.body.classList.remove('qs-open'); if (state.redo === summary) setRedo(null); };
  setSummaryOff(off);
  E('h3', '', card, t('qzSummary'));
  const st = E('div', 'qs-stars', card); st.setAttribute('aria-label', stars + ' / 5');
  const starEls = []; for (let s = 0; s < 5; s++) starEls.push(E('span', '', st, '\u2605'));
  starEls.slice(0, stars).forEach((el, i) => later(() => { el.classList.add('on'); burst(el); sfx('tap'); }, 450 + i * 380));
  const row = E('div', 'qs-row', card), ring = E('div', 'qs-ring', row); ring.style.background = 'conic-gradient(var(--accent) ' + pct + '%, var(--track) ' + pct + '% 100%)';
  const inner = E('div', '', ring); E('b', '', inner, pct + '%'); E('small', '', inner, t('qzAccuracy'));
  const stats = E('div', 'qs-stats', row);
  [['#22c55e', '✓', ok, 'qzCorrect'], ['#ef4444', '✗', bad, 'qzIncorrect']].forEach(([col, sym, n, key]) => {
    const d = E('div', '', stats), ic = E('span', '', d, sym); ic.style.cssText = 'border-color:' + col + ';color:' + col;
    const tx = E('div', '', d); E('b', '', tx, String(n).padStart(2, '0')); E('small', '', tx, t(key));
  });
  const go2 = E('button', 'qs-btn', card, t('cont')); go2.type = 'button';
  go2.onclick = () => { stopAudio(); off(); setSummaryOff(null); topicSummary(); };
  sfx('finish'); go2.focus({ preventScroll: true });
}
function burst(star) {
  const b = E('i', 'burst', star); b.setAttribute('aria-hidden', 'true');
  for (let n = 0; n < 9; n++) {
    const a = (n / 9) * Math.PI * 2 + Math.random() * .4, d = 34 + Math.random() * 22;
    const sp = E('b', '', b, '\u2605'); sp.style.setProperty('--x', (Math.cos(a) * d).toFixed(0) + 'px'); sp.style.setProperty('--y', (Math.sin(a) * d).toFixed(0) + 'px');
    sp.style.animationDelay = (Math.random() * .08).toFixed(2) + 's'; sp.style.fontSize = (8 + Math.random() * 6).toFixed(0) + 'px';
  }
  later(() => b.remove(), 1100);
}
const SUM_ICONS = ['▤', '☀', '◐', '⇄', '⌕', '⚠'];
function topicSummary() {
  panel(); banner(); setNav(null, null);
  if (state.summaryOff) { state.summaryOff(); setSummaryOff(null); }
  setRedo(topicSummary);
  if (!state.langSwitch) { xScreen('summary', 'SUMMARY', 'summary'); XAPI.completed(); }
  const ov = E('div', 'qs-overlay', document.body), card = E('div', 'qs-card qs-sum', ov);
  card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', t('sum_title'));
  document.body.classList.add('qs-open');
  const off = () => { ov.remove(); document.body.classList.remove('qs-open'); if (state.redo === topicSummary) setRedo(null); };
  setSummaryOff(off);
  E('h3', '', card, t('sum_title'));
  const list = E('ul', 'qs-recap', card);
  for (let k = 1; k <= 6; k++) { const li = E('li', '', list); E('i', 'sum-ic', li, SUM_ICONS[k - 1]); const tx = E('div', '', li); E('span', '', tx, t('sum_' + k)); }
  const row = E('div', 'qs-actions', card);
  const again = E('button', 'qs-btn qs-btn-ghost', row, t('retakeQuiz')); again.type = 'button';
  again.onclick = () => { stopAudio(); off(); setSummaryOff(null); state.quiz = null; enter('quiz', quiz); };
  const play = E('button', 'qs-btn', row, t('playAgain')); play.type = 'button';
  play.onclick = () => { stopAudio(); off(); setSummaryOff(null); replayFromTour(); };
  play.focus({ preventScroll: true });
  say('sum_vo', t('sum_vo'));
}
