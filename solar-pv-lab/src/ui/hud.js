// HUD in the 3D Simulation Playbook layout (§7–8):
//   identity (logo + step title) top-left · icon toolbar top-right (language, theme, full screen, reset)
//   task card (#panel: title, one short instruction, tasks, selected-object detail, check for understanding) left
//   live readings + the scene's own controls (#side) right · dock (#bl: Previous · stepper · Next) bottom-left
//   Kept deliberately clean (brief: minimal text; playbook: no settings): no banner, captions, view bar or settings.
//   The camera is guided per scene; X-ray / thermal toggles appear only in the scenes that use them.
import { narrationId } from '../narration.js';
import { h, clear } from './dom.js';
import { t, tb, fmt, setLang } from '../i18n.js';
import { WIDGETS } from './widgets.js';
import { icon } from './icons.js';
import { getTheme, setTheme, toggleFullscreen, isFullscreen, onFullscreenChange, logoSrc } from './shell.js';
import { CFUS, computeReport, level, cfuDone } from '../cfu.js';
import { sfx, setSoundEnabled } from '../platform/sfx.js';
import { XAPI, screen as xScreen } from '../platform/xapi.js';

const PHASES = ['install', 'explore', 'experiment', 'configure', 'diagnose', 'assess'];
const DX = { cloud: 'environment_cloud', tankShade: 'partial_shading', dust: 'soiling', openString: 'open_string', highTemp: 'high_temperature', inverter: 'inverter_unavailable', hotspot: 'hotspot', orientation: 'poor_orientation' };

export class Hud {
  constructor(ctx, root) {
    this.ctx = ctx;
    ctx.ui = this;
    this.root = root;
    this.widgets = [];
    this._captionTimer = null;
    this._build();
    onFullscreenChange(() => this._renderTop());
    document.addEventListener('pvlab:theme', (e) => { this._renderTop(); this.ctx.world?.setTheme(e.detail !== 'light'); });
  }

  get app() { return this.ctx.app; }

  _build() {
    this.identity = h('header', { id: 'identity' });
    this.tl = h('div', { id: 'tl', role: 'toolbar', 'aria-label': 'Settings' });
    this.panel = h('section', { id: 'panel', class: 'glass', 'aria-label': 'Task' });
    this.side = h('aside', { id: 'side', 'aria-label': 'Measurements and controls' });
    this.dock = h('nav', { id: 'bl', class: 'glass', 'aria-label': 'Step navigation' });
    this.toastEl = h('div', { class: 'toast', 'aria-live': 'assertive', role: 'alert', hidden: true });
    this.sr = h('div', { class: 'sr-only', 'aria-live': 'polite' });
    this.swEl = h('aside', { class: 'drawer glass', 'aria-label': 'Swiftee assistant', hidden: true });
    this.repEl = h('div', { class: 'qs-overlay', role: 'dialog', 'aria-modal': 'true', hidden: true });
    this.endEl = h('div', { class: 'qs-overlay', role: 'dialog', 'aria-modal': 'true', hidden: true });
    this.legendEl = h('div', { class: 'legend glass', hidden: true });
    this.root.append(this.identity, this.tl, this.panel, this.side, this.dock, this.toastEl, this.sr,
      this.legendEl, this.swEl, this.repEl, this.endEl);
  }

  // ------------------------------------------------------------------------------- full render
  renderAll() {
    document.documentElement.lang = this.app.state.lang;
    this._renderTop();
    this.renderScene();
    this._renderSwiftee(true);
    this.ctx.world.setLabelText(t);
    const rot = document.getElementById('rotateTitle');
    if (rot) rot.textContent = t('shell.rotate');
  }

  renderScene() {
    this.ctx.narrator?.reset(); // a scene (re)entered or re-rendered in another language speaks its line again
    this._renderPanel();
    this._renderSide();
    this._renderDock();
    this.update();
  }

  _renderTop() {
    const st = this.app.state;
    const demo = st.mode === 'demo';
    this.titleEl = h('h1', {});
    clear(this.identity).append(
      h('img', { src: logoSrc(), alt: 'ConveGenius.AI', 'data-logo': '' }),
      h('div', { class: 'id-text' }, h('small', {}, demo ? `${t('app.title')} · ${t('demo.badge')}` : t('app.title')), this.titleEl));
    const btn = (id, ic, label, onclick, extra = {}) => h('button', { id, class: 'icon-btn', type: 'button', title: label, 'aria-label': label, onclick: () => { sfx('tap'); onclick(); }, ...extra }, icon(ic));
    const langBtn = h('button', { id: 'langb', class: 'icon-btn pill', type: 'button', title: t('btn.langAria'), 'aria-label': t('btn.langAria'), onclick: () => { sfx('tap'); this.switchLang(); } }, icon('globe'), st.lang === 'en' ? 'ગુ' : 'EN');
    clear(this.tl).append(
      langBtn,
      btn('narb', this.ctx.narrator?.on === false ? 'mute' : 'volume', t('btn.narration'), () => { const n = this.ctx.narrator; if (!n) return; n.setOn(!n.on); this._renderTop(); this.update(); }, { 'aria-pressed': String(this.ctx.narrator?.on !== false) }),
      btn('themeb', getTheme() === 'dark' ? 'moon' : 'sun', t('shell.theme'), () => setTheme(getTheme() === 'dark' ? 'light' : 'dark')),
      btn('fsb', isFullscreen() ? 'shrink' : 'expand', t('shell.fullscreen'), () => toggleFullscreen()),
      btn('replayb', 'replay', demo ? t('btn.restart') : t('shell.replay'), () => (demo ? this.ctx.story.restartDemo() : this.ctx.story.replay())),
    );
    if (this.titleEl && this.ctx.story?.scene) this._setTitle();
  }

  _setTitle() {
    const st = this.app.state;
    const story = this.ctx.story;
    this.titleEl.textContent = st.mode === 'demo' ? t(`demo.t${st.sceneIdx}`) : t(`${story.scene.id}.title`);
  }

  _renderPanel() {
    const st = this.app.state;
    const story = this.ctx.story;
    const sc = story.scene;
    const demo = st.mode === 'demo';
    const idx = st.sceneIdx;
    this.instrEl = h('p', { class: 'instr' });
    this.tasksEl = h('ul', { class: 'tasks' });
    this.detailEl = h('div', {});
    this.cfuEl = h('div', {});
    this.actionsEl = h('div', { class: 'actions' });
    this.actionBtn = sc.action ? h('button', { class: 'btn', type: 'button', onclick: () => { sfx('tap'); sc.action.run(this.ctx); } }, t(sc.action.label)) : null;
    if (this.actionBtn) this.actionsEl.append(this.actionBtn);
    // the step title lives in the header; the card starts with the phase and goes straight to what to do (minimal text)
    const eyebrow = h('div', { class: 'eyebrow' }, h('span', {}, demo ? t('demo.step', { n: idx + 1, total: story.list.length }) : t(`phase.${sc.phase}`)));
    clear(this.panel).append(eyebrow, this.instrEl, this.tasksEl, this.detailEl, this.cfuEl, this.actionsEl);
    this.panel.scrollTop = 0;
    this.panel.style.animation = 'none';
    void this.panel.offsetWidth;
    this.panel.style.animation = '';
    this._cfuKey = null;
    this._infoKey = null;
  }

  _renderSide() {
    const sc = this.ctx.story.scene;
    this.widgets = (sc.controls || []).map((id) => {
      const w = WIDGETS[id](this.ctx);
      w.id = id;
      return w;
    });
    clear(this.side).append(...this.widgets.map((w) => w.el));
    this.side.scrollTop = 0;
  }

  _renderDock() {
    const st = this.app.state;
    const story = this.ctx.story;
    const demo = st.mode === 'demo';
    const n = demo ? story.list.length : PHASES.length;
    this.stepDots = Array.from({ length: n }, () => h('i', {}));
    this.stepLabel = h('span', { id: 'stepLabel' });
    this.prevBtn = h('button', { id: 'prev', class: 'nav-btn', type: 'button', onclick: () => { sfx('tap'); story.back(); } }, t('shell.prev'));
    this.nextBtn = h('button', { id: 'next', class: 'nav-btn', type: 'button', onclick: () => { sfx('tap'); story.next(); } });
    this.stepsEl = h('div', { id: 'steps', role: 'progressbar', 'aria-valuemin': '1', 'aria-valuemax': String(n) }, this.stepDots);
    clear(this.dock).append(this.prevBtn, this.stepsEl, this.stepLabel, this.nextBtn);
  }

  // ------------------------------------------------------------------------------- per-state update
  update() {
    const app = this.app;
    const st = app.state;
    const story = this.ctx.story;
    const sc = story.scene;
    if (!this.nextBtn) return;
    for (const w of this.widgets) w.update?.(app);
    if (!this._hintQ) { this._hintQ = true; requestAnimationFrame(() => { this._hintQ = false; this._sideHint(); }); }
    const demo = st.mode === 'demo';
    const idx = st.sceneIdx;

    this._setTitle();
    const ins = typeof sc.instr === 'function' ? sc.instr(app) : { key: sc.instr || `${sc.id}.instr` };
    const instrText = tb(ins.key, ins.vars);
    if (this.instrEl.textContent !== instrText) this.instrEl.textContent = instrText;
    // recorded narration of the instruction (only once the lesson has started: not behind the start screen or tour)
    const nar = this.ctx.narrator;
    if (nar && this.ctx.started && !this.ctx.tour?.active) {
      if (st.endScreen) nar.stop();
      else nar.play(narrationId(ins.key, ins.vars), st.lang);
    }
    const tasks = sc.tasks?.(app) || [];
    clear(this.tasksEl).append(...tasks.map((tk) => h('li', { class: tk.done ? 'done' : '' }, t(tk.label, tk.vars), tk.total ? h('small', {}, ` · ${t('task.progress', { n: tk.n, total: tk.total })}`) : '')));
    // a single task that just repeats the action button adds text, not information
    this.tasksEl.hidden = !tasks.length || sc.hideTasks || (tasks.length === 1 && sc.action && tasks[0].label === sc.action.label);

    // dock: stepper + Next
    const cur = demo ? idx : PHASES.indexOf(sc.phase);
    this.stepDots.forEach((d, i) => { d.className = i === cur ? 'on' : i < cur ? 'done' : ''; });
    this.stepsEl.setAttribute('aria-valuenow', String(cur + 1));
    this.stepLabel.textContent = t('shell.step', { n: idx + 1, total: story.list.length });
    this.prevBtn.hidden = idx === 0;
    const pendingCfu = (sc.cfus || []).filter((id) => !cfuDone(st.progress.cfu[id]));
    const showCheck = !st.cfuOpen && pendingCfu.length > 0 && story.tasksDone();
    this.nextBtn.textContent = demo && sc.last ? t('btn.restart') : showCheck ? t('btn.check') : sc.last ? t('shell.finish') : t('shell.next');
    this.nextBtn.disabled = !story.canContinue();
    if (this.actionBtn) this.actionBtn.hidden = !!st.cfuOpen;

    this._renderCfu();
    // an ordering question must not sit next to the answer (the numbered level buttons): hide the side panel meanwhile
    const ordering = !!(st.cfuOpen && CFUS[st.cfuOpen.id]?.type === 'order');
    this.side.style.display = ordering ? 'none' : '';
    this._renderInfo();
    this._sideHint();
    this._updateTop();
    this._renderSwiftee(false);
    this._updateLegend();
    this._renderReport();
    this._renderEnd();
    document.documentElement.dataset.motion = st.reducedMotion ? 'reduced' : '';
    setSoundEnabled(st.sound !== false);
  }

  _updateTop() {
    const st = this.app.state;
    this.tl.querySelector('#swb')?.classList.toggle('on', !!st.swifteeOpen);
  }

  /** Fade the bottom edge of the right column while more controls are below (small screens). */
  _sideHint() {
    const s = this.side;
    if (!this.sideMore) {
      this.sideMore = h('button', { id: 'sideMore', type: 'button', hidden: true, onclick: () => s.scrollBy({ top: s.clientHeight * 0.7, behavior: 'smooth' }) });
      s.after(this.sideMore);
    }
    this.sideMore.textContent = t('side.more');
    this.sideMore.hidden = s.scrollHeight - s.clientHeight - s.scrollTop <= 12 || s.hidden;
    if (!this._sideBound) { this._sideBound = true; s.addEventListener('scroll', () => this._sideHint(), { passive: true }); window.addEventListener('resize', () => this._sideHint()); }
  }

  _updateLegend() {
    const st = this.app.state;
    const k = st.overlays.thermal ? 'thermal' : st.overlays.xray ? 'xray' : '';
    if (k === this._legendKey) return;
    this._legendKey = k;
    this.legendEl.hidden = !k;
    if (k === 'thermal') {
      this.legendEl.replaceChildren(h('div', { class: 'legend-bar' }), h('div', { class: 'legend-lbl' }, h('span', {}, `${fmt(15)} °C`), h('span', {}, `${fmt(85)} °C`)), h('small', {}, t('c.thermalLegend')));
    } else if (k === 'xray') {
      this.legendEl.replaceChildren(h('div', { class: 'sw3' }, h('i', { style: { background: '#5b8fd6' } }), '1', h('i', { style: { background: '#4fb3a3' } }), '2', h('i', { style: { background: '#c9a54a' } }), '3', h('i', { style: { background: '#ff9a2e' } }), t('misc.bypass')), h('small', {}, t('c.xrayLegend')));
    }
  }

  // ------------------------------------------------------------------------------- check for understanding
  _renderCfu() {
    const st = this.app.state;
    const open = st.cfuOpen;
    const rec = open ? st.progress.cfu[open.id] : null;
    const key = open ? JSON.stringify(open) + st.lang + JSON.stringify(rec || {}) : null;
    if (key === this._cfuKey) return;
    this._cfuKey = key;
    clear(this.cfuEl);
    if (!open) return;
    const def = CFUS[open.id];
    const story = this.ctx.story;
    const done = cfuDone(rec);
    const revealed = !!rec?.revealed && !rec?.correct;
    const wrong = open.wrong || [];
    const body = [];
    if (def.type === 'choice' || def.type === 'pick') {
      const opts = def.type === 'choice' ? (open.shuffled || def.options) : def.list;
      if (def.type === 'pick') body.push(h('p', { class: 'cfu-note' }, t('cfu.pickHint')));
      body.push(...opts.map((o) => {
        const isRight = def.type === 'choice' ? o === def.correct : def.correct(o);
        const cls = (done && isRight) ? 'ok' : wrong.includes(o) ? 'no' : '';
        const [kind, name] = o.split(':');
        const label = def.type === 'pick' ? t(kind === 'layer' ? `layer.${name}` : `comp.${name}`) : t(o);
        return h('button', { class: `opt ${cls}`, type: 'button', disabled: done || wrong.includes(o), onclick: () => story.answerCfu(o) }, h('span', { class: 'opt-t' }, label));
      }));
    } else if (def.type === 'order') {
      const chosen = done ? def.items : (open.order || []);
      const remaining = (open.shuffled || def.items).filter((i) => !chosen.includes(i));
      body.push(h('p', { class: 'cfu-note' }, t('cfu.03.tap')));
      body.push(h('div', { class: 'order' },
        h('div', { class: 'slots' }, def.items.map((_, i) => h('div', { class: `slot ${chosen[i] ? 'filled' : ''}` }, chosen[i] ? [thumb(chosen[i]), t(chosen[i])] : String(i + 1)))),
        h('div', { class: 'chips' }, remaining.map((it) => h('button', { class: 'chip', type: 'button', disabled: done, onclick: () => {
          sfx('tap');
          const next = [...chosen, it];
          if (next.length === def.items.length) story.answerCfu(next);
          else this.app.set({ cfuOpen: { ...open, order: next, feedback: null } });
        } }, t(it))))));
    } else if (def.type === 'numeric') {
      const inp = h('input', { type: 'number', inputmode: 'numeric', 'aria-label': t('cfu.numeric'), placeholder: t('cfu.numeric'), disabled: done, value: revealed ? String(def.answer) : null });
      body.push(h('form', { class: 'num-row', onsubmit: (e) => { e.preventDefault(); story.answerCfu(inp.value); } }, inp, h('button', { class: 'btn', type: 'submit', disabled: done }, t('btn.submit'))));
    } else if (def.type === 'task') {
      body.push(h('p', { class: 'cfu-note' }, t(def.note)));
      body.push(h('button', { class: 'btn', type: 'button', disabled: done, onclick: () => story.answerCfu() }, t('btn.submit')));
    }
    let fb = null;
    if (open.feedback) {
      const f = open.feedback;
      if (f.kind === 'ok') fb = h('p', { class: 'fb ok' }, h('b', {}, `${t('cfu.correct')} `), t(f.key));
      else if (f.kind === 'reveal') fb = h('p', { class: `fb ${def.critical ? 'critical' : 'no'}` }, h('b', {}, `${t('cfu.answerIs')} `), t(f.key), def.critical ? h('span', { class: 'muted' }, ` ${t('cfu.remediate')}`) : null);
      else fb = h('p', { class: 'fb hint' }, h('b', {}, `${t('cfu.notQuite')} `), t(f.key), f.retry === false ? null : h('span', { class: 'muted' }, ` ${t('cfu.tryAgain')}.`));
    }
    this.cfuEl.append(h('div', { class: `cfu-card ${done && (def.type === 'choice' || def.type === 'pick') ? 'answered' : ''}` },
      h('div', { class: 'cfu-tag' }, t('cfu.title'), def.critical ? h('span', { class: 'crit' }, t('sum.safety')) : null),
      h('p', { class: 'cfu-q' }, tb(def.q)), ...body, fb));
    if (done) setTimeout(() => this.nextBtn?.focus({ preventScroll: true }), 50);
    requestAnimationFrame(() => { this.panel.scrollTop = this.panel.scrollHeight; });
  }

  // ------------------------------------------------------------------------------- selected-object detail (inside the task card)
  _renderInfo() {
    const st = this.app.state;
    const info = st.info;
    const key = info ? JSON.stringify(info) + st.lang : null;
    if (key === this._infoKey) return;
    this._infoKey = key;
    clear(this.detailEl);
    if (!info) return;
    this.detailEl.append(h('div', { class: 'detail' },
      h('button', { class: 'x', type: 'button', 'aria-label': t('btn.close'), onclick: () => this.app.set({ info: null }) }, icon('close')),
      h('h4', {}, t(info.title)),
      h('p', {}, tb(info.body)),
      info.note ? h('p', { class: 'note' }, t(info.note)) : null));
  }

  // ------------------------------------------------------------------------------- Swiftee drawer
  _renderSwiftee(force) {
    const st = this.app.state;
    this.swEl.hidden = !st.swifteeOpen;
    if (!st.swifteeOpen && !force) return;
    if (!this._swBuilt || force) {
      this._swBuilt = true;
      this.swMsgs = h('div', { class: 'sw-msgs', role: 'log', 'aria-live': 'polite' });
      const input = h('input', { type: 'text', placeholder: t('sw.placeholder'), 'aria-label': t('sw.placeholder') });
      const chips = ['sw.chip.solar', 'sw.chip.series', 'sw.chip.clouds', 'sw.chip.how', 'sw.chip.shade', 'sw.chip.question', 'sw.chip.trouble', 'sw.chip.reading', 'sw.chip.challenge']
        .map((k) => h('button', { class: 'chip small', type: 'button', onclick: () => this.ctx.swiftee.ask(t(k)) }, t(k)));
      clear(this.swEl).append(
        h('div', { class: 'drawer-head' }, h('b', {}, t('sw.title')), h('button', { class: 'x', type: 'button', 'aria-label': t('btn.close'), onclick: () => this.app.set({ swifteeOpen: false }) }, icon('close'))),
        h('p', { class: 'muted small' }, t('sw.offline')),
        this.swMsgs,
        h('div', { class: 'chips sw-chips' }, chips),
        h('form', { class: 'sw-form', onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) { this.ctx.swiftee.ask(input.value.trim()); input.value = ''; } } }, input, h('button', { class: 'btn small', type: 'submit' }, t('btn.send'))),
      );
      this._swCount = -1;
    }
    const msgs = st.messages.length ? st.messages : [{ from: 'swiftee', text: t('sw.hello') }];
    if (msgs.length !== this._swCount) {
      this._swCount = msgs.length;
      this.swMsgs.replaceChildren(...msgs.map((m) => h('div', { class: `msg ${m.from}` }, m.text)));
      this.swMsgs.scrollTop = this.swMsgs.scrollHeight;
    }
  }

  // ------------------------------------------------------------------------------- trainer report
  _renderReport() {
    const st = this.app.state;
    this.repEl.hidden = !st.reportOpen;
    if (!st.reportOpen) { this._repKey = null; return; }
    const key = st.lang + JSON.stringify(st.progress.cfu) + JSON.stringify(st.missionResult || {}) + JSON.stringify(st.mission || {});
    if (key === this._repKey) return;
    this._repKey = key;
    const app = this.app;
    if (st.mission && st.mission.stage === 'done') {
      const k = st.mission.kind === 'assessment' ? 'assessmentResult' : 'missionResult';
      if (!st[k] || st[k] !== st.mission) app.state = { ...app.state, [k]: st.mission };
    }
    const rep = computeReport(app);
    const pct = (v) => `${fmt(v * 100)}%`;
    const rows = rep.rows.map((r) => h('tr', {}, h('td', {}, t(`rep.${r.key}`)), h('td', {}, `${r.weight}%`), h('td', {}, pct(r.score)), h('td', {}, t(`rep.level.${level(r.score)}`))));
    const outLines = rep.missions.filter((m) => m.after).map((m) => h('li', {}, t('rep.output', { b: fmt(m.before.dc), a: fmt(m.after.dc), e: fmt(m.after.expected) })));
    const dxList = rep.missions.flatMap((m) => m.faults.filter((f) => f.diagnosed).map((f) => h('li', {}, t(`dx.${DX[f.id]}`))));
    const practice = rep.practice.length ? rep.practice.map((k) => t(`rep.${k}`)).join(', ') : t('rep.none');
    clear(this.repEl).append(h('div', { class: 'qs-card wide' },
      h('button', { class: 'x', type: 'button', 'aria-label': t('btn.close'), onclick: () => this.app.set({ reportOpen: false }) }, icon('close')),
      h('h3', {}, t('rep.title')),
      rep.safetyFlag ? h('p', { class: 'fb critical' }, t('rep.safetyFlag')) : null,
      h('table', { class: 'tbl rubric' }, h('thead', {}, h('tr', {}, h('th', {}, t('rep.competency')), h('th', {}, t('rep.weight')), h('th', {}, t('rep.score')), h('th', {}, ''))), h('tbody', {}, rows),
        h('tfoot', {}, h('tr', {}, h('th', {}, t('rep.total')), h('th', {}, '100%'), h('th', {}, `${fmt(rep.total)}%`), h('th', {}, t(`rep.level.${level(rep.total / 100)}`))))),
      h('p', { class: 'muted small' }, t('rep.stats', { f: rep.firstTry, n: rep.cfuCount, h: rep.hints, e: rep.evidence })),
      outLines.length ? h('ul', {}, outLines) : null,
      h('h4', {}, t('rep.diagnosed')), h('ul', {}, dxList.length ? dxList : h('li', { class: 'muted' }, t('misc.none'))),
      h('h4', {}, t('rep.practice')), h('p', { class: 'small' }, practice),
      h('h4', {}, t('rep.followup')), h('p', { class: 'small' }, rep.practice.length ? t('rep.followupText', { list: practice }) : t('rep.none')),
      h('div', { class: 'qs-actions' }, h('button', { class: 'qs-btn-ghost', type: 'button', onclick: () => window.print() }, icon('print'), t('btn.print'))),
    ));
  }

  // ------------------------------------------------------------------------------- end screens: score → what you learned
  _renderEnd() {
    const st = this.app.state;
    const which = st.endScreen || null;
    this.endEl.hidden = !which;
    if (!which) { this._endKey = null; return; }
    const key = which + st.lang;
    if (key === this._endKey) return;
    this._endKey = key;
    const app = this.app;
    const story = this.ctx.story;
    if (which === 'score') {
      const total = Object.keys(CFUS).length;
      const recs = Object.keys(CFUS).map((id) => st.progress.cfu[id]).filter(Boolean);
      const first = recs.filter((r) => r.correct && r.firstTry).length;
      const later = recs.filter((r) => !(r.correct && r.firstTry)).length;
      const rep = computeReport(app);
      const stars = rep.total >= 85 ? 3 : rep.total >= 60 ? 2 : rep.total >= 30 ? 1 : 0;
      const ratio = total ? first / total : 0;
      const starEls = [0, 1, 2].map(() => h('span', {}, '\u2605'));
      const ring = h('div', { class: 'qs-ring', style: { background: `conic-gradient(var(--ok) ${ratio * 360}deg, var(--track) 0)` } },
        h('div', {}, h('b', {}, `${Math.round(ratio * 100)}%`), h('small', {}, t('score.firstTry'))));
      clear(this.endEl).append(h('div', { class: 'qs-card' },
        h('h3', {}, t('score.title')),
        h('div', { class: 'qs-stars', 'aria-label': `${stars} / 3` }, starEls),
        h('div', { class: 'qs-row' }, ring, h('div', { class: 'qs-stats' },
          h('div', {}, h('span', { style: { color: 'var(--ok)' } }, '\u2713'), h('div', {}, h('b', {}, String(first)), h('small', {}, t('score.correct')))),
          h('div', {}, h('span', { style: { color: 'var(--warn)' } }, '!'), h('div', {}, h('b', {}, String(later)), h('small', {}, t('score.retried')))))),
        h('div', { class: 'qs-actions' }, h('button', { class: 'qs-btn', type: 'button', onclick: () => { sfx('tap'); app.set({ endScreen: 'summary' }); } }, t('score.continue')))));
      starEls.slice(0, stars).forEach((el, i) => setTimeout(() => { el.classList.add('on'); burst(el); sfx('tap'); }, 450 + i * 380));
      sfx('finish');
      xScreen('score', 'SCORE', 'end');
    } else {
      const rows = ['safety', 'install', 'parts', 'wiring', 'sun', 'shade', 'faults'].map((k) => h('li', {}, h('b', {}, t(`sum.${k}`)), h('span', {}, t(`sum.${k}B`))));
      clear(this.endEl).append(h('div', { class: 'qs-card' },
        h('h3', {}, t('sum.title')),
        h('p', { class: 'qs-topic-summary' }, t('sum.lead')),
        h('ul', { class: 'qs-recap' }, rows),
        h('div', { class: 'qs-actions' },
          h('button', { class: 'qs-btn-ghost', type: 'button', onclick: () => { app.set({ endScreen: null }); story.go(story.list.length - 1); } }, t('sum.retake')),
          h('button', { class: 'qs-btn', type: 'button', onclick: () => { app.set({ endScreen: null }); story.playAgain(); } }, t('sum.again')),
          h('button', { class: 'qs-btn-ghost', type: 'button', onclick: () => app.set({ endScreen: null, reportOpen: true }) }, t('sum.report')))));
      xScreen('summary', 'SUMMARY', 'end');
      if (!this._completedSent) { this._completedSent = true; XAPI.completed(); }
      this.ctx.swiftee.speakIfVoice(`${t('sum.title')}. ${t('sum.lead')}`);
    }
  }

  // ------------------------------------------------------------------------------- misc
  switchLang(l) {
    l = l || (this.app.state.lang === 'en' ? 'gu' : 'en');
    setLang(l);
    this.app.set({ lang: l });
    this._endKey = null;
    this._repKey = null;
    this._legendKey = null;
    this.renderAll();
  }

  /** No on-screen captions (minimal text); the line still goes to screen readers. */
  caption(text) { this.announce(text); }

  toast(key, kind = 'ok', params, ms = 4200) {
    this.toastEl.hidden = false;
    this.toastEl.className = `toast ${kind}`;
    this.toastEl.textContent = t(key, params);
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { this.toastEl.hidden = true; }, ms);
  }
  hideToast() { clearTimeout(this._toastT); this.toastEl.hidden = true; }

  announce(text) { this.sr.textContent = text; }

  tick(app) { for (const w of this.widgets) w.tick?.(app); }
}

function burst(star) {
  const b = h('i', { class: 'burst' });
  for (let n = 0; n < 9; n++) {
    const a = (n / 9) * Math.PI * 2 + Math.random() * 0.4, d = 34 + Math.random() * 22;
    const sp = h('b', {}, '\u2605');
    sp.style.setProperty('--x', `${(Math.cos(a) * d).toFixed(0)}px`);
    sp.style.setProperty('--y', `${(Math.sin(a) * d).toFixed(0)}px`);
    b.append(sp);
  }
  star.append(b);
  setTimeout(() => b.remove(), 1100);
}

function thumb(key) {
  // small inline SVG thumbnails for the hierarchy CFU
  const n = { 'h.cell': [1, 1], 'h.module': [3, 4], 'h.string': [6, 4], 'h.array': [6, 8] }[key];
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 30 30');
  svg.setAttribute('class', 'thumb');
  svg.setAttribute('aria-hidden', 'true');
  const [cols, rows] = n;
  const s = 26 / Math.max(cols, rows);
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    r.setAttribute('x', 2 + i * s + (key === 'h.string' && i >= 3 ? 1 : 0) + (key === 'h.array' && i >= 3 ? 1 : 0));
    r.setAttribute('y', 2 + j * s + (key === 'h.array' && j >= 4 ? 1 : 0));
    r.setAttribute('width', s - 0.8);
    r.setAttribute('height', s - 0.8);
    svg.append(r);
  }
  return svg;
}
