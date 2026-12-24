// Swiftee: the trainer assistant drawer (reference: swiftee.js). Works fully offline from approved bilingual scripts
// (strings.json sw.*); it never invents numbers: every value in a reply is read from OUR engine. It acts only through the
// controlled API below (also exposed as window.SolarLab for an LMS or an online model:
// window.SwifteeAdapter = async ({ text, state, lang }) => reply | null).
import { state } from './state.js';
import { t, say } from './audio.js';
import { F, set } from './fstate.js';
import * as lab from './lab.js';
import { CFUS } from './cfu.js';
import { sfx } from './sfx.js';

const INTENTS = [
  ['solar', ['solar energy', 'સૌર ઊર્જા', 'explain solar', 'what is solar']],
  ['how', ['how solar', 'panels work', 'panel work', 'કેવી રીતે કામ', 'photovoltaic', 'inside', 'અંદર']],
  ['series', ['series', 'parallel', 'શ્રેણી', 'સમાંતર', 'connection', 'જોડાણ']],
  ['shade', ['shade', 'shadow', 'shaded', 'છાયો', 'પડછાયો', 'છાયા']],
  ['clouds', ['cloud', 'વાદળ', 'irradiance', 'ઇરેડિયન્સ', 'weather', 'હવામાન']],
  ['trouble', ['troubleshoot', 'fault', 'ખામી', 'ટ્રબલશૂટિંગ', 'task', 'કાર્ય']],
  ['challenge', ['challeng', 'harder', 'પડકાર', 'difficult']],
  ['question', ['question', 'quiz', 'પ્રશ્ન', 'cfu']],
  ['thermal', ['thermal', 'hotspot', 'હોટસ્પોટ', 'થર્મલ', 'temperature', 'તાપમાન']],
  ['safety', ['safety', 'hazard', 'સલામતી', 'જોખમ']],
  ['hint', ['hint', 'help', 'સંકેત', 'મદદ', 'stuck']],
  ['reading', ['reading', 'રીડિંગ', 'value', 'current', 'voltage', 'વોલ્ટેજ', 'પ્રવાહ', 'explain this', 'સમજાવો આ']],
];
export const matchIntent = text => { const s = text.toLowerCase(); const hit = INTENTS.find(([, kw]) => kw.some(k => s.includes(k))); return hit ? hit[0] : null; };
const SCENARIO = { install: 's00', 'test-switch-on': 's00t', intro: 's01', safety: 's02', components: 's03', hierarchy: 's04', 'module-inspection': 's05', irradiance: 's06', orientation: 's07',
  'series-parallel': 's08', array: 's09', 'partial-shade': 's10', temperature: 's11', 'energy-route': 's12', troubleshooting: 's13', assessment: 's14' };
const CHIPS = ['sw.chip.solar', 'sw.chip.series', 'sw.chip.clouds', 'sw.chip.how', 'sw.chip.shade', 'sw.chip.question', 'sw.chip.trouble', 'sw.chip.reading', 'sw.chip.challenge'];
const clamp = (v, a, b) => Math.min(b, Math.max(a, Number(v)));
const n0 = v => Math.round(v || 0).toLocaleString('en-IN');

export class Swiftee {
  constructor(flow) { this.flow = flow; this.api = this.makeApi(); if (typeof window !== 'undefined') window.SolarLab = this.api; }
  tl(lang, k, o = {}) { const S = state.S || {}; const s = (S[lang] && S[lang][k]) ?? (S.en && S.en[k]) ?? k; return String(s).replace(/\{(\w+)\}/g, (_, x) => o[x] ?? ''); }
  tt(k, o, lang) { return this.tl(lang || state.lang, k, o); }
  push(from, text) { set({ messages: [...F.messages, { from, text }].slice(-40) }); }
  say(k, o) { const text = this.tt(k, o); this.push('swiftee', text); }
  async ask(text, { forceLang } = {}) {
    set({ swifteeOpen: true }); this.push('user', text);
    if (window.SwifteeAdapter) {
      try { const r = await window.SwifteeAdapter({ text, state: this.api.getSimulationState(), lang: state.lang }); if (r) { this.push('swiftee', r); return; } }
      catch (e) { console.warn('Swiftee adapter failed, using offline scripts', e); }
    }
    const reply = this.respond(matchIntent(text), forceLang);
    if (reply) { this.push('swiftee', reply); if (forceLang && forceLang !== state.lang) return; say(null, reply); }
  }
  respond(intent, lang) {
    const tt = (k, o) => this.tt(k, o, lang), demo = F.mode === 'demo', api = this.api, inMission = !!F.mission && F.role !== 'trainer';
    const o = () => lab.refreshNow();
    switch (intent) {
      case 'solar': return tt('sw.r.solar');
      case 'series': if (!demo) api.loadScenario('series-parallel'); return tt('sw.r.series');
      case 'how': if (!demo) api.loadScenario('module-inspection'); return tt('sw.r.how');
      case 'clouds': { if (!demo) api.loadScenario('irradiance'); api.setIrradiance(450); const x = o(); return tt('sw.r.clouds', { g: n0(lab.get().gPOA ?? x.poa.poaGlobal), dc: n0(x.pvAvail) }); }
      case 'shade': { if (!demo) api.loadScenario('partial-shade'); const st = this.flow.list && F.idx; void st; api.setTimeOfDay(this.shadeHour()); const x = o(); return tt('sw.r.shade', { dc: n0(x.pDC), exp: n0(lab.lab.sys.expectedNow().pDC) }); }
      case 'question': { const s = this.flow.step, id = (s.cfus || [])[0] || Object.keys(CFUS).find(k => !(F.progress.cfu[k] && F.progress.cfu[k].correct)); if (!id) return tt('sw.unknown'); if ((s.cfus || []).includes(id)) this.flow.openCfu(id); return tt('sw.r.question') + ' ' + tt(CFUS[id].q); }
      case 'trouble': if (demo) return tt('demo.6'); api.loadScenario('troubleshooting'); return tt('sw.r.trouble');
      case 'challenge': set({ hintsReduced: true }); return tt('sw.r.challenge');
      case 'safety': if (!demo) api.loadScenario('safety'); return tt('sw.r.safety');
      case 'thermal': if (inMission) return tt('sw.r.hidden', { hint: '' }); api.showThermalView(true); return tt('sw.r.thermal');
      case 'hint': {
        if (inMission) { const f = F.mission.faults.find(x => !x.remedied); return tt('sw.r.hidden', { hint: F.hintsReduced ? '' : tt(f ? 'hint.' + f.id : 'hint.generic') }); }
        const s = this.flow.step, ins = typeof s.instr === 'function' ? s.instr() : { key: s.instr || s.id + '.instr' };
        return tt('sw.r.hint', { hint: F.cfuOpen ? tt(CFUS[F.cfuOpen.id].hint) : tt(ins.key, ins.vars) });
      }
      case 'reading': {
        const x = o(), test = lab.get().gPOA != null, dc = test ? x.pvAvail : x.pDC;
        const extra = x.pAC <= .5 ? tt('sw.r.readingNoAC') : tt('sw.r.readingLow', { pct: n0(dc / 4320 * 100) });
        return tt('sw.r.reading', { poa: n0(x.poa.poaGlobal), t: n0(x.tMod), v: (Math.round(x.vDC * 10) / 10).toFixed(1), i: x.iDC.toFixed(2), dc: n0(dc), ac: n0(x.pAC), extra });
      }
      default: return tt('sw.unknown');
    }
  }
  shadeHour() { try { return lab.bestTankShadow().hour; } catch (e) { return 8; } }

  // ---- drawer -------------------------------------------------------------------------------------------------------------------
  mount(el, btn) {
    this.el = el; this.btn = btn; if (!el) return;
    if (btn) btn.onclick = () => { sfx('tap'); set({ swifteeOpen: !F.swifteeOpen }); };
    this.built = '';
  }
  render() {
    const el = this.el; if (!el) return;
    el.hidden = !F.swifteeOpen; if (this.btn) { this.btn.classList.toggle('on', !!F.swifteeOpen); this.btn.setAttribute('aria-pressed', String(!!F.swifteeOpen)); this.btn.title = t('btn.swiftee'); this.btn.setAttribute('aria-label', t('btn.swiftee')); }
    if (!F.swifteeOpen) return;
    if (this.built !== state.lang) {
      this.built = state.lang; el.innerHTML = '';
      const head = document.createElement('div'); head.className = 'drawer-head';
      const b = document.createElement('b'); b.textContent = t('sw.title');
      const x = document.createElement('button'); x.className = 'x'; x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', t('btn.close')); x.onclick = () => set({ swifteeOpen: false });
      head.append(b, x);
      const off = document.createElement('p'); off.className = 'muted small'; off.textContent = t('sw.offline');
      this.msgs = document.createElement('div'); this.msgs.className = 'sw-msgs'; this.msgs.setAttribute('role', 'log'); this.msgs.setAttribute('aria-live', 'polite');
      const chips = document.createElement('div'); chips.className = 'chips sw-chips';
      CHIPS.forEach(k => { const c = document.createElement('button'); c.className = 'chip small'; c.type = 'button'; c.textContent = t(k); c.onclick = () => { sfx('tap'); this.ask(t(k)); }; chips.append(c); });
      const form = document.createElement('form'); form.className = 'sw-form';
      const inp = document.createElement('input'); inp.type = 'text'; inp.placeholder = t('sw.placeholder'); inp.setAttribute('aria-label', t('sw.placeholder'));
      const send = document.createElement('button'); send.className = 'btn small'; send.type = 'submit'; send.textContent = t('btn.send');
      form.append(inp, send); form.onsubmit = e => { e.preventDefault(); const v = inp.value.trim(); if (v) { this.ask(v); inp.value = ''; } };
      el.append(head, off, this.msgs, chips, form); this.count = -1;
    }
    const msgs = F.messages.length ? F.messages : [{ from: 'swiftee', text: t('sw.hello') }];
    if (msgs.length !== this.count) {
      this.count = msgs.length;
      this.msgs.replaceChildren(...msgs.map(m => { const d = document.createElement('div'); d.className = 'msg ' + m.from; d.textContent = m.text; return d; }));
      this.msgs.scrollTop = this.msgs.scrollHeight;
    }
  }

  // ---- controlled action interface (validated, clamped; the stall route is locked) ------------------------------------------------
  makeApi() {
    const flow = this.flow, ok = () => api.getSimulationState(), goTo = sid => { const i = flow.list().findIndex(s => s.id === sid); if (i >= 0 && i !== F.idx) flow.go(i); };
    const api = {
      scenarios: Object.keys(SCENARIO),
      loadScenario(id) { const sid = SCENARIO[id]; if (!sid) throw new Error('Unknown scenario ' + id); if (F.mode !== 'demo') goTo(sid); return ok(); },
      setIrradiance(v) { lab.set({ gPOA: clamp(v, 0, 1100) }); return ok(); },
      setCellTemperature(v) { lab.set({ tCell: clamp(v, 0, 80) }); return ok(); },
      setPanelTilt(v) { lab.set({ tilt: Math.round(clamp(v, 0, 60)) }); return ok(); },
      setPanelAzimuth(v) { lab.set({ az: Math.round(clamp(v, 90, 270)) }); return ok(); },
      setTimeOfDay(v) { lab.set({ hour: clamp(v, 6, 18) }); return ok(); },
      showThermalView(on = true) { lab.setThermal(!!on); set({ overlays: { ...F.overlays, thermal: !!on } }); return ok(); },
      startAssessment() { goTo('s14'); return ok(); },
      resetScenario() { flow.go(F.idx); return ok(); },
      getSimulationState() {
        const o = lab.lab.out || lab.refreshNow(), inp = lab.get(), s = flow.step, trainer = F.role === 'trainer';
        return {
          lessonId: s.id, learningObjective: s.id + '.title', selectedComponent: F.selected, language: state.lang,
          topology: { roof: F.roof.topo.valid ? F.roof.topo.series + 'S' + F.roof.topo.parallel + 'P' : (inp.topo || []).length ? (inp.topo[0].length + 'S' + inp.topo.length + 'P') : 'none', bench: F.bench.topo.valid ? F.bench.topo.series + 'S' + F.bench.topo.parallel + 'P' : F.bench.topo.code },
          environment: { date: { month: inp.month + 1, day: inp.day }, timeOfDay: inp.hour, sun: { azimuth: +o.sun.azimuth.toFixed(1), elevation: +(o.sun.apparentElevation ?? o.sun.elevation).toFixed(1) },
            planeOfArrayIrradiance: Math.round(o.poa.poaGlobal), cellTemperature: Math.round(o.tMod), tilt: inp.tilt, azimuth: inp.az, site: F.site },
          measurements: { dcV: +o.vDC.toFixed(1), dcI: +o.iDC.toFixed(2), dcW: Math.round(o.pDC), acW: Math.round(o.pAC), arrayMaxW: Math.round(o.pvAvail), inverterState: o.status, strings: [+o.iS1.toFixed(2), +o.iS2.toFixed(2)] },
          activeFaults: trainer ? o.faults : (F.mission ? F.mission.faults.filter(f => f.diagnosed).map(f => f.id) : []),
          attempts: Object.fromEntries(Object.entries(F.progress.cfu).map(([k, v]) => [k, { attempts: v.attempts, correct: v.correct }])),
          availableActions: ['loadScenario', 'setIrradiance', 'setCellTemperature', 'setPanelTilt', 'setPanelAzimuth', 'setTimeOfDay', 'showThermalView', 'startAssessment', 'resetScenario'],
          simulationNotice: 'Physics: pvlib-based single-diode model of 8 × 540 Wp modules (2 strings of 4), 4 kW inverter. Training values, not a design tool.',
        };
      },
    };
    return api;
  }
}
