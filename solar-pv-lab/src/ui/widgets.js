// Contextual right-panel widgets. Each returns {el, update(app)}; structure is built once per scene
// or language change, values refresh on every state change.
import { h } from './dom.js';
import { t, fmt } from '../i18n.js';
import { REF, modulePowerUniform, ivCurve, dayEnergyKWh, bestFixedDay } from '../sim/engine.js';
import { defaultSimState } from '../sim/system.js';
import { TOOLS, DIAGNOSES, REMEDIES, useTool, submitDiagnosis, applyRemedy } from '../mission.js';
import { COMPONENTS, HAZARDS, SECTIONS, LEVELS } from '../story.js';
import { BENCH_MODULE_IDS, ROOF_MODULE_IDS } from '../scene/layout.js';
import { buildView, buildStepCount, chooseTilt, measureString, pressSwitch, TILT_CHOICES, MODULE_VOC, TESTS, TEST_READINGS } from '../build.js';

const card = (titleKey, ...children) => h('section', { class: 'card' }, titleKey ? h('h3', {}, t(titleKey)) : null, ...children);

function stat(labelKey, big = false) {
  const v = h('div', { class: big ? 'stat-v big' : 'stat-v' });
  const el = h('div', { class: 'stat' }, h('div', { class: 'stat-l' }, t(labelKey)), v);
  return { el, v };
}

function slider({ key, min, max, step, get, set, format, onChange }) {
  const id = `sl-${key.replace(/\./g, '-')}-${Math.random().toString(36).slice(2, 6)}`;
  const out = h('output', { for: id, class: 'sl-val' });
  const input = h('input', { type: 'range', id, min, max, step, 'aria-label': t(key) });
  const el = h('div', { class: 'slider' }, h('label', { for: id }, h('span', {}, t(key)), out), input);
  return {
    el,
    bind(ctx) {
      input.addEventListener('input', () => { set(ctx.app, Number(input.value)); onChange?.(ctx.app, Number(input.value)); });
    },
    update(app) {
      const v = get(app);
      if (document.activeElement !== input || input.dataset.dragging !== '1') input.value = v;
      out.textContent = format(v);
    },
  };
}

function toggleBtn(labelKey, get, set) {
  const b = h('button', { class: 'tgl', type: 'button', 'aria-pressed': 'false' }, t(labelKey));
  return {
    el: b,
    bind(ctx) { b.addEventListener('click', () => set(ctx.app, !get(ctx.app))); },
    update(app) { const on = !!get(app); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on); },
  };
}

function fmtHour(hh) {
  const H = Math.floor(hh);
  const M = Math.round((hh - H) * 60);
  return `${String(H).padStart(2, '0')}:${String(M).padStart(2, '0')}`;
}

function sceneId(app, ctx) { return ctx.story.scene.id; }

// -------------------------------------------------------------------------------------------------
export const WIDGETS = {
  readouts(ctx) {
    const dc = stat('r.dcPower', true), vi = stat('r.vi'), ac = stat('r.acPower'), inv = stat('r.inverter'), poa = stat('r.poa'), tc = stat('r.temp'), en = stat('r.energy');
    const el = card(null, h('div', { class: 'stats' }, dc.el, vi.el, ac.el, inv.el, poa.el, tc.el, en.el), h('p', { class: 'simnote' }, t('app.simLabel')));
    return {
      el,
      update(app) {
        const r = app.roof;
        dc.v.textContent = `${fmt(r.dcW)} W`;
        vi.v.textContent = `${fmt(r.dcV, 1)} V · ${fmt(r.dcI, 2)} A`;
        ac.v.textContent = `${fmt(r.acW)} W`;
        inv.v.textContent = t(`inv.${r.inverterState}`);
        inv.v.className = `stat-v ${r.inverterState === 'running' ? 'ok' : 'warn'}`;
        poa.v.textContent = `${fmt(r.poa)} W/m²`;
        tc.v.textContent = `${fmt(app.state.sim.env.cellTemp)} °C`;
        en.v.textContent = `${fmt(app.state.energyKWh, 3)} kWh`;
      },
    };
  },

  readoutsLite(ctx) {
    const dc = stat('r.dcPower', true), vi = stat('r.vi'), ac = stat('r.acShort');
    const el = card(null, h('div', { class: 'stats lite' }, dc.el, vi.el, ac.el));
    return {
      el,
      update(app) {
        const r = app.roof;
        dc.v.textContent = `${fmt(r.dcW)} W`;
        vi.v.textContent = `${fmt(r.dcV, 1)} V · ${fmt(r.dcI, 2)} A`;
        ac.v.textContent = `${fmt(r.acW)} W`;
      },
    };
  },

  // s06: both causes in one card, so the I–V curve they change stays on screen below
  sunHeat(ctx) {
    const a = WIDGETS.irradiance(ctx), b = WIDGETS.temperature(ctx);
    const el = card(null, ...a.el.childNodes, h('div', { class: 'sep' }), ...b.el.childNodes);
    return { el, update(app) { a.update(app); b.update(app); } };
  },

  irradiance(ctx) {
    const sky = (v) => (v >= 900 ? 'clear' : v >= 650 ? 'hazy' : v >= 300 ? 'cloudy' : v > 0 ? 'overcast' : 'night');
    const s = slider({
      key: 'c.irradiance', min: 0, max: 1100, step: 10,
      get: (app) => app.state.sim.env.irradiance,
      set: (app, v) => app.updateSim((x) => { x.env.irradiance = v; x.env.weather = sky(v); }),
      format: (v) => `${fmt(v)} W/m²`,
      onChange: (app) => app.progress((p) => { p.tasks.irrChanged = true; }),
    });
    s.bind(ctx);
    // the same slider as everyday sky conditions (what the learner sees on site)
    const presets = [['w.clear', 1000], ['w.hazy', 800], ['w.cloudy', 450], ['w.overcast', 200]];
    const btns = presets.map(([k, g]) => h('button', { class: 'chip small', type: 'button', onclick: () => { ctx.app.updateSim((x) => { x.env.irradiance = g; x.env.weather = k.slice(2); }); ctx.app.progress((p) => { p.tasks.irrChanged = true; }); } }, t(k)));
    return {
      el: card(null, s.el, h('div', { class: 'chips' }, btns)),
      update(app) { s.update(app); btns.forEach((b, i) => b.classList.toggle('on', app.state.sim.env.irradiance === presets[i][1])); },
    };
  },

  temperature(ctx) {
    const s = slider({
      key: 'c.temperature', min: 0, max: 80, step: 1,
      get: (app) => app.state.sim.env.cellTemp,
      set: (app, v) => app.updateSim((x) => { x.env.cellTemp = v; }),
      format: (v) => `${fmt(v)} °C`,
      onChange: (app) => app.progress((p) => { if (sceneId(app, ctx) === 's11') p.tasks.tempChanged11 = true; else p.tasks.tempChanged = true; }),
    });
    s.bind(ctx);
    return { el: card(null, s.el), update: s.update };
  },

  tilt(ctx) {
    const s = slider({ key: 'c.tilt', min: 0, max: 60, step: 1, get: (app) => app.state.sim.rack.tilt, set: (app, v) => app.updateSim((x) => { x.rack.tilt = v; }), format: (v) => `${fmt(v)}°` });
    s.bind(ctx);
    return { el: card(null, s.el), update: s.update };
  },

  azimuth(ctx) {
    const dirName = (a) => t(`dir.${a < 112 ? 'E' : a < 157 ? 'SE' : a <= 203 ? 'S' : a <= 248 ? 'SW' : 'W'}`);
    const s = slider({ key: 'c.azimuth', min: 90, max: 270, step: 1, get: (app) => app.state.sim.rack.azimuth, set: (app, v) => app.updateSim((x) => { x.rack.azimuth = v; }), format: (v) => `${fmt(v)}° ${dirName(v)}` });
    s.bind(ctx);
    return { el: card(null, s.el), update: s.update };
  },

  hour(ctx) {
    const s = slider({
      key: 'c.hour', min: 6, max: 18, step: 0.25, get: (app) => app.state.sim.env.hour,
      set: (app, v) => app.updateSim((x) => { x.env.hour = v; x.env.sunOverride = null; }),
      format: (v) => fmtHour(v),
    });
    s.bind(ctx);
    const sunEl = h('div', { class: 'muted small' });
    return {
      el: card(null, s.el, sunEl),
      update(app) {
        s.update(app);
        const r = app.roof;
        sunEl.textContent = `${t('r.sunEl')}: ${fmt(Math.max(0, r.sun.elevation))}° · ${t('r.incidence')}: ${fmt(r.incidence)}°`;
      },
    };
  },

  weather(ctx) {
    const presets = [['w.clear', 1000], ['w.hazy', 800], ['w.cloudy', 450], ['w.overcast', 200]];
    const btns = presets.map(([k, g]) => h('button', { class: 'chip', type: 'button', onclick: () => { ctx.app.updateSim((x) => { x.env.irradiance = g; x.env.weather = k.slice(2); }); ctx.app.progress((p) => { p.tasks.irrChanged = true; }); } }, t(k)));
    return {
      el: card('c.weather', h('div', { class: 'chips' }, btns)),
      update(app) { btns.forEach((b, i) => b.classList.toggle('on', app.state.sim.env.irradiance === presets[i][1])); },
    };
  },

  resetRef(ctx) {
    const b = h('button', { class: 'btn ghost', type: 'button', onclick: () => ctx.app.updateSim((x) => { x.env.irradiance = 1000; x.env.cellTemp = 25; x.env.weather = 'clear'; }) }, t('btn.reference'));
    return { el: h('div', { class: 'card-inline' }, b), update() {} };
  },

  graphPower(ctx) {
    const c = h('canvas', { width: 560, height: 170, class: 'graph', role: 'img', 'aria-label': t('c.graphPower') });
    const el = card('c.graphPower', c);
    let last = 0;
    return {
      el,
      update(app) {
        const now = performance.now();
        if (now - last < 120) return;
        last = now;
        drawLine(c, app.history, 1100, '#e9b54b', 'W');
      },
      tick(app) { this.update(app); },
    };
  },

  graphTemp(ctx) {
    const c = h('canvas', { width: 560, height: 190, class: 'graph', role: 'img', 'aria-label': t('c.graphTemp') });
    return {
      el: card('c.graphTemp', c),
      update(app) {
        const g = c.getContext('2d');
        const W = c.width, H = c.height, pad = 34;
        g.clearRect(0, 0, W, H);
        const poa = app.roof.poa;
        const pts = [];
        for (let T = 0; T <= 80; T += 2) pts.push([T, 4 * modulePowerUniform(poa, T)]);
        axes(g, W, H, pad, '°C', 'W', [0, 80], [0, 1200]);
        g.strokeStyle = '#335c80'; g.lineWidth = 3; g.beginPath();
        pts.forEach(([T, P], i) => { const x = pad + (T / 80) * (W - pad - 10); const y = H - pad - (P / 1200) * (H - pad - 10); i ? g.lineTo(x, y) : g.moveTo(x, y); });
        g.stroke();
        const T0 = app.state.sim.env.cellTemp;
        const P0 = app.roof.dcW;
        const x0 = pad + (T0 / 80) * (W - pad - 10), y0 = H - pad - (P0 / 1200) * (H - pad - 10);
        g.fillStyle = '#c7594d'; g.beginPath(); g.arc(x0, y0, 7, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#1d2b38'; g.font = '600 20px Inter, "Noto Sans Gujarati", sans-serif';
        g.fillText(`${fmt(T0)} °C → ${fmt(P0)} W`, Math.min(x0 + 12, W - 190), Math.max(22, y0 - 10));
      },
    };
  },

  predict(ctx) {
    const opts = ['opt.increase', 'opt.decrease', 'opt.same'];
    const q = h('p', { class: 'q' }, t('s06.predictQ'));
    const btns = opts.map((o) => h('button', { class: 'chip', type: 'button', onclick: () => { ctx.app.progress((p) => { p.tasks.predicted06 = o; }); ctx.app.log('prediction', { scene: 6, value: o }); } }, t(o)));
    const done = h('p', { class: 'ok small' });
    return {
      el: card('c.predict', q, h('div', { class: 'chips' }, btns), done),
      update(app) {
        const p = app.state.progress.tasks.predicted06;
        btns.forEach((b, i) => { b.classList.toggle('on', p === opts[i]); b.disabled = !!p; });
        q.hidden = !!p; btns[0].parentElement.hidden = !!p; // keep the panel short: the experiment is the point now
        done.hidden = !p;
        done.textContent = p ? t('c.predicted', { p: t(p) }) : '';
      },
    };
  },

  compare(ctx) {
    const rows = h('div', { class: 'cmp' });
    const save = (slot) => {
      const st = ctx.app.state;
      const rec = { tilt: st.sim.rack.tilt, azimuth: st.sim.rack.azimuth, site: st.sim.rack.site, hour: st.sim.env.hour, dc: ctx.app.roof.dcW };
      ctx.app.progress((p) => { p.tasks[slot] = rec; });
      if (slot === 'posA') ctx.app.set({ ghost: rec });
    };
    const el = card('c.compare', h('div', { class: 'row' },
      h('button', { class: 'btn ghost', type: 'button', onclick: () => save('posA') }, `${t('btn.save')} A`),
      h('button', { class: 'btn ghost', type: 'button', onclick: () => save('posB') }, `${t('btn.save')} B`)), rows);
    return {
      el,
      update(app) {
        const { posA, posB } = app.state.progress.tasks;
        rows.replaceChildren(...[['A', posA], ['B', posB]].filter(([, r]) => r).map(([k, r]) => h('div', { class: 'cmp-row' }, h('b', {}, k), ` ${fmt(r.tilt)}° · ${fmt(r.azimuth)}° · ${fmtHour(r.hour)} → `, h('b', {}, `${fmt(r.dc)} W`))));
        if (posA && posB) rows.append(h('div', { class: 'muted small' }, `Δ ${fmt(posB.dc - posA.dc)} W`));
      },
    };
  },

  challenge(ctx) {
    const txt = h('p', { class: 'q' });
    const bar = h('div', { class: 'bar' }, h('div', { class: 'bar-fill' }));
    const best = h('p', { class: 'muted small' });
    return {
      el: card(null, txt, bar, best),
      update(app) {
        const r = app.roof;
        const att = r.attainable.cos;
        const pct = att > 0 ? Math.min(100, (r.poa / (app.state.sim.env.irradiance * att)) * 100) : 0;
        txt.textContent = t('c.challengeTarget', { pct: 97 });
        bar.firstChild.style.width = `${pct}%`;
        bar.firstChild.classList.toggle('ok', pct >= 97);
        best.textContent = t('c.challengeScore', { pct: fmt(pct) });
        if (pct >= 97 && !app.state.progress.tasks.orientChallenge && app.state.sim.env.irradiance > 0 && r.sun.elevation > 0) {
          queueMicrotask(() => app.progress((p) => { p.tasks.orientChallenge = true; }));
        }
      },
    };
  },

  // s06: live I–V curve of the 2S2P array. Light moves the curve up and down (current), heat moves it left (voltage);
  // the shaded rectangle V × I under the maximum power point is the power. Dashed curve = STC for comparison.
  ivCurve(ctx) {
    const c = h('canvas', { width: 580, height: 296, class: 'graph', role: 'img', 'aria-label': t('c.ivCurve') });
    const pw = stat('r.dcPower', true), vi = stat('r.vi');
    const reset = h('button', { class: 'btn ghost small', type: 'button', onclick: () => ctx.app.updateSim((x) => { x.env.irradiance = 1000; x.env.cellTemp = 25; x.env.weather = 'clear'; }) }, t('btn.reference'));
    const note = h('p', { class: 'insight' }, t('c.ivNote'));
    const el = card(null, h('div', { class: 'stats two' }, pw.el, vi.el), h('h3', { class: 'gap' }, t('c.ivCurve')), c, note, reset);
    let key = '';
    return {
      el,
      update(app) {
        const r = app.roof;
        pw.v.textContent = `${fmt(r.dcW)} W`;
        vi.v.textContent = `${fmt(r.dcV, 1)} V × ${fmt(r.dcI, 2)} A`;
        // the conclusion appears only after the learner has tried both causes (discover first, then name it)
        const tk = app.state.progress.tasks;
        note.hidden = !(tk.irrChanged && tk.tempChanged);
        reset.hidden = !(tk.irrChanged || tk.tempChanged);
        const tc = app.state.sim.env.cellTemp;
        const k = `${r.poa.toFixed(1)}|${tc}|${r.dcV.toFixed(2)}|${r.dcI.toFixed(2)}|${app.state.lang}|${document.documentElement.dataset.theme}`;
        if (k === key) return;
        key = k;
        const cur = ivCurve({ g: r.poa, tc, series: 2, parallel: 2 });
        const ref = ivCurve({ series: 2, parallel: 2 });
        const g = c.getContext('2d');
        const W = c.width, H = c.height, L = 46, B = 40, T = 14, R = 14;
        const VM = 80, IM = 20;
        const X = (v) => L + (v / VM) * (W - L - R), Y = (i) => H - B - (i / IM) * (H - B - T);
        g.clearRect(0, 0, W, H);
        g.font = '500 16px Poppins, "Noto Sans Gujarati", sans-serif';
        // grid + axes
        g.lineWidth = 1; g.strokeStyle = '#e1e7ef'; g.fillStyle = '#5b6b78';
        for (let v = 20; v <= VM; v += 20) { g.beginPath(); g.moveTo(X(v), Y(0)); g.lineTo(X(v), T); g.stroke(); g.fillText(String(v), X(v) - 9, H - B + 20); }
        for (let i = 5; i <= IM; i += 5) { g.beginPath(); g.moveTo(L, Y(i)); g.lineTo(W - R, Y(i)); g.stroke(); g.fillText(String(i), L - 26, Y(i) + 5); }
        g.strokeStyle = '#9aa7b4'; g.beginPath(); g.moveTo(L, T); g.lineTo(L, H - B); g.lineTo(W - R, H - B); g.stroke();
        g.fillText('0', L - 14, H - B + 20); g.fillText('V', W - R - 12, H - B + 36); g.fillText('A', 6, T + 12);
        const path = (pts) => { g.beginPath(); pts.forEach(([v, i], n) => (n ? g.lineTo(X(v), Y(i)) : g.moveTo(X(v), Y(i)))); g.stroke(); };
        // STC reference (dashed)
        g.setLineDash([7, 6]); g.strokeStyle = '#9aa7b4'; g.lineWidth = 2; path(ref.pts); g.setLineDash([]);
        g.fillStyle = '#7b8794'; g.fillText('STC', X(ref.voc) - 40, Y(ref.isc) - 6 < T + 14 ? T + 14 : Y(ref.isc) - 6);
        // power rectangle under the operating point
        const on = r.dcW > 0;
        if (on) { g.fillStyle = 'rgba(245, 165, 36, .22)'; g.fillRect(X(0), Y(r.dcI), X(r.dcV) - X(0), Y(0) - Y(r.dcI)); }
        // live curve
        if (cur.isc > 0.01) { g.strokeStyle = '#d98a00'; g.lineWidth = 4; path(cur.pts); }
        if (on) {
          g.fillStyle = '#c7372b'; g.beginPath(); g.arc(X(r.dcV), Y(r.dcI), 8, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#1d2b38'; g.font = '600 17px Poppins, "Noto Sans Gujarati", sans-serif';
          g.fillText('MPP', X(r.dcV) + 12, Y(r.dcI) - 8);
          g.font = '600 20px Poppins, "Noto Sans Gujarati", sans-serif';
          const lbl = `${fmt(r.dcW)} W`; const tw = g.measureText(lbl).width;
          if (X(r.dcV) - X(0) > tw + 16 && Y(0) - Y(r.dcI) > 40) g.fillText(lbl, X(0) + (X(r.dcV) - X(0) - tw) / 2, (Y(r.dcI) + Y(0)) / 2 + 7);
        }
        g.font = '600 15px Poppins, "Noto Sans Gujarati", sans-serif'; g.fillStyle = '#1d2b38';
        if (cur.isc > 0.01) {
          g.fillText(`Isc ${fmt(cur.isc, 1)} A`, X(0) + 8, Math.max(T + 14, Y(cur.isc) - 7));
          g.fillText(`Voc ${fmt(cur.voc, 0)} V`, Math.min(X(cur.voc) - 44, W - R - 88), Y(0) - 8);
        }
      },
    };
  },

  // s07: two goals side by side. "Now" rewards pointing at the sun; "whole day" shows why a fixed array faces south
  // at a tilt close to the latitude (a position that wins in the morning loses over the day).
  orientGoals(ctx) {
    const nowL = h('p', { class: 'goal-l' }), nowBar = h('div', { class: 'bar' }, h('div', { class: 'bar-fill' }));
    const dayL = h('p', { class: 'goal-l' }), dayBar = h('div', { class: 'bar' }, h('div', { class: 'bar-fill' }));
    const tip = h('p', { class: 'insight' });
    return {
      el: card('c.goals', nowL, nowBar, dayL, dayBar, tip),
      update(app) {
        const r = app.roof;
        const sim = app.state.sim;
        const att = r.attainable.cos;
        const pct = att > 0 && sim.env.irradiance > 0 ? Math.min(100, (r.poa / (sim.env.irradiance * att)) * 100) : 0;
        nowL.replaceChildren(t('c.goalNow', { time: fmtHour(sim.env.hour) }), h('b', {}, `${fmt(pct)}%`));
        nowBar.firstChild.style.width = `${pct}%`;
        nowBar.firstChild.classList.toggle('ok', pct >= 97);
        const best = bestFixedDay();
        const kwh = dayEnergyKWh(sim.rack.tilt, sim.rack.azimuth);
        const dp = Math.min(100, (kwh / best.kWh) * 100);
        dayL.replaceChildren(t('c.goalDay', { kwh: fmt(kwh, 1) }), h('b', {}, `${fmt(dp)}%`));
        dayBar.firstChild.style.width = `${dp}%`;
        dayBar.firstChild.classList.toggle('ok', dp >= 98);
        const tk = app.state.progress.tasks;
        tip.textContent = tk.dayBest ? t('c.goalDayTip', { lat: REF.latitude }) : '';
        tip.hidden = !tk.dayBest;
        const patch = {};
        if (pct >= 97 && !tk.orientChallenge && r.sun.elevation > 0) patch.orientChallenge = true;
        if (dp >= 98 && !tk.dayBest) patch.dayBest = true;
        if (Object.keys(patch).length) queueMicrotask(() => app.progress((p) => Object.assign(p.tasks, patch)));
      },
    };
  },

  // Guided installation (s00 / d0): step checklist + the one control the current step needs
  build(ctx) {
    const list = h('ol', { class: 'bsteps' });
    const ctl = h('div', { class: 'bctl' });
    const el = card('b.steps', list, ctl);
    let key = null;
    return {
      el,
      update(app) {
        const b = app.state.build;
        if (!b) return;
        const v = buildView(b);
        const n = buildStepCount(b);
        const k = `${app.state.lang}|${b.done.join()}|${b.tilt}|${b.measured.join()}|${b.switches.join()}|${b.complete}`;
        if (k === key) return;
        key = k;
        const names = b.mode === 'demo' ? ['bs.d1', 'bs.d2', 'bs.d3'] : Array.from({ length: n }, (_, i) => `bs.${i + 1}`);
        list.replaceChildren(...names.map((nm, i) => {
          const st = i + 1 < v.step ? 'done' : i + 1 === v.step ? 'now' : '';
          return h('li', { class: st, 'aria-current': st === 'now' ? 'step' : null }, h('span', { class: 'bdot' }), t(nm));
        }));
        const cur = v.cur;
        const kids = [];
        if (cur?.kind === 'tilt') {
          kids.push(h('div', { class: 'chips' }, TILT_CHOICES.map((d) => h('button', {
            class: `chip ${b.tilt === d ? 'sel' : ''}`, type: 'button', onclick: () => chooseTilt(ctx, d),
          }, `${d}°`))));
        }
        if (cur?.kind === 'measure' || (b.measured.length && !b.complete && b.mode !== 'demo' && v.step <= 9)) {
          for (const s of TESTS) {
            const done = b.measured.includes(s);
            const read = typeof s === 'number' ? t('b.meas.val', { n: s, v: fmt(2 * MODULE_VOC, 0) }) : t(`b.test.${s}`, { v: fmt(TEST_READINGS[s], s === 'earth' ? 1 : 0) });
            const label = typeof s === 'number' ? t('b.meas.btn', { n: s }) : t(`b.test.${s}.btn`);
            kids.push(done
              ? h('p', { class: 'bread ok' }, read)
              : cur?.kind === 'measure' ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => measureString(ctx, s) }, label) : null);
          }
        }
        if (cur?.kind === 'switch') {
          // buttons in board order (left to right on the wall), not in the answer order; the number appears once pressed
          kids.push(h('div', { class: 'bsw' }, [['dc', 'b.sw.dc'], ['inv', 'b.sw.inv'], ['ac', 'b.sw.ac']].map(([sw, lbl]) => {
            const n = b.switches.indexOf(sw);
            return h('button', { class: `swbtn ${n >= 0 ? 'on' : ''}`, type: 'button', 'aria-pressed': String(n >= 0), onclick: () => pressSwitch(ctx, sw) }, h('i', {}, n >= 0 ? String(n + 1) : ''), t(lbl));
          })));
        }
        if (b.complete && b.mode !== 'demo') kids.push(h('p', { class: 'insight' }, t('b.shut')));
        ctl.replaceChildren(...kids.filter(Boolean));
        ctl.hidden = !ctl.children.length;
      },
    };
  },

  hazardList(ctx) {
    const btns = HAZARDS.map((hz) => h('button', { class: 'listbtn', type: 'button', onclick: () => ctx.story.selectHazard(hz) }, h('span', { class: 'dot' }), t(`hazard.${hz}`)));
    return {
      el: card('c.hazards', h('div', { class: 'list' }, btns)),
      update(app) {
        const found = app.state.progress.hazards || [];
        btns.forEach((b, i) => { b.classList.toggle('done', found.includes(HAZARDS[i])); b.classList.toggle('sel', app.state.selected === `hazard:${HAZARDS[i]}`); });
      },
    };
  },

  componentList(ctx) {
    const items = COMPONENTS;
    const btns = items.map((c) => h('button', { class: 'listbtn', type: 'button', onclick: () => ctx.story.handlePick(`component:${c}`) }, h('span', { class: 'dot' }), t(`comp.${c}`)));
    return {
      el: card('c.components', h('div', { class: 'list' }, btns)),
      update(app) {
        btns.forEach((b, i) => { b.classList.toggle('done', app.state.progress.components.includes(items[i])); b.classList.toggle('sel', app.state.selected === `component:${items[i]}`); });
      },
    };
  },

  hierarchy(ctx) {
    const btns = LEVELS.map((l, i) => h('button', { class: 'levelbtn', type: 'button', onclick: () => ctx.story.showLevel(l) }, h('span', { class: 'lvl-n' }, String(i + 1)), t(`h.${l}`)));
    return {
      el: card('c.hierarchy', h('div', { class: 'levels' }, btns)),
      update(app) { btns.forEach((b, i) => { b.classList.toggle('done', app.state.progress.levels.includes(LEVELS[i])); b.classList.toggle('sel', app.state.selected === LEVELS[i]); }); },
    };
  },

  explode(ctx) {
    const s = slider({
      key: 'c.explode', min: 0, max: 1, step: 0.01, get: (app) => app.state.explode,
      set: (app, v) => { app.set({ explode: v }); if (v > 0.6) app.progress((p) => { p.tasks.exploded = true; }); },
      format: (v) => `${fmt(v * 100)}%`,
    });
    s.bind(ctx);
    const zoom = h('button', { class: 'btn ghost', type: 'button' });
    zoom.addEventListener('click', () => {
      const on = !ctx.app.state.cellZoom;
      ctx.app.set({ cellZoom: on, info: on ? { title: 'layer.cells', body: 'xs.stylised' } : null });
      ctx.world.focus(on ? 'cell' : 'inspect');
      if (on) ctx.app.progress((p) => { p.tasks.cellZoom = true; });
    });
    return {
      el: card(null, s.el, zoom),
      update(app) { s.update(app); zoom.textContent = t(app.state.cellZoom ? 'c.cellZoomOff' : 'c.cellZoom'); },
    };
  },

  layers(ctx) {
    const names = ['glass', 'encapF', 'cells', 'encapR', 'backsheet', 'frame', 'jbox'];
    const btns = names.map((n) => h('button', { class: 'listbtn', type: 'button', onclick: () => ctx.story.handlePick(`layer:${n}`) }, h('span', { class: 'dot' }), t(`layer.${n}`)));
    return {
      el: card('c.layers', h('div', { class: 'list' }, btns)),
      update(app) { btns.forEach((b, i) => { b.classList.toggle('done', app.state.progress.layers.includes(names[i])); b.classList.toggle('sel', app.state.selected === `layer:${names[i]}`); }); },
    };
  },

  sections(ctx) {
    const btns = SECTIONS.map((s) => h('button', { class: 'listbtn', type: 'button', onclick: () => ctx.story.selectSection(s) }, h('span', { class: 'dot' }), t(`route.${s}`)));
    return {
      el: card('c.sections', h('div', { class: 'list two' }, btns)),
      update(app) { btns.forEach((b, i) => { b.classList.toggle('done', app.state.progress.sections.includes(SECTIONS[i])); b.classList.toggle('sel', app.state.selected === `route:${SECTIONS[i]}`); }); },
    };
  },

  waveform(ctx) {
    const c = h('canvas', { width: 560, height: 220, class: 'graph', role: 'img', 'aria-label': `${t('c.waveDC')} / ${t('c.waveAC')}` });
    const eff = h('div', { class: 'stats' });
    let phase = 0;
    const w = {
      el: card(null, c, eff),
      update(app) {
        const r = app.roof;
        eff.replaceChildren(
          h('div', { class: 'stat' }, h('div', { class: 'stat-l' }, t('r.dcPower')), h('div', { class: 'stat-v' }, `${fmt(r.dcW)} W`)),
          h('div', { class: 'stat' }, h('div', { class: 'stat-l' }, t('r.acPower')), h('div', { class: 'stat-v' }, `${fmt(r.acW)} W`)),
          h('div', { class: 'stat' }, h('div', { class: 'stat-l' }, t('r.efficiency')), h('div', { class: 'stat-v' }, `${fmt(REF.inverterEff * 100)}%`)),
          h('div', { class: 'stat' }, h('div', { class: 'stat-l' }, t('r.loss')), h('div', { class: 'stat-v' }, `${fmt(Math.max(0, r.dcW - r.acW))} W`)),
        );
        w.draw(app);
      },
      tick(app) { phase += app.state.reducedMotion ? 0 : 0.04; w.draw(app); },
      draw(app) {
        const r = app.roof;
        const g = c.getContext('2d');
        const W = c.width, H = c.height;
        g.clearRect(0, 0, W, H);
        const half = H / 2;
        g.font = '600 18px Inter, "Noto Sans Gujarati", sans-serif';
        // DC panel
        g.fillStyle = '#5b6b78'; g.fillText(t('c.waveDC'), 10, 20);
        g.strokeStyle = '#d8dee3'; g.beginPath(); g.moveTo(10, half - 20); g.lineTo(W - 10, half - 20); g.stroke();
        const dcY = half - 20 - Math.min(70, (r.dcV / 80) * 70);
        g.strokeStyle = '#e9b54b'; g.lineWidth = 4; g.beginPath(); g.moveTo(10, dcY); g.lineTo(W - 10, dcY); g.stroke();
        g.fillStyle = '#1d2b38'; g.fillText(`${fmt(r.dcV, 1)} V DC`, W - 130, dcY - 6);
        // AC panel
        const mid = H - 55;
        g.lineWidth = 1; g.fillStyle = '#5b6b78'; g.fillText(t('c.waveAC'), 10, half + 18);
        g.strokeStyle = '#d8dee3'; g.beginPath(); g.moveTo(10, mid); g.lineTo(W - 10, mid); g.stroke();
        const amp = r.acW > 0 ? 34 : 0;
        g.strokeStyle = '#335c80'; g.lineWidth = 4; g.beginPath();
        for (let x = 10; x <= W - 10; x += 3) { const y = mid - amp * Math.sin((x / 45) + phase); x === 10 ? g.moveTo(x, y) : g.lineTo(x, y); }
        g.stroke();
        g.fillStyle = '#1d2b38'; g.fillText(r.acW > 0 ? '230 V AC' : '0 V AC', W - 110, mid - 38);
        g.lineWidth = 1;
      },
    };
    return w;
  },

  wiring(ctx) {
    const help = h('p', { class: 'muted small' }, t('c.wiringHelp'));
    const sel = h('p', { class: 'sel-term' });
    const msg = h('p', { class: 'topo', role: 'status', 'aria-live': 'polite' });
    const termWrap = h('div', { class: 'terms' });
    const clear = h('button', { class: 'btn ghost', type: 'button' }, t('btn.clear'));
    const virt = h('p', { class: 'muted small' }, t('topo.virtual'));
    const win = h('p', { class: 'muted small' });
    let built = null;
    const el = card('c.terminals', help, termWrap, sel, msg, clear, win, virt);
    return {
      el,
      update(app) {
        const st = app.state;
        const mode = st.wiringMode;
        clear.onclick = () => app.clearWiring(mode);
        const ids = mode === 'bench' ? BENCH_MODULE_IDS : ROOF_MODULE_IDS;
        if (built !== mode) {
          built = mode;
          const name = (id) => (mode === 'bench' ? (id === 'B1' ? 'A' : 'B') : id);
          const terms = [...ids.flatMap((id) => [`${id}+`, `${id}-`]), 'L+', 'L-'];
          termWrap.replaceChildren(...terms.map((term) => {
            const lab = term.startsWith('L') ? `IN ${term[1] === '+' ? '+' : '−'}` : `${name(term.slice(0, -1))} ${term.endsWith('+') ? '+' : '−'}`;
            const b = h('button', { class: `term ${term.endsWith('+') ? 'pos' : 'neg'}`, type: 'button', 'data-term': term, onclick: () => ctx.story.handlePick(`term:${mode}:${term}`) }, lab);
            return b;
          }));
        }
        for (const b of termWrap.children) b.classList.toggle('sel', b.dataset.term === st.wiringSelected);
        sel.textContent = st.wiringSelected ? t('c.connectSelected', { t: st.wiringSelected.replace('L', 'IN ').replace('-', '−') }) : '';
        const topo = mode === 'bench' ? app.bench.topology : app.roof.topology;
        const wm = st.wiringMessage;
        if (wm) { msg.textContent = t(wm); msg.className = 'topo warn'; }
        else if (topo.valid) { msg.textContent = t('topo.ok', { s: topo.series, p: topo.parallel }); msg.className = 'topo ok'; }
        else { msg.textContent = t(`topo.${topo.code}`); msg.className = topo.code === 'empty' || topo.code === 'incomplete' || topo.code === 'unused' ? 'topo' : 'topo warn'; }
        win.textContent = mode === 'roof' ? t('c.inverterWindow', { min: REF.inverterVmin, max: REF.inverterVmax }) : '';
      },
    };
  },

  benchReadings(ctx) {
    const v = stat('r.vi', true), p = stat('r.dcPower', true);
    const table = h('table', { class: 'tbl' });
    return {
      el: card(null, h('div', { class: 'stats' }, v.el, p.el), table),
      update(app) {
        const b = app.bench;
        v.v.textContent = b.valid ? `${fmt(b.dcV, 1)} V · ${fmt(b.dcI, 2)} A` : '— V · — A';
        p.v.textContent = b.valid ? `${fmt(b.dcW)} W` : '— W';
        const rec = app.state.progress.tasks;
        const row = (k, r) => h('tr', {}, h('th', {}, t(k)), h('td', {}, r ? `${fmt(r.v, 1)} V` : '–'), h('td', {}, r ? `${fmt(r.i, 2)} A` : '–'), h('td', {}, r ? `${fmt(r.p)} W` : '–'));
        table.replaceChildren(row('topo.series', rec.benchSeries), row('topo.parallel', rec.benchParallel));
      },
    };
  },

  site(ctx) {
    const btns = ['A', 'B'].map((s) => h('button', { class: 'chip small', type: 'button', onclick: () => ctx.app.updateSim((x) => { x.rack.site = s; }) }, t(`c.site${s}`)));
    return {
      el: card('c.site', h('div', { class: 'chips' }, btns)),
      update(app) { btns.forEach((b, i) => b.classList.toggle('on', app.state.sim.rack.site === ['A', 'B'][i])); },
    };
  },

  shadeCases(ctx) {
    const cases = [
      ['c.shade.none', (x) => { x.env.hour = 12; x.env.irradiance = 1000; x.rack.site = 'A'; }],
      ['c.shade.cloud', (x) => { x.env.hour = 12; x.env.irradiance = 450; x.rack.site = 'A'; }],
      ['c.shade.local', (x) => { x.env.hour = 14.5; x.env.irradiance = 1000; x.rack.site = 'A'; }],
      ['c.shade.substring', (x) => { x.env.hour = 15.25; x.env.irradiance = 1000; x.rack.site = 'A'; }],
    ];
    const btns = cases.map(([k, f]) => h('button', { class: 'chip small', type: 'button', onclick: () => ctx.app.updateSim(f) }, t(k)));
    return { el: card('c.shadeCases', h('div', { class: 'chips' }, btns)), update() {} };
  },

  shadeStats(ctx) {
    const a = h('p', {}), b = h('p', {}), c = h('p', {});
    return {
      el: card(null, a, b, c),
      update(app) {
        const r = app.roof;
        const n = r.shade.reduce((acc, m) => acc + m.reduce((x, y) => x + y, 0), 0);
        a.textContent = t('c.shadedCells', { n: fmt(n, 1), pct: fmt((n / 240) * 100, 1) });
        const exp = app.expected.dcW;
        const loss = exp > 0 ? Math.max(0, (1 - r.dcW / exp) * 100) : 0;
        b.textContent = t('c.powerLoss', { pct: fmt(loss) });
        b.className = loss > 5 ? 'warn' : '';
        const bp = r.strings.flatMap((s) => s.bypassed.map((x) => t('misc.group', { m: x.module, g: x.index + 1 })));
        // A string with so many shaded cell groups that bypassing them would drop it below the inverter's
        // voltage: no diode conducts, and the whole string is held back by its weakest cells.
        const top = Math.max(...r.strings.map((s) => s.I), 0);
        const weak = n > 0 && !bp.length ? r.strings.findIndex((s) => !s.open && s.I < top * 0.6) : -1;
        c.textContent = bp.length ? t('c.bypassOn', { list: bp.join(', ') }) : weak >= 0 ? t('c.stringWeak', { n: weak + 1 }) : t('c.bypassNone');
        c.className = weak >= 0 ? 'warn' : '';
      },
    };
  },

  xrayToggle(ctx) {
    const tg = toggleBtn('ov.xray', (app) => app.state.overlays.xray, (app, v) => app.setOverlay('xray', v));
    tg.bind(ctx);
    return { el: card(null, tg.el), update: tg.update }; // the colour legend appears at the top of the scene when X-ray is on
  },

  thermalToggle(ctx) {
    const tg = toggleBtn('ov.thermal', (app) => app.state.overlays.thermal, (app, v) => app.setOverlay('thermal', v));
    tg.bind(ctx);
    return { el: card(null, tg.el, h('p', { class: 'muted small' }, t('c.thermalLegend'))), update: tg.update };
  },

  mission(ctx) {
    const toolBtns = TOOLS.map((tool) => h('button', { class: 'toolbtn', type: 'button', onclick: () => {
      useTool(ctx.app, tool);
      if (tool === 'visual') ctx.world.focus('array');
      if (tool === 'inverter') ctx.world.focus('equipment');
      if (tool === 'thermal') ctx.world.focus('array');
    } }, t(`tool.${tool}`)));
    const evidence = h('ol', { class: 'evidence', 'aria-live': 'polite' });
    const dxSel = h('select', { 'aria-label': t('m.diagnose') }, h('option', { value: '' }, t('m.choose')), DIAGNOSES.map((d) => h('option', { value: d }, t(`dx.${d}`))));
    const dxBtn = h('button', { class: 'btn', type: 'button', onclick: () => dxSel.value && submitDiagnosis(ctx.app, dxSel.value) }, t('m.submitDx'));
    const rmSel = h('select', { 'aria-label': t('m.remedy') }, h('option', { value: '' }, t('m.choose')), REMEDIES.map((d) => h('option', { value: d }, t(`rm.${d}`))));
    const rmBtn = h('button', { class: 'btn', type: 'button', onclick: () => rmSel.value && applyRemedy(ctx.app, rmSel.value) }, t('m.applyRemedy'));
    const dxBox = h('div', { class: 'dx' }, h('label', {}, t('m.diagnose')), dxSel, dxBtn);
    const rmBox = h('div', { class: 'dx' }, h('label', {}, t('m.remedy')), rmSel, rmBtn);
    const fb = h('p', { class: 'fb', role: 'status', 'aria-live': 'polite' });
    const remaining = h('p', { class: 'muted small' });
    const result = h('div', { class: 'result' });
    const toolsCard = card('m.tools', h('div', { class: 'tools' }, toolBtns)), evCard = card('m.evidence', evidence);
    const realWorld = h('p', { class: 'muted small' }, t('m.realWorld'));
    const el = h('div', {}, toolsCard, evCard, card(null, dxBox, rmBox, fb, remaining, result, realWorld));
    return {
      el,
      update(app) {
        const m = app.state.mission;
        if (!m) return;
        toolBtns.forEach((b, i) => b.classList.toggle('done', m.toolsUsed.includes(TOOLS[i])));
        if (evidence.childElementCount !== m.evidence.length) {
          evidence.replaceChildren(...(m.evidence.length ? m.evidence.map((e) => h('li', {}, h('b', {}, t(`tool.${e.tool}`)), ' — ', e.text)) : [h('li', { class: 'muted' }, t('m.noEvidence'))]));
          evidence.scrollTop = evidence.scrollHeight;
        }
        // once solved, the result is the story: the tools go away (and at the stall, the evidence list too)
        const done = m.stage === 'done';
        toolsCard.hidden = done;
        evCard.hidden = done && app.state.mode === 'demo';
        realWorld.hidden = done && app.state.mode === 'demo';
        dxBox.hidden = m.stage !== 'investigate';
        rmBox.hidden = m.stage !== 'remedy';
        if (m.stage !== 'investigate') dxSel.value = '';
        fb.textContent = m.feedback ? t(m.feedback.key) : '';
        fb.className = `fb ${m.feedback?.kind || ''}`;
        const left = m.faults.filter((f) => !f.remedied).length;
        remaining.textContent = m.stage === 'done' ? '' : t('m.issues', { n: left });
        if (m.stage === 'done' && m.after) {
          const max = Math.max(m.before.dc, m.after.dc, m.after.expected, 1);
          const barRow = (k, v, cls) => h('div', { class: 'ba' }, h('span', {}, t(k)), h('div', { class: 'bar' }, h('div', { class: `bar-fill ${cls}`, style: { width: `${(v / max) * 100}%` } })), h('b', {}, `${fmt(v)} W`));
          result.replaceChildren(barRow('m.before', m.before.dc, 'warn'), barRow('m.after', m.after.dc, 'ok'), barRow('r.expected', m.after.expected, ''));
        } else result.replaceChildren();
      },
    };
  },

  reportBtn(ctx) {
    const b = h('button', { class: 'btn', type: 'button', onclick: () => ctx.app.set({ reportOpen: true }) }, t('btn.report'));
    return { el: h('div', { class: 'card-inline' }, b), update() {} };
  },
};

// ---------------------------------------------------------------------------------- canvas helpers
function axes(g, W, H, pad, xu, yu, xr, yr) {
  g.strokeStyle = '#c1cbd0';
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(pad, 8); g.lineTo(pad, H - pad); g.lineTo(W - 8, H - pad); g.stroke();
  g.fillStyle = '#5b6b78';
  g.font = '15px Inter, sans-serif';
  g.fillText(`${xr[0]}`, pad - 4, H - pad + 18);
  g.fillText(`${xr[1]} ${xu}`, W - 60, H - pad + 18);
  g.fillText(`${yr[1]}`, 0, 20);
  g.fillText(yu, 4, H - pad - 4);
}

function drawLine(c, data, max, color, unit) {
  const g = c.getContext('2d');
  const W = c.width, H = c.height, pad = 34;
  g.clearRect(0, 0, W, H);
  axes(g, W, H, pad, 's', unit, [0, 40], [0, max]);
  if (!data.length) return;
  g.strokeStyle = color;
  g.lineWidth = 3;
  g.beginPath();
  const n = 160;
  data.forEach((v, i) => {
    const x = pad + ((i + (n - data.length)) / (n - 1)) * (W - pad - 10);
    const y = H - pad - (Math.min(max, v) / max) * (H - pad - 12);
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  });
  g.stroke();
  const last = data[data.length - 1];
  g.fillStyle = '#1d2b38';
  g.font = '600 20px Inter, sans-serif';
  g.fillText(`${fmt(last)} W`, W - 110, 24);
}

export { defaultSimState };
