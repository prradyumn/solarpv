// Right-column widgets of the lesson flow (reference: ui/widgets.js). Each returns { el, update() } and is rebuilt when a step is
// entered or the language changes; values refresh on every state / engine change. Every number comes from OUR engine (lab.out).
import { t } from './audio.js';
import { F, set, progress } from './fstate.js';
import * as lab from './lab.js';
import * as sc from './scene.js';
import * as X from './extras.js';
import { call } from '../engine/sim/physics.js';
import { PVSystem, INVERTER } from '../engine/sim/system.js';
import { TOOLS, DIAGNOSES, REMEDIES, useTool, submitDiagnosis, applyRemedy, DX, FAULTS } from './mission.js';
import { buildView, STEP_NAMES, chooseTilt, measure, pressSwitch, nextTest, testValue, TILT_CHOICES, TESTS } from './build.js';
import { PPE } from './extras.js';
import { sfx } from './sfx.js';

export const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'hidden') e.hidden = !!v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(3)) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
  return e;
};
export const tf = (k, o = {}) => String(t(k) || k).replace(/\{(\w+)\}/g, (_, x) => o[x] ?? '');
export const n0 = v => Math.round(v || 0).toLocaleString('en-IN');
export const n1 = v => (Math.round((v || 0) * 10) / 10).toFixed(1);
export const hm = hh => { const H = Math.floor(hh), M = Math.round((hh - H) * 60); return String(M === 60 ? H + 1 : H).padStart(2, '0') + ':' + String(M === 60 ? 0 : M).padStart(2, '0'); };
const out = () => lab.lab.out;
const card = (titleKey, ...kids) => h('section', { class: 'card' }, titleKey ? h('h3', {}, t(titleKey)) : null, ...kids);
function stat(labelKey, big = false) { const v = h('div', { class: big ? 'stat-v big' : 'stat-v' }); return { el: h('div', { class: 'stat' }, h('div', { class: 'stat-l' }, t(labelKey)), v), v }; }
function slider({ key, min, max, step, get, setv, format, onChange }) {
  const id = 'sl' + Math.random().toString(36).slice(2, 7), o = h('output', { for: id, class: 'sl-val' });
  const input = h('input', { type: 'range', id, min, max, step, 'aria-label': t(key) });
  input.addEventListener('input', () => { setv(+input.value); onChange && onChange(+input.value); });
  return { el: h('div', { class: 'slider' }, h('label', { for: id }, h('span', {}, t(key)), o), input), update() { const v = get(); if (document.activeElement !== input) input.value = v; o.textContent = format(v); } };
}
const toggle = (key, get, setv) => { const b = h('button', { class: 'tgl', type: 'button', 'aria-pressed': 'false', onclick: () => { sfx('tap'); setv(!get()); } }, t(key)); return { el: b, update() { const on = !!get(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } }; };
const invText = o => t('inv.' + ({ ok: 'running', grid_fault: 'grid_fault', over_voltage: 'over_voltage', low_voltage: 'low_voltage', night: 'night', off: 'off' }[o.status] || 'idle'));
const isTest = () => lab.get().gPOA != null;

// array power shown in the lab: at test conditions the array's maximum power (the 4 kW inverter would clip a 4.32 kWp array at
// 1000 W/m², so the experiment reads the array itself); on the roof the inverter's operating point
const dcW = o => (isTest() ? o.pvAvail : o.pDC);
const dcVI = o => { if (!isTest()) return [o.vDC, o.iDC]; const a = o.array; if (!a) return [0, 0]; const m = call('mpp', a); return [m.vmp, m.imp]; };

export const WIDGETS = {
  readouts() {
    const dc = stat('r.dcPower', true), vi = stat('r.vi'), ac = stat('r.acPower'), inv = stat('r.inverter'), poa = stat('r.poa'), tc = stat('r.temp'), en = stat('r.energy');
    return { el: card('side.readings', h('div', { class: 'stats' }, dc.el, vi.el, ac.el, inv.el, poa.el, tc.el, en.el), h('p', { class: 'simnote' }, t('app.simLabel'))),
      update() { const o = out(); if (!o) return; const [v, i] = dcVI(o); dc.v.textContent = n0(dcW(o)) + ' W'; vi.v.textContent = n1(v) + ' V · ' + i.toFixed(2) + ' A'; ac.v.textContent = n0(o.pAC) + ' W';
        inv.v.textContent = invText(o); inv.v.className = 'stat-v ' + (o.status === 'ok' ? 'ok' : 'warn'); poa.v.textContent = n0(o.poa.poaGlobal) + ' W/m²'; tc.v.textContent = n0(o.tMod) + ' °C'; en.v.textContent = o.todayKWh.toFixed(1) + ' kWh'; } };
  },
  readoutsLite() {
    const dc = stat('r.dcPower', true), vi = stat('r.vi'), ac = stat('r.acShort');
    return { el: card('side.readings', h('div', { class: 'stats lite' }, dc.el, vi.el, ac.el)),
      update() { const o = out(); if (!o) return; const [v, i] = dcVI(o); dc.v.textContent = n0(dcW(o)) + ' W'; vi.v.textContent = n1(v) + ' V · ' + i.toFixed(2) + ' A'; ac.v.textContent = n0(o.pAC) + ' W'; } };
  },
  // s06: sunlight + cell temperature in one card (test conditions: uniform irradiance, set cell temperature)
  sunHeat() {
    const sky = [['w.clear', 1000], ['w.hazy', 800], ['w.cloudy', 450], ['w.overcast', 200]];
    const irr = slider({ key: 'c.irradiance', min: 0, max: 1100, step: 10, get: () => lab.get().gPOA ?? 0, setv: v => lab.set({ gPOA: v }), format: v => n0(v) + ' W/m²', onChange: () => progress(p => { p.tasks.irrChanged = true; }) });
    const btns = sky.map(([k, g]) => h('button', { class: 'chip small', type: 'button', onclick: () => { sfx('tap'); lab.set({ gPOA: g }); progress(p => { p.tasks.irrChanged = true; }); } }, t(k)));
    const tmp = slider({ key: 'c.temperature', min: 0, max: 80, step: 1, get: () => lab.get().tCell ?? 25, setv: v => lab.set({ tCell: v }), format: v => n0(v) + ' °C', onChange: () => progress(p => { p.tasks.tempChanged = true; }) });
    return { el: card(null, irr.el, h('div', { class: 'chips' }, btns), h('div', { class: 'sep' }), tmp.el),
      update() { irr.update(); tmp.update(); btns.forEach((b, i) => b.classList.toggle('on', lab.get().gPOA === sky[i][1])); } };
  },
  temperature() {
    const s = slider({ key: 'c.temperature', min: 15, max: 80, step: 1, get: () => lab.get().tCell ?? Math.round(out() ? out().tMod : 45), setv: v => lab.set({ tCell: v }), format: v => n0(v) + ' °C', onChange: () => progress(p => { p.tasks.tempChanged11 = true; }) });
    return { el: card(null, s.el), update: s.update };
  },
  tilt() { const s = slider({ key: 'c.tilt', min: 0, max: 60, step: 1, get: () => lab.get().tilt, setv: v => lab.set({ tilt: v }), format: v => v + '°' }); return { el: card(null, s.el), update: s.update }; },
  azimuth() {
    const dir = a => t('dir.' + (a < 112 ? 'E' : a < 157 ? 'SE' : a <= 203 ? 'S' : a <= 248 ? 'SW' : 'W'));
    const s = slider({ key: 'c.azimuth', min: 90, max: 270, step: 1, get: () => lab.get().az, setv: v => lab.set({ az: v }), format: v => v + '° ' + dir(v) });
    return { el: card(null, s.el), update: s.update };
  },
  hour() {
    const s = slider({ key: 'c.hour', min: 6, max: 18, step: .25, get: () => lab.get().hour, setv: v => { lab.set({ hour: v }); progress(p => { p.tasks.hourMoved = true; }); }, format: hm });
    const sun = h('div', { class: 'muted small' });
    return { el: card(null, s.el, sun), update() { s.update(); const o = out(); if (o) sun.textContent = t('r.sunEl') + ': ' + n0(Math.max(0, o.sun.apparentElevation ?? o.sun.elevation)) + '°'; } };
  },
  predict() {
    const opts = ['opt.increase', 'opt.decrease', 'opt.same'], q = h('p', { class: 'q' }, t('s06.predictQ'));
    const btns = opts.map(o => h('button', { class: 'chip', type: 'button', onclick: () => { sfx('tap'); progress(p => { p.tasks.predicted06 = o; }); } }, t(o)));
    const row = h('div', { class: 'chips' }, btns), done = h('p', { class: 'okline small' });
    return { el: card('c.predict', q, row, done), update() { const p = F.progress.tasks.predicted06; q.hidden = row.hidden = !!p; done.hidden = !p; done.textContent = p ? tf('c.predicted', { p: t(p) }) : ''; } };
  },
  // s06: live I–V curve of the 8-module array (4 in series × 2 strings) with the STC curve dashed for comparison
  ivCurve() {
    const c = h('canvas', { width: 600, height: 320, class: 'graph', role: 'img', 'aria-label': t('c.ivCurve') });
    const pw = stat('r.mppAvail', true), vi = stat('r.vi');
    const reset = h('button', { class: 'btn-ghost small', type: 'button', onclick: () => { sfx('tap'); lab.set({ gPOA: 1000, tCell: 25 }); } }, t('btn.reference'));
    const note = h('p', { class: 'insight' }, t('c.ivNote'));
    let ref = null, drawn = null, theme = '';
    const el = card(null, h('div', { class: 'stats two' }, pw.el, vi.el), h('h3', { class: 'gap' }, t('c.ivCurve')), c, note, reset);
    return { el, update() {
      const o = out(); if (!o) return; const tk = F.progress.tasks;
      note.hidden = !(tk.irrChanged && tk.tempChanged); reset.hidden = !(tk.irrChanged || tk.tempChanged);
      const a = o.array, m = a ? call('mpp', a) : { vmp: 0, imp: 0, pmp: 0 };
      pw.v.textContent = n0(m.pmp) + ' W'; vi.v.textContent = n1(m.vmp) + ' V × ' + m.imp.toFixed(1) + ' A';
      // redraw whenever the ENGINE RESULT is new. (Keyed on the slider values it was drawn from the old result, before the engine had
      // run, and then skipped the real one: the curve stayed one change behind the reading.)
      const th = document.documentElement.dataset.theme; if (o === drawn && th === theme) return; drawn = o; theme = th;
      if (!ref) { const s = new PVSystem(); s.set({ gPOA: 1000, tCell: 25 }); s.energyToday = () => ({ day: 0, expected: 0, actual: 0 }); ref = s.update(true).array; }
      drawIV(c, a, ref, m);
    } };
  },
  // s07: two goals: pointing at the sun now, and the best fixed position for the whole day
  orientGoals() {
    const nowL = h('p', { class: 'goal-l' }), nowBar = h('div', { class: 'bar' }, h('div', { class: 'bar-fill' }));
    const dayL = h('p', { class: 'goal-l' }), dayBar = h('div', { class: 'bar' }, h('div', { class: 'bar-fill' })), tip = h('p', { class: 'insight' });
    let best = null, bestKey = '', ready = false; const root = card('c.goals', nowL, nowBar, dayL, dayBar, tip);
    return { el: root, update() {
      const o = out(); if (!o || lab.get().gPOA != null) return; const inp = lab.get(), sys = lab.lab.sys;
      const el = o.sun.apparentElevation ?? o.sun.elevation;
      const bestNow = el > 0 ? call('poaIrradiance', { sunPos: o.sun, ...o.cs, tilt: Math.max(0, 90 - el), surfaceAzimuth: o.sun.azimuth, albedo: .2, model: 'isotropic' }).poaGlobal : 0;
      const pct = bestNow > 0 ? Math.min(100, o.poa.poaGlobal / bestNow * 100) : 0;
      nowL.replaceChildren(tf('c.goalNow', { time: hm(inp.hour) }), h('b', {}, Math.round(pct) + '%')); nowBar.firstChild.style.width = pct + '%'; nowBar.firstChild.classList.toggle('ok', pct >= 97);
      const bk = inp.month + '|' + inp.day;
      if (bk !== bestKey) {                                            // the best value of this day faces south: 11 tilts, then 1° fine steps around the best one,
        bestKey = bk; best = 0; let bt = 0; const todo = Array.from({ length: 11 }, (_, i) => i * 6);        // one per slice so that the page never stops (273 in one go froze it for 17 s)
        const step = () => {
          if (bestKey !== bk || !root.isConnected) { if (bestKey === bk) bestKey = ''; return; }
          const tl = todo.shift(), v = sys.dayKWhAt(tl, 180); if (v > best) { best = v; bt = tl; }
          if (!todo.length && !fine) { fine = true; for (const d of [-3, -2, -1, 1, 2, 3]) if (bt + d >= 0) todo.push(bt + d); }
          if (todo.length) setTimeout(step, 16); else { ready = true; set({}); }
        };
        let fine = false; ready = false; setTimeout(step, 60);
      }
      if (!ready) dayL.replaceChildren(t('c.goalDayWait'));
      const kwh = sys.dayKWhAt(Math.round(inp.tilt), Math.round(inp.az)), dp = ready ? Math.min(100, kwh / best * 100) : 0;
      if (ready) dayL.replaceChildren(tf('c.goalDay', { kwh: n1(kwh) }), h('b', {}, Math.round(dp) + '%')); dayBar.firstChild.style.width = dp + '%'; dayBar.firstChild.classList.toggle('ok', dp >= 98);
      const tk = F.progress.tasks; tip.hidden = !tk.dayBest; tip.textContent = tf('c.goalDayTip', { lat: 23 });
      const patch = {}; if (pct >= 97 && el > 0 && !tk.orientChallenge) patch.orientChallenge = true; if (dp >= 98 && !tk.dayBest) patch.dayBest = true;
      if (Object.keys(patch).length) queueMicrotask(() => { sfx('correct'); progress(p => Object.assign(p.tasks, patch)); });
    } };
  },
  // s00 / s00t / d0: checklist + the one control the current step needs
  build() {
    const list = h('ol', { class: 'bsteps' }), ctl = h('div', { class: 'bctl' }); let key = null;
    const root = card('b.steps', list, ctl);
    return { el: root, update() {
      const b = F.build; if (!b) return;
      const v = buildView(b), k = [b.mode, b.done.join(), b.tilt, b.measured.join(), F.testing, b.switches.join(), b.complete, document.body.dataset.l].join('|');
      if (k === key) return; key = k; root.firstChild.textContent = t(b.mode === 'test' ? 'b.stepsTest' : 'b.steps');
      list.replaceChildren(...STEP_NAMES[b.mode].map((nm, i) => { const st = i + 1 < v.step ? 'done' : i + 1 === v.step ? 'now' : ''; return h('li', { class: st, 'aria-current': st === 'now' ? 'step' : null }, h('span', { class: 'bdot' }), h('span', {}, t(nm))); }));
      const cur = v.cur, kids = [];
      if (cur && cur.kind === 'tilt') kids.push(h('div', { class: 'chips' }, TILT_CHOICES.map(d => h('button', { class: 'chip' + (b.tilt === d ? ' on' : ''), type: 'button', onclick: () => chooseTilt(d) }, d + '°'))));
      // the four tests: what is tested, how, and the limit it must meet; the open one can be run, finished ones keep their reading
      if (b.mode === 'test') { const nx = cur && cur.kind === 'measure' ? nextTest(b) : null;
        TESTS.forEach((s, i) => {
          const done = b.measured.includes(s), now = s === nx, run = F.testing === s, val = done || run ? testValue(s) : null;
          kids.push(h('div', { class: 'tcard' + (done ? ' done' : now ? ' now' : '') },
            h('div', { class: 'tc-h' }, h('span', { class: 'tc-n' }, done ? '✓' : String(i + 1)), h('b', {}, t('b.t.' + s + '.name')), val ? h('span', { class: 'tc-v' }, val.v + ' ' + val.u) : null),
            now ? h('dl', {}, ['tool', 'why', 'how', 'ok'].map(r => [h('dt', {}, t('b.t.l.' + r)), h('dd', {}, t('b.t.' + s + '.' + r))])) : done ? h('p', { class: 'tc-ok' }, t('b.t.' + s + '.pass')) : null,
            now ? h('button', { class: 'btn small', type: 'button', disabled: !!run, onclick: () => measure(s) }, t(run ? 'b.t.run' : 'b.t.go')) : null));
        }); }
      if (cur && cur.kind === 'switch') kids.push(h('div', { class: 'bsw' }, [['dc', 'b.sw.dc'], ['inv', 'b.sw.inv'], ['ac', 'b.sw.ac']].map(([sw, lbl]) => {
        const i = b.switches.indexOf(sw); return h('button', { class: 'swbtn' + (i >= 0 ? ' on' : ''), type: 'button', 'aria-pressed': String(i >= 0), onclick: () => pressSwitch(sw) }, h('i', {}, i >= 0 ? String(i + 1) : ''), t(lbl));
      })));
      if (b.complete && b.mode === 'test') kids.push(h('p', { class: 'insight' }, t('b.shut')));
      ctl.replaceChildren(...kids.filter(Boolean)); ctl.hidden = !ctl.children.length;
      const open = ctl.querySelector('.tcard.now, .bsw'); if (open) requestAnimationFrame(() => open.scrollIntoView({ block: 'nearest' }));
    } };
  },
  // s02: four PPE items, worn one by one
  ppeList(ctx) {
    const btns = PPE.map(p => h('button', { class: 'listbtn', type: 'button', onclick: () => ctx.wearPpe(p) }, h('span', { class: 'dot' }), t('ppe.' + p)));
    return { el: card('ppe.title', h('div', { class: 'list' }, btns)), update() { btns.forEach((b, i) => { b.classList.toggle('done', F.progress.ppe.includes(PPE[i])); b.classList.toggle('sel', F.selected === 'ppe:' + PPE[i]); }); } };
  },
  hazardList(ctx) {
    const HZ = ctx.HAZARDS, btns = HZ.map(z => h('button', { class: 'listbtn', type: 'button', onclick: () => { sfx('tap'); ctx.selectHazard(z); } }, h('span', { class: 'dot' }), t('hazard.' + z)));
    return { el: card('c.hazards', h('div', { class: 'list' }, btns)), update() { btns.forEach((b, i) => { b.classList.toggle('done', F.progress.hazards.includes(HZ[i])); b.classList.toggle('sel', F.selected === 'hazard:' + HZ[i]); }); } };
  },
  componentList(ctx) {
    const C = ctx.COMPONENTS, btns = C.map(c => h('button', { class: 'listbtn', type: 'button', onclick: () => { sfx('tap'); ctx.handlePick('component:' + c); } }, h('span', { class: 'dot' }), t('comp.' + c)));
    return { el: card('c.components', h('div', { class: 'list' }, btns)), update() { btns.forEach((b, i) => { b.classList.toggle('done', F.progress.components.includes(C[i])); b.classList.toggle('sel', F.selected === 'component:' + C[i]); }); } };
  },
  hierarchy(ctx) {
    const L = ctx.LEVELS, btns = L.map((l, i) => h('button', { class: 'levelbtn', type: 'button', onclick: () => { sfx('tap'); ctx.showLevel(l); } }, h('span', { class: 'lvl-n' }, String(i + 1)), t('h.' + l)));
    return { el: card('c.hierarchy', h('div', { class: 'levels' }, btns)), update() { btns.forEach((b, i) => { b.classList.toggle('done', F.progress.levels.includes(L[i])); b.classList.toggle('sel', F.selected === L[i]); }); } };
  },
  explode(ctx) {
    const s = slider({ key: 'c.explode', min: 0, max: 1, step: .01, get: () => F.explode, setv: v => { ctx.setExplode(v); if (v > .6) progress(p => { p.tasks.exploded = true; }); }, format: v => Math.round(v * 100) + '%' });
    const zoom = h('button', { class: 'btn-ghost', type: 'button', onclick: () => { sfx('tap'); ctx.cellZoom(!F.cellZoom); } });
    return { el: card(null, s.el, h('p', { class: 'muted small' }, t('lbl.explodeHint')), zoom), update() { s.update(); zoom.textContent = t(F.cellZoom ? 'c.cellZoomOff' : 'c.cellZoom'); } };
  },
  layers(ctx) {
    const N = ctx.LAYERS, btns = N.map(n => h('button', { class: 'listbtn', type: 'button', onclick: () => { sfx('tap'); ctx.handlePick('layer:' + n); } }, h('span', { class: 'dot' }), t('s2_' + n)));
    return { el: card('c.layers', h('div', { class: 'list' }, btns)), update() { btns.forEach((b, i) => { b.classList.toggle('done', F.progress.layers.includes(N[i])); b.classList.toggle('sel', F.selected === 'layer:' + N[i]); }); } };
  },
  sections(ctx) {
    const S = ctx.SECTIONS, btns = S.map(s => h('button', { class: 'listbtn', type: 'button', onclick: () => { sfx('tap'); ctx.selectSection(s); } }, h('span', { class: 'dot' }), t('route.' + s)));
    return { el: card('c.sections', h('div', { class: 'list' }, btns), h('p', { class: 'muted small' }, t('route.flowNote'))), update() { btns.forEach((b, i) => { b.classList.toggle('done', F.progress.sections.includes(S[i])); b.classList.toggle('sel', F.selected === 'route:' + S[i]); }); } };
  },
  waveform() {
    const c = h('canvas', { width: 560, height: 230, class: 'graph', role: 'img', 'aria-label': t('c.waveDC') + ' / ' + t('c.waveAC') }), eff = h('div', { class: 'stats' });
    let phase = 0, raf = 0;
    const w = { el: card(null, c, eff), update() {
      const o = out(); if (!o) return;
      eff.replaceChildren(...[['r.dcPower', n0(o.pDC) + ' W'], ['r.acPower', n0(o.pAC) + ' W'], ['r.efficiency', Math.round(INVERTER.efficiency * 100) + '%'], ['r.loss', n0(Math.max(0, o.pDC - o.pAC)) + ' W']]
        .map(([k, v]) => h('div', { class: 'stat' }, h('div', { class: 'stat-l' }, t(k)), h('div', { class: 'stat-v' }, v))));
      if (!raf) { const loop = () => { if (!c.isConnected) { raf = 0; return; } phase += matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : .05; drawWave(c, out(), phase); raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop); }
    } };
    return w;
  },
  wiring(ctx) {
    const list0 = h('div', { class: 'cables' }), live = h('div', { class: 'wd-live' }), guide = h('div', { class: 'wd-guide' }), lock = h('p', { class: 'lockline' }, t('wire.locked')), gbtn = h('button', { class: 'btn-ghost small', type: 'button', onclick: () => { sfx('tap'); set({ wireGuide: !F.wireGuide }); } });
    let wkey = '';
    const help = h('p', { class: 'muted small' }, t('c.wiringHelp')), sel = h('p', { class: 'sel-term' }), msg = h('p', { class: 'topo', role: 'status', 'aria-live': 'polite' });
    const terms = h('div', { class: 'terms' }), clr = h('button', { class: 'btn-ghost small', type: 'button', onclick: () => { sfx('tap'); ctx.clearWiring(); } }, t('btn.clear'));
    const win = h('p', { class: 'muted small' }), virt = h('p', { class: 'muted small' }, t('topo.virtual'));
    let built = null;
    return { el: card('c.terminals', lock, help, terms, sel, live, msg, list0, h('div', { class: 'row' }, clr, gbtn), guide, win, virt), update() {
      const mode = F.wiringMode, W = mode === 'bench' ? F.bench : F.roof; if (!mode) return;
      if (built !== mode) {
        built = mode;
        const list = mode === 'bench' ? ['A+', 'A-', 'B+', 'B-', 'IN+', 'IN-'] : [...[1, 2, 3, 4, 5, 6, 7, 8].flatMap(i => ['M' + i + '+', 'M' + i + '-']), 'IN+', 'IN-'];
        terms.className = 'terms ' + mode;
        terms.replaceChildren(...list.map(tm => h('button', { class: 'term ' + (tm.endsWith('+') ? 'pos' : 'neg'), type: 'button', 'data-term': tm, onclick: () => ctx.pickTerminal(mode, tm) }, tm.replace('IN', 'IN ').replace('-', '−'))));
      }
      const locked = ctx.wiringLocked(), k = JSON.stringify([mode, W.cables, W.sel, F.wireGuide, locked, !!F.progress.tasks.benchSeries, document.body.dataset.l]);
      lock.hidden = !locked; help.hidden = locked; clr.disabled = locked || !W.cables.length;
      if (k !== wkey) {
        wkey = k; const nm = x => x.replace('IN', 'IN ').replace('-', '−');
        list0.replaceChildren(...(W.cables.length ? [h('h4', {}, t('wire.list')), ...W.cables.map((c, i) => h('div', { class: 'cable' }, h('span', { class: 'cno' }, String(i + 1)), h('span', { class: 'cname' }, nm(c[0]) + ' → ' + nm(c[1])), h('button', { class: 'cx', type: 'button', disabled: locked, 'aria-label': t('wire.remove') + ' ' + nm(c[0]) + ' ' + nm(c[1]), title: t('wire.remove'), onclick: () => ctx.removeCable(mode, i) }, '×')))] : []));
        const dg = document.createElement('div'); dg.innerHTML = wireDiagram(mode, W.cables, W.sel); live.replaceChildren(dg);
        const par = mode === 'bench' && F.progress.tasks.benchSeries; gbtn.textContent = t(F.wireGuide ? 'wire.guideHide' : 'wire.guide'); gbtn.hidden = locked || (mode === 'bench' && !!F.progress.tasks.benchSeries && !!F.progress.tasks.benchParallel);
        guide.hidden = !F.wireGuide || gbtn.hidden;
        if (!guide.hidden) { const g = document.createElement('div'); g.innerHTML = wireDiagram(mode, GUIDE[mode === 'roof' ? 'roof' : par ? 'parallel' : 'series'], null); guide.replaceChildren(h('h4', {}, t(mode === 'roof' ? 'wire.roof' : par ? 'topo.parallel' : 'topo.series')), g, h('p', {}, t(mode === 'roof' ? 'wire.roofHow' : par ? 'wire.parallelHow' : 'wire.seriesHow'))); }
      }
      for (const b of terms.children) { b.disabled = locked; b.classList.toggle('sel', b.dataset.term === W.sel); b.classList.toggle('used', W.cables.some(cb => cb.includes(b.dataset.term))); }
      sel.textContent = W.sel ? tf('c.connectSelected', { t: W.sel.replace('-', '−') }) : '';
      const tp = W.topo;
      if (W.msg) { msg.textContent = t(W.msg); msg.className = 'topo warn'; }
      else if (tp.valid) { msg.textContent = tf('topo.ok', { s: tp.series, p: tp.parallel }); msg.className = 'topo ok'; }
      else { msg.textContent = t('topo.' + ({ short: 'short_module', mismatch: 'unequal' }[tp.code] || tp.code)); msg.className = ['empty', 'incomplete', 'unused'].includes(tp.code) ? 'topo' : 'topo warn'; }
      win.textContent = mode === 'roof' ? tf('c.inverterWindowOurs', { min: INVERTER.vWindow[0], max: INVERTER.vWindow[1] }) : '';
      win.hidden = mode !== 'roof';
    } };
  },
  benchReadings() {
    const v = stat('r.vi', true), p = stat('r.dcPower', true), table = h('table', { class: 'tbl num' }), used = h('div', {}), note = h('p', { class: 'muted small' }, t('bench.meter')); let tk = '';
    return { el: card('bench.title', h('div', { class: 'stats' }, v.el, p.el), note, table, used), update() {
      const b = F.bench, ok = b.topo.valid;
      v.v.textContent = ok ? n1(b.v) + ' V · ' + b.i.toFixed(2) + ' A' : '— V · — A'; p.v.textContent = ok ? n0(b.p) + ' W' : '— W';
      const rec = F.progress.tasks, row = (k, r) => h('tr', {}, h('th', {}, t(k)), h('td', {}, r ? n1(r.v) : '–'), h('td', {}, r ? r.i.toFixed(2) : '–'), h('td', {}, r ? n0(r.p) : '–'));
      const k = JSON.stringify([rec.benchSeries, rec.benchParallel, document.body.dataset.l]); if (k === tk) return; tk = k;
      table.replaceChildren(h('tr', {}, h('th', {}, ''), h('th', {}, 'V'), h('th', {}, 'A'), h('th', {}, 'W')), row('topo.series', rec.benchSeries), row('topo.parallel', rec.benchParallel));
      // the connection each reading was taken with stays on the card
      const nm = x => x.replace('IN', 'IN ').replace('-', '−');
      used.replaceChildren(...[['topo.series', rec.benchSeries], ['topo.parallel', rec.benchParallel]].filter(([, r]) => r && r.cables).map(([n, r]) => { const d = document.createElement('div'); d.innerHTML = wireDiagram('bench', r.cables, null); return h('div', { class: 'used' }, h('h4', {}, tf('wire.usedFor', { c: t(n) })), d, h('p', {}, r.cables.map(c => nm(c[0]) + ' → ' + nm(c[1])).join('  ·  '))); }));
    } };
  },
  site(ctx) {
    const btns = ['A', 'B'].map(s => h('button', { class: 'chip small', type: 'button', onclick: () => { sfx('tap'); ctx.setSite(s); } }, t('c.site' + s)));
    return { el: card('c.site', h('div', { class: 'chips' }, btns), h('p', { class: 'muted small' }, t('c.siteMove'))), update() { btns.forEach((b, i) => b.classList.toggle('on', F.site === ['A', 'B'][i])); } };
  },
  shadeCases(ctx) {
    const st = ctx.shadeTime;
    const cases = [['c.shade.none', { hour: 12, faults: [] }], ['c.shade.cloud', { hour: 12, faults: ['cloud'] }], ['c.shade.local', { hour: st().small, faults: [] }], ['c.shade.substring', { hour: st().hour, faults: [] }]];
    const btns = cases.map(([k, p]) => h('button', { class: 'chip small', type: 'button', onclick: () => { sfx('tap'); ctx.setSite('A'); lab.set(p); progress(q => { q.tasks.hourMoved = true; }); } }, tf(k, { time: hm(p.hour) })));
    return { el: card('c.shadeCases', h('div', { class: 'chips' }, btns)), update() {} };
  },
  shadeStats() {
    const a = h('p', {}), b = h('p', {}), c = h('p', {});
    return { el: card(null, a, b, c), update() {
      const o = out(); if (!o) return; const sh = lab.lab.sys.inp.shade;
      let n = 0; for (let k = 0; k < sh.length; k++) n += sh[k];
      a.textContent = tf('c.shadedCells', { n: n0(n), pct: n1(n / 1152 * 100) });
      const exp = lab.lab.sys.expectedNow().pDC, ex = o.faults.includes('cloud') ? o.pDC : exp, loss = ex > 0 ? Math.max(0, (1 - o.pDC / ex) * 100) : 0;
      b.textContent = tf('c.powerLoss', { pct: n0(loss) }); b.className = loss > 5 ? 'warn' : '';
      const bp = []; o.modules.forEach((md, m) => (md.diodeOn || []).forEach((on, g) => { if (on) bp.push(tf('misc.group', { m: 'M' + (m + 1), g: g + 1 })); }));
      const top = Math.max(o.iS1, o.iS2), weak = n > 1 && !bp.length ? [o.iS1, o.iS2].findIndex(i => i < top * .6) : -1;
      c.textContent = bp.length ? tf('c.bypassOn', { list: bp.join(', ') }) : weak >= 0 ? tf('c.stringWeak', { n: weak + 1 }) : t('c.bypassNone'); c.className = weak >= 0 ? 'warn' : '';
    } };
  },
  xrayToggle(ctx) { const g = toggle('ov.xray', () => F.overlays.xray, v => ctx.setOverlay('xray', v)); return { el: card(null, g.el), update: g.update }; },
  thermalToggle(ctx) { const g = toggle('ov.thermal', () => F.overlays.thermal, v => ctx.setOverlay('thermal', v)); return { el: card(null, g.el, h('p', { class: 'muted small' }, t('c.thermalLegend'))), update: g.update }; },
  // s11: power against cell temperature at the present sunlight (engine curve), the present point marked
  graphTemp() {
    const c = h('canvas', { width: 560, height: 210, class: 'graph', role: 'img', 'aria-label': t('c.graphTemp') }); let key = '', pts = [];
    return { el: card('c.graphTemp', c), update() {
      const o = out(); if (!o) return; const g0 = Math.round(o.poa.poaGlobal / 10) * 10;
      if (String(g0) !== key) { key = String(g0); const s = new PVSystem(); s.energyToday = () => ({ day: 0, expected: 0, actual: 0 }); pts = []; for (let T = 15; T <= 80; T += 5) { s.set({ gPOA: g0, tCell: T }); pts.push([T, s.update(true).pvAvail]); } }
      drawTemp(c, pts, o.tMod, o.pvAvail);
    } };
  },
  // investigate → diagnose → repair. Every tool flies to what it measures; answers are buttons, wrong ones are crossed out.
  mission(ctx) {
    const toolBtns = TOOLS.map(tl => h('button', { class: 'toolbtn', type: 'button', onclick: () => { sfx('tap'); useTool(tl); } }, t('tool.' + tl)));
    const ev = h('ol', { class: 'evidence', 'aria-live': 'polite' }), stage = h('ol', { class: 'stagebar' }, ['m.st1', 'm.st2', 'm.st3'].map((k, i) => h('li', {}, h('i', {}, String(i + 1)), t(k))));
    const answer = f => { sfx(f && f.kind === 'ok' ? 'correct' : 'wrong'); if (f) ctx.speak(f); };
    const opts = (list, pre, fn) => list.map(d => h('button', { class: 'listbtn ans', type: 'button', 'data-v': d, onclick: () => answer(fn(d)) }, h('span', { class: 'dot' }), h('span', {}, t(pre + d))));
    const dxB = opts(DIAGNOSES, 'dx.', submitDiagnosis), rmB = opts(REMEDIES, 'rm.', applyRemedy), need = h('p', { class: 'muted small' }, t('m.pickTool'));
    const dxBox = card('m.diagnose', need, h('div', { class: 'list' }, dxB)), rmBox = card('m.remedy', h('div', { class: 'list' }, rmB));
    const fb = h('p', { class: 'fb', role: 'status', 'aria-live': 'polite' }), left = h('p', { class: 'muted small' }), result = h('div', { class: 'result' });
    const toolsCard = card('m.tools', h('div', { class: 'tools' }, toolBtns)), evCard = card('m.evidence', ev), real = h('p', { class: 'muted small' }, t('m.realWorld'));
    const trainer = h('p', { class: 'muted small trainer-only' }), fbCard = card(null, stage, fb, left, result, real, trainer);
    let evN = -1, fbKey = '';
    return { el: h('div', { class: 'mission' }, fbCard, toolsCard, evCard, dxBox, rmBox), update() {
      const m = F.mission || F.assessmentResult || F.missionResult; if (!m) return;
      const live = !!F.mission && !F.cfuOpen, cur = m.faults.find(f => !f.diagnosed), fix = m.faults.find(f => f.id === m.current);
      toolBtns.forEach((b, i) => { b.classList.toggle('done', m.toolsUsed.includes(TOOLS[i])); b.disabled = !live; });
      if (evN !== m.evidence.length) { evN = m.evidence.length; ev.replaceChildren(...(m.evidence.length ? m.evidence.map(e => h('li', {}, h('b', {}, t('tool.' + e.tool)), ' — ', e.text)) : [h('li', { class: 'muted none' }, t('m.noEvidence'))])); ev.scrollTop = ev.scrollHeight; }
      const done = m.stage === 'done', at = done ? 3 : m.stage === 'remedy' ? 2 : m.evidence.length ? 1 : 0;
      [...stage.children].forEach((li, i) => { li.className = i < at ? 'done' : i === at ? 'now' : ''; });
      toolsCard.hidden = done || m.stage === 'remedy'; evCard.hidden = real.hidden = done && F.mode === 'demo';
      dxBox.hidden = m.stage !== 'investigate'; rmBox.hidden = m.stage !== 'remedy'; need.hidden = m.evidence.length > 0;
      dxB.forEach(b => { const v = b.dataset.v, no = (m.wrongDx || []).includes(v), show = !!cur && cur.revealed && DX[cur.id] === v; b.classList.toggle('no', no); b.classList.toggle('right', show); b.disabled = !live || no || !m.evidence.length; });
      rmB.forEach(b => { const v = b.dataset.v, no = (m.wrongRm || []).includes(v), show = !!fix && fix.rmShown && FAULTS[fix.id].remedy === v; b.classList.toggle('no', no); b.classList.toggle('right', show); b.disabled = !live || no; });
      const f = m.feedback, k = f ? JSON.stringify(f) + document.body.dataset.l + m.evidence.length : '';
      if (k !== fbKey) { fbKey = k; fb.replaceChildren(...(f ? [f.kind === 'reveal' ? h('b', {}, t(f.sub ? 'm.showFix' : 'm.showFault') + ' ') : '', tf(f.key, f.vars), f.sub ? h('b', {}, ' ' + t(f.sub)) : ''] : [])); if (f) requestAnimationFrame(() => { const s = fb.closest('#side'); if (s) s.scrollTo({ top: 0, behavior: 'smooth' }); }); }
      fb.className = 'fb ' + (f ? f.kind : ''); fb.hidden = !f;
      const n = m.faults.filter(f => !f.remedied).length; left.textContent = done ? '' : tf('m.issues', { n }); left.hidden = done;
      trainer.hidden = F.role !== 'trainer'; trainer.textContent = F.role === 'trainer' ? t('tr.activeFaults') + ': ' + m.faults.map(f => t('dx.' + DX[f.id])).join(', ') : '';
      if (done && m.after) {
        const mx = Math.max(m.before.dc, m.after.dc, m.after.expected, 1);
        const row = (k, v, cls) => h('div', { class: 'ba' }, h('span', {}, t(k)), h('div', { class: 'bar' }, h('div', { class: 'bar-fill ' + cls, style: { width: (v / mx * 100) + '%' } })), h('b', {}, n0(v) + ' W'));
        result.replaceChildren(row('m.before', m.before.dc, 'warn'), row('m.after', m.after.dc, 'ok'), row('m.expNow', m.after.expected, ''));
      } else result.replaceChildren();
    } };
  },
  reportBtn() { return { el: h('div', { class: 'card-inline' }, h('button', { class: 'btn', type: 'button', onclick: () => { sfx('tap'); set({ reportOpen: true }); } }, t('btn.report'))), update() {} }; },
};

// ---- canvas drawings, colours from the theme tokens --------------------------------------------------------------------------------
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#888';
const FONT = w => `${w} 16px Poppins, GU, 'Noto Sans Devanagari', sans-serif`;
function drawIV(c, a, ref, m) {
  const g = c.getContext('2d'), W = c.width, H = c.height, L = 52, B = 40, T = 16, R = 16, VM = 220, IM = 30;
  const X = v => L + v / VM * (W - L - R), Y = i => H - B - i / IM * (H - B - T);
  g.clearRect(0, 0, W, H); g.font = FONT(500); g.lineWidth = 1; g.strokeStyle = css('--track'); g.fillStyle = css('--muted');
  for (let v = 50; v <= 200; v += 50) { g.beginPath(); g.moveTo(X(v), Y(0)); g.lineTo(X(v), T); g.stroke(); g.fillText(String(v), X(v) - 13, H - B + 22); }
  for (let i = 10; i <= IM; i += 10) { g.beginPath(); g.moveTo(L, Y(i)); g.lineTo(W - R, Y(i)); g.stroke(); g.fillText(String(i), L - 28, Y(i) + 5); }
  g.strokeStyle = css('--border-strong'); g.beginPath(); g.moveTo(L, T); g.lineTo(L, H - B); g.lineTo(W - R, H - B); g.stroke();
  g.fillText('V', W - R - 12, H - B + 36); g.fillText('A', 10, T + 12);
  const path = cv => { g.beginPath(); for (let k = 0; k < cv.v.length; k++) { const x = X(cv.v[k]), y = Y(cv.i[k]); k ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); };
  if (ref) { g.setLineDash([7, 6]); g.strokeStyle = css('--faint'); g.lineWidth = 2; path(ref); g.setLineDash([]); g.fillStyle = css('--faint'); g.fillText('STC', X(ref.voc) - 44, Math.max(T + 14, Y(ref.isc) - 8)); }
  if (!a || !(a.isc > .01)) return;
  if (m.pmp > 1) { g.fillStyle = 'rgba(255, 184, 28, .2)'; g.fillRect(X(0), Y(m.imp), X(m.vmp) - X(0), Y(0) - Y(m.imp)); }
  g.strokeStyle = css('--cta'); g.lineWidth = 4; path(a);
  g.fillStyle = css('--no'); g.beginPath(); g.arc(X(m.vmp), Y(m.imp), 8, 0, 7); g.fill();
  g.fillStyle = css('--text'); g.font = FONT(600); g.fillText('MPP', X(m.vmp) + 12, Y(m.imp) - 8);
  const lbl = n0(m.pmp) + ' W', tw = g.measureText(lbl).width;
  if (X(m.vmp) - X(0) > tw + 16 && Y(0) - Y(m.imp) > 40) g.fillText(lbl, X(0) + (X(m.vmp) - X(0) - tw) / 2, (Y(m.imp) + Y(0)) / 2 + 6);
  g.font = FONT(500); g.fillText('Isc ' + n1(a.isc) + ' A', X(0) + 8, Math.max(T + 14, Y(a.isc) - 8)); g.fillText('Voc ' + n0(a.voc) + ' V', Math.min(X(a.voc) - 50, W - R - 110), Y(0) - 10);
}
function drawTemp(c, pts, T0, P0) {
  const g = c.getContext('2d'), W = c.width, H = c.height, L = 56, B = 36, T = 14, R = 14, PM = 5000;
  const X = x => L + (x - 15) / 65 * (W - L - R), Y = p => H - B - p / PM * (H - B - T);
  g.clearRect(0, 0, W, H); g.font = FONT(500); g.fillStyle = css('--muted'); g.strokeStyle = css('--track'); g.lineWidth = 1;
  for (let p = 1000; p <= PM; p += 1000) { g.beginPath(); g.moveTo(L, Y(p)); g.lineTo(W - R, Y(p)); g.stroke(); g.fillText(String(p), 6, Y(p) + 5); }
  for (let x = 20; x <= 80; x += 20) g.fillText(x + ' °C', X(x) - 16, H - B + 22);
  g.strokeStyle = css('--accent'); g.lineWidth = 3; g.beginPath(); pts.forEach(([x, p], k) => (k ? g.lineTo(X(x), Y(p)) : g.moveTo(X(x), Y(p)))); g.stroke();
  const x0 = X(Math.max(15, Math.min(80, T0))), y0 = Y(P0);
  g.fillStyle = css('--no'); g.beginPath(); g.arc(x0, y0, 7, 0, 7); g.fill();
  g.fillStyle = css('--text'); g.font = FONT(600); g.fillText(n0(T0) + ' °C → ' + n0(P0) + ' W', Math.min(x0 + 12, W - 200), Math.max(22, y0 - 12));
}
function drawWave(c, o, ph) {
  if (!o) return; const g = c.getContext('2d'), W = c.width, H = c.height, half = H / 2;
  g.clearRect(0, 0, W, H); g.font = FONT(600);
  g.fillStyle = css('--muted'); g.fillText(t('c.waveDC'), 10, 20);
  g.strokeStyle = css('--track'); g.lineWidth = 1; g.beginPath(); g.moveTo(10, half - 16); g.lineTo(W - 10, half - 16); g.stroke();
  const dcY = half - 16 - Math.min(70, o.vDC / 220 * 70);
  g.strokeStyle = css('--cta'); g.lineWidth = 4; g.beginPath(); g.moveTo(10, dcY); g.lineTo(W - 10, dcY); g.stroke();
  g.fillStyle = css('--text'); g.fillText(n1(o.vDC) + ' V DC', W - 140, dcY - 8);
  const mid = H - 50; g.lineWidth = 1; g.fillStyle = css('--muted'); g.fillText(t('c.waveAC'), 10, half + 18);
  g.strokeStyle = css('--track'); g.beginPath(); g.moveTo(10, mid); g.lineTo(W - 10, mid); g.stroke();
  const amp = o.pAC > 0 ? 34 : 0; g.strokeStyle = css('--accent'); g.lineWidth = 4; g.beginPath();
  for (let x = 10; x <= W - 10; x += 3) { const y = mid - amp * Math.sin(x / 45 + ph); x === 10 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke();
  g.fillStyle = css('--text'); g.fillText(o.pAC > 0 ? '230 V AC' : '0 V AC', W - 110, mid - 40);
}

// ---- wiring drawn as a circuit: the modules with their + / − and every cable that is connected right now ---------------------------
export const GUIDE = {
  series: [['IN+', 'A+'], ['A-', 'B+'], ['B-', 'IN-']], parallel: [['IN+', 'A+'], ['IN+', 'B+'], ['A-', 'IN-'], ['B-', 'IN-']],
  roof: [['IN+', 'M1+'], ['M1-', 'M2+'], ['M2-', 'M3+'], ['M3-', 'M4+'], ['M4-', 'IN-'], ['IN+', 'M5+'], ['M5-', 'M6+'], ['M6-', 'M7+'], ['M7-', 'M8+'], ['M8-', 'IN-']],
};
function wireDiagram(mode, cables, sel) {
  const roof = mode === 'roof', W = 284, H = roof ? 138 : 104, P = {}, out = [];
  const T = (id, x, y) => { P[id] = [x, y]; }, bw = roof ? 42 : 66, bh = roof ? 30 : 40;
  const mod = (id, x, y) => { out.push(`<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="5" class="wd-m"/><text x="${x + bw / 2}" y="${y + bh / 2 - 1}" class="wd-t">${id}</text>`); T(id + '+', x + 8, y + bh); T(id + '-', x + bw - 8, y + bh); };
  if (roof) { for (let i = 0; i < 4; i++) { mod('M' + (i + 1), 42 + i * 51, 8); mod('M' + (i + 5), 42 + i * 51, 72); } T('IN+', 14, 69); T('IN-', 270, 69); }
  else { mod('A', 58, 8); mod('B', 160, 8); T('IN+', 18, 56); T('IN-', 266, 56); }
  const lines = cables.map(([a, b]) => { const p = P[a], q = P[b], r = !/-$/.test(a) || !/-$/.test(b), dip = Math.min(roof ? 24 : 40, 12 + Math.abs(p[0] - q[0]) * .16);
    return `<path d="M${p[0]} ${p[1]} C${p[0]} ${p[1] + dip} ${q[0]} ${q[1] + dip} ${q[0]} ${q[1]}" class="wd-c ${r ? 'r' : 'k'}"/>`; });
  const dots = Object.entries(P).map(([id, [x, y]]) => { const plus = id.endsWith('+'), IN = id.startsWith('IN');
    return `<circle cx="${x}" cy="${y}" r="${id === sel ? 8 : 6}" class="wd-d ${plus ? 'p' : 'n'}${id === sel ? ' s' : ''}"/><text x="${x}" y="${y + 3.4}" class="wd-s">${plus ? '+' : '−'}</text>${IN ? `<text x="${x}" y="${y - 11}" class="wd-i">IN</text>` : ''}`; });
  return `<svg viewBox="0 0 ${W} ${H}" class="wd" role="img" aria-label="${cables.map(c => c.join(' - ')).join(', ')}">${out.join('')}${lines.join('')}${dots.join('')}</svg>`;
}
