// Playbook shell: loading bar (§13), start screen (§7), guided tour (first launch, §4), theme (§7), full screen (§15).
import { h } from './dom.js';
import { t } from '../i18n.js';
import { icon } from './icons.js';
import { sfx } from '../platform/sfx.js';
import { fsSupported, isFullscreen, enterFullscreen, exitFullscreen, isIOS, onFullscreenChange } from '../platform/fullscreen.js';
import { screen as xScreen } from '../platform/xapi.js';

// ------------------------------------------------------------------ loading bar (never goes backwards)
let loadPct = 0;
export function loadProgress(pct, text) {
  loadPct = Math.max(loadPct, Math.min(100, pct));
  const bar = document.getElementById('loadBar');
  if (bar) bar.style.width = `${Math.max(4, loadPct)}%`;
  document.querySelector('#load .load-track')?.setAttribute('aria-valuenow', String(Math.round(loadPct)));
  if (text) { const el = document.getElementById('loadText'); if (el) el.textContent = text; }
  window.bootPoke?.();
}
export function hideLoader() {
  clearTimeout(window.bootTimer);
  const l = document.getElementById('load');
  if (!l || l.dataset.err) return;
  l.classList.add('h');
  setTimeout(() => l.remove(), 600);
}

// ------------------------------------------------------------------ theme
export const getTheme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
export function setTheme(th) {
  document.documentElement.dataset.theme = th;
  try { localStorage.setItem('pvlab-theme', th); } catch (e) { /* private mode */ }
  for (const img of document.querySelectorAll('img[data-logo]')) img.src = logoSrc();
  document.dispatchEvent(new CustomEvent('pvlab:theme', { detail: th }));
}
export const logoSrc = () => `./assets/img/ConveGenius-logo-${getTheme() === 'light' ? 'light' : 'dark'}.webp`;

// ------------------------------------------------------------------ full screen (button + iPhone tip)
export function toggleFullscreen() {
  if (isFullscreen()) { exitFullscreen(); return; }
  if (fsSupported()) { enterFullscreen(); return; }
  if (isIOS()) {
    let tip = document.getElementById('tip');
    if (!tip) { tip = h('div', { id: 'tip', role: 'status' }); document.body.append(tip); }
    tip.textContent = t('shell.fsTip');
    clearTimeout(tip._t);
    tip._t = setTimeout(() => tip.remove(), 6000);
  }
}
export { isFullscreen, onFullscreenChange };

// ------------------------------------------------------------------ start screen
export function showStartScreen({ onStart, onLang, lang }) {
  const root = h('div', { class: 'ss-overlay', id: 'start' });
  const themeBtn = h('button', { class: 'ss-theme', type: 'button' });
  const syncTheme = () => { themeBtn.replaceChildren(icon(getTheme() === 'dark' ? 'moon' : 'sun')); themeBtn.setAttribute('aria-label', t('shell.theme')); themeBtn.title = t('shell.theme'); };
  themeBtn.onclick = () => { setTheme(getTheme() === 'dark' ? 'light' : 'dark'); syncTheme(); };
  const title = h('h1', { class: 'ss-title' });
  const tag = h('p', { class: 'ss-tag' });
  const start = h('button', { class: 'ss-start', type: 'button' });
  const langs = h('div', { class: 'ss-langs', role: 'group', 'aria-label': 'Language' });
  const refresh = (l) => {
    title.textContent = t('app.title');
    tag.textContent = t('shell.tagline');
    start.textContent = t('shell.start');
    langs.replaceChildren(...[['en', 'English'], ['gu', 'ગુજરાતી']].map(([code, name]) => h('button', { type: 'button', class: code === l ? 'on' : '', 'aria-pressed': String(code === l), onclick: () => { onLang(code); refresh(code); } }, name)));
    syncTheme();
  };
  const card = h('main', { class: 'ss-card', tabindex: '-1' },
    h('div', { class: 'ss-logo' }, h('img', { src: logoSrc(), alt: 'ConveGenius.AI', 'data-logo': '', draggable: 'false' })),
    title, tag, langs, h('div', {}, start));
  start.onclick = () => {
    if (matchMedia('(pointer: coarse)').matches && fsSupported() && !isFullscreen()) enterFullscreen();
    sfx('tap');
    root.classList.add('out');
    setTimeout(() => root.remove(), 260);
    onStart();
  };
  root.append(themeBtn, card);
  document.body.append(root);
  refresh(lang);
  card.focus({ preventScroll: true });
}

// ------------------------------------------------------------------ guided tour (first launch; spotlight + tooltip)
const CTRL = [['rotate', 'ctrl.rotate'], ['tap', 'ctrl.tap'], ['zoom', 'ctrl.zoom']];
const ctrlRow = (dev, title, subs) => h('div', { class: 'ctrl-row' }, h('h4', {}, t(title)), h('div', { class: 'ctrl-grid' },
  CTRL.map(([k, cap], i) => h('div', {}, h('img', { src: `./assets/img/controls/${dev}-${k}.webp`, alt: '' }), h('b', {}, t(cap)), h('i', {}, t(subs[i]))))));
const gestures = () => h('div', { class: 'controls' },
  ctrlRow('mouse', 'ctrl.mouse', ['ctrl.mouseRotate', 'ctrl.mouseTap', 'ctrl.mouseZoom']),
  ctrlRow('touch', 'ctrl.touch', ['ctrl.touchRotate', 'ctrl.touchTap', 'ctrl.touchZoom']));

const STEPS = [
  { target: null, title: 'tour.welcome', body: 'tour.welcomeB' },
  { target: '#stage', full: true, title: 'tour.explore', html: gestures },
  { target: '#panel', title: 'tour.panel', body: 'tour.panelB' },
  { target: '#side', title: 'tour.side', body: 'tour.sideB' },
  { target: '#bl', title: 'tour.dock', body: 'tour.dockB' },
  { target: '#views', title: 'tour.views', body: 'tour.viewsB' },
  { target: '#langb', title: 'tour.lang', body: 'tour.langB' },
  { target: '#fsb', title: 'tour.fs', body: 'tour.fsB' },
];

export class Tour {
  constructor({ speak } = {}) {
    this.overlay = document.getElementById('tourOverlay');
    this.spotlight = document.getElementById('tourSpotlight');
    this.tooltip = document.getElementById('tourTooltip');
    this.progressEl = document.getElementById('tourProgress');
    this.titleEl = document.getElementById('tourTitle');
    this.bodyEl = document.getElementById('tourBody');
    this.backBtn = document.getElementById('tourBackBtn');
    this.nextBtn = document.getElementById('tourNextBtn');
    this.skipBtn = document.getElementById('tourSkipBtn');
    this.speak = speak || (() => {});
    this.index = 0;
    this.active = false;
    this.onEnd = null;
    this.backBtn.onclick = () => this.prev();
    this.nextBtn.onclick = () => { sfx('tap'); this.next(); };
    this.skipBtn.onclick = () => this.end();
    let rt;
    addEventListener('resize', () => { if (this.active) { clearTimeout(rt); rt = setTimeout(() => this.render(), 50); } });
    addEventListener('keydown', (e) => { if (this.active && e.key === 'Escape') this.end(); });
  }

  static seen() { try { return localStorage.getItem('pvlab-tour') === '1'; } catch (e) { return false; } }

  start(onEnd) {
    xScreen('tour', 'TOUR', 'tutorial');
    this.onEnd = onEnd;
    this.index = 0;
    this.spoken = -1;
    this.active = true;
    this.overlay.hidden = false;
    this.render();
  }

  end() {
    if (!this.active) return;
    this.active = false;
    this.overlay.hidden = true;
    try { localStorage.setItem('pvlab-tour', '1'); } catch (e) { /* ignore */ }
    const cb = this.onEnd;
    this.onEnd = null;
    cb?.();
  }

  next() { if (this.index >= STEPS.length - 1) { this.end(); return; } this.index++; this.render(1); }
  prev() { if (this.index === 0) return; this.index--; this.render(-1); }

  render(dir = 1) {
    const step = STEPS[this.index];
    const el = step.target && document.querySelector(step.target);
    if (step.target && (!el || !el.getClientRects().length)) { // target not on screen: skip in the direction of travel
      const n = this.index + dir;
      if (n < 0 || n >= STEPS.length) { this.end(); return; }
      this.index = n;
      this.render(dir);
      return;
    }
    this.progressEl.textContent = `${this.index + 1} / ${STEPS.length}`;
    this.titleEl.textContent = t(step.title);
    if (step.html) this.bodyEl.replaceChildren(step.html()); else this.bodyEl.textContent = t(step.body);
    if (this.spoken !== this.index) { this.spoken = this.index; this.speak(`${t(step.title)}. ${step.body ? t(step.body) : ''}`); }
    this.tooltip.classList.toggle('wide', !!step.html);
    this.backBtn.style.visibility = this.index === 0 ? 'hidden' : 'visible';
    this.backBtn.textContent = t('tour.back');
    this.nextBtn.textContent = this.index === STEPS.length - 1 ? t('tour.done') : t('tour.next');
    this.skipBtn.textContent = t('tour.skip');
    this.skipBtn.style.visibility = this.index === STEPS.length - 1 ? 'hidden' : 'visible';
    if (el && !step.full) {
      this._spot(el);
      this._near(el.getBoundingClientRect());
    } else if (el) {
      Object.assign(this.spotlight.style, { opacity: '1', top: '8px', left: '8px', width: 'calc(100% - 16px)', height: 'calc(100% - 16px)', borderRadius: '16px' });
      this._center();
    } else {
      this.spotlight.style.opacity = '0';
      this._center();
    }
    this.nextBtn.focus({ preventScroll: true });
  }

  _spot(el) {
    const r = el.getBoundingClientRect();
    const row = el.closest('#tl');
    const pad = row ? 3 : 8;
    const br = getComputedStyle(el).borderRadius;
    Object.assign(this.spotlight.style, {
      opacity: '1', top: `${r.top - pad}px`, left: `${r.left - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`,
      borderRadius: br.includes('%') ? br : `${Math.max(parseFloat(br) || 12, 10) + pad}px`,
    });
  }

  _near(rect) {
    this.tooltip.style.transform = 'none';
    const tw = this.tooltip.offsetWidth || 300, th = this.tooltip.offsetHeight || 180, m = 16;
    let top = rect.bottom + m, left = rect.left;
    if (top + th > innerHeight - m) top = rect.top - th - m;
    if (top < m) { // beside the target instead (tall columns)
      top = Math.max(m, Math.min(innerHeight - th - m, rect.top));
      left = rect.right + m + tw < innerWidth ? rect.right + m : rect.left - tw - m;
    }
    left = Math.max(m, Math.min(innerWidth - tw - m, left));
    this.tooltip.style.top = `${top}px`;
    this.tooltip.style.left = `${left}px`;
  }

  _center() { Object.assign(this.tooltip.style, { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }); }
}
