// Swiftee integration: interprets simulation state, explains and guides. It never invents numbers —
// every value in a reply is read from the simulation — and it only acts through the validated action
// API below. Pre-authored bilingual scripts make it work fully offline (exhibition fallback).
// An online LLM can be plugged in via window.SwifteeAdapter = async ({text, state, lang}) => reply|null;
// the adapter receives getSimulationState() and must use the same action API.
import { t, tIn, fmt, getLang } from './i18n.js';
import { CFUS } from './cfu.js';
import { FAULTS } from './sim/faults.js';
import { startMission } from './mission.js';

const INTENTS = [
  { id: 'series', kw: ['series', 'parallel', 'શ્રેણી', 'સમાંતર', 'connection', 'જોડાણ'] },
  { id: 'clouds', kw: ['cloud', 'વાદળ', 'irradiance', 'ઇરેડિયન્સ', 'weather', 'હવામાન'] },
  { id: 'shade', kw: ['shade', 'shadow', 'shaded', 'છાયો', 'પડછાયો', 'છાયા'] },
  { id: 'how', kw: ['how solar', 'panels work', 'panel work', 'કેવી રીતે કામ', 'photovoltaic', 'inside', 'અંદર'] },
  { id: 'solar', kw: ['solar energy', 'સૌર ઊર્જા', 'explain solar', 'what is solar'] },
  { id: 'question', kw: ['question', 'quiz', 'પ્રશ્ન', 'cfu'] },
  { id: 'trouble', kw: ['troubleshoot', 'fault', 'ખામી', 'ટ્રબલશૂટિંગ', 'task', 'કાર્ય'] },
  { id: 'challenge', kw: ['challeng', 'harder', 'પડકાર', 'difficult'] },
  { id: 'reading', kw: ['reading', 'રીડિંગ', 'value', 'current', 'voltage', 'વોલ્ટેજ', 'પ્રવાહ', 'explain this', 'સમજાવો આ'] },
  { id: 'safety', kw: ['safety', 'hazard', 'સલામતી', 'જોખમ'] },
  { id: 'thermal', kw: ['thermal', 'hotspot', 'હોટસ્પોટ', 'થર્મલ', 'temperature', 'તાપમાન'] },
  { id: 'hint', kw: ['hint', 'help', 'સંકેત', 'મદદ', 'stuck'] },
];

export function matchIntent(text) {
  const s = text.toLowerCase();
  // order matters: more specific first
  for (const id of ['solar', 'how', 'series', 'shade', 'clouds', 'trouble', 'challenge', 'question', 'thermal', 'safety', 'hint', 'reading']) {
    const it = INTENTS.find((i) => i.id === id);
    if (it.kw.some((k) => s.includes(k))) return id;
  }
  return null;
}

export class Swiftee {
  constructor(ctx) {
    this.ctx = ctx;
    ctx.swiftee = this;
  }

  get app() { return this.ctx.app; }

  push(from, text) {
    const msgs = [...this.app.state.messages, { from, text }].slice(-40);
    this.app.set({ messages: msgs });
  }

  /** Swiftee speaks a dictionary line (caption + optional voice). */
  say(key, vars) {
    const text = t(key, vars);
    this.push('swiftee', text);
    this.ctx.ui.caption(text);
    this.speakIfVoice(text);
  }

  speakIfVoice(text, lang = getLang()) {
    if (!this.app.state.voice || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'gu' ? 'gu-IN' : 'en-IN';
    const v = speechSynthesis.getVoices().find((x) => x.lang?.toLowerCase().startsWith(lang === 'gu' ? 'gu' : 'en-in'));
    if (v) u.voice = v;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  async ask(text, { forceLang } = {}) {
    this.app.set({ swifteeOpen: true });
    this.push('user', text);
    if (window.SwifteeAdapter) {
      try {
        const reply = await window.SwifteeAdapter({ text, state: this.ctx.api.getSimulationState(), lang: getLang() });
        if (reply) { this.push('swiftee', reply); this.ctx.ui.caption(reply); this.speakIfVoice(reply); return; }
      } catch (e) { console.warn('Swiftee adapter failed, using offline scripts', e); }
    }
    const intent = matchIntent(text);
    this.app.log('swiftee', { intent });
    const reply = this.respond(intent, forceLang);
    if (reply) {
      this.push('swiftee', reply);
      this.ctx.ui.caption(reply);
      this.speakIfVoice(reply, forceLang || getLang());
    }
  }

  respond(intent, forceLang) {
    const { app, story, api } = this.ctx;
    const tt = (k, v) => (forceLang ? tIn(forceLang, k, v) : t(k, v));
    const learnerInMission = app.state.missionActive && app.state.role !== 'trainer';
    const demo = app.state.mode === 'demo';
    switch (intent) {
      case 'solar':
        return tt('sw.r.solar');
      case 'series':
        if (!demo) api.loadScenario('series-parallel');
        return tt('sw.r.series');
      case 'clouds': {
        if (!demo) api.loadScenario('irradiance');
        api.setIrradiance(450);
        app.updateSim((s) => { s.env.weather = 'cloudy'; });
        return tt('sw.r.clouds', { g: fmt(app.state.sim.env.irradiance), dc: fmt(app.roof.dcW) });
      }
      case 'how':
        if (!demo) api.loadScenario('module-inspection');
        return tt('sw.r.how');
      case 'shade': {
        if (!demo) api.loadScenario('partial-shade');
        api.setTimeOfDay(14.5);
        return tt('sw.r.shade', { dc: fmt(app.roof.dcW), exp: fmt(app.expected.dcW) });
      }
      case 'question': {
        const sc = story.scene;
        const id = (sc.cfus || [])[0] || this.nearestCfu();
        if (id) {
          if (sc.cfus?.includes(id)) story.openCfu(id);
          return `${tt('sw.r.question')} ${tt(CFUS[id].q)}`;
        }
        return tt('sw.unknown');
      }
      case 'trouble':
        if (demo) return tt('demo.6');
        api.loadScenario('troubleshooting');
        return tt('sw.r.trouble');
      case 'challenge': {
        app.set({ hintsReduced: true });
        if (app.state.mission && app.state.mission.stage !== 'done' && app.state.mode !== 'demo') {
          const used = app.state.mission.faults.map((f) => f.id);
          const extra = ['dust', 'highTemp', 'cloud'].find((f) => !used.includes(f));
          if (extra) {
            app.updateSim((s) => { FAULTS[extra].apply(s); s.activeFaults = [...s.activeFaults, extra]; });
            const m = JSON.parse(JSON.stringify(app.state.mission));
            m.faults.push({ id: extra, diagnosed: false, remedied: false, dxAttempts: 0, rmAttempts: 0, evidenceOk: false });
            app.set({ mission: m });
          }
        }
        return tt('sw.r.challenge');
      }
      case 'reading':
        return this.explainReading(tt);
      case 'safety':
        if (!demo) api.loadScenario('safety');
        return tt('sw.r.safety');
      case 'thermal':
        if (learnerInMission) return tt('sw.r.hidden', { hint: '' });
        api.showThermalView();
        return tt('sw.r.thermal');
      case 'hint': {
        if (learnerInMission) {
          const open = app.state.mission.faults.find((f) => !f.remedied);
          return tt('sw.r.hidden', { hint: app.state.hintsReduced ? '' : tt(open ? `hint.${open.id}` : 'hint.generic') });
        }
        const cf = app.state.cfuOpen;
        const ins = typeof story.scene.instr === 'function' ? story.scene.instr(app) : { key: story.scene.instr || `${story.scene.id}.instr` };
        const hint = cf ? tt(CFUS[cf.id].hint) : tt(ins.key, ins.vars);
        return tt('sw.r.hint', { hint });
      }
      default:
        return tt('sw.unknown');
    }
  }

  nearestCfu() {
    const ids = Object.keys(CFUS);
    return ids.find((id) => !this.app.state.progress.cfu[id]?.correct) || ids[0];
  }

  explainReading(tt) {
    const r = this.ctx.app.roof;
    const sim = this.ctx.app.state.sim;
    let extra = '';
    if (r.acW <= 0.5) extra = tt('sw.r.readingNoAC');
    else extra = tt('sw.r.readingLow', { pct: fmt((r.dcW / 1000) * 100) });
    return tt('sw.r.reading', {
      poa: fmt(r.poa), t: fmt(sim.env.cellTemp), v: fmt(r.dcV, 1), i: fmt(r.dcI, 2), dc: fmt(r.dcW), ac: fmt(r.acW), extra,
    });
  }
}

// ------------------------------------------------------------------------------------------------
// Controlled action interface (brief §Suggested integration contract). Inputs are validated and
// clamped; scenario permissions are respected; each call returns the updated public state.
const SCENARIO_TO_SCENE = {
  install: 's00', intro: 's01', safety: 's02', components: 's03', hierarchy: 's04', 'module-inspection': 's05', irradiance: 's06', orientation: 's07',
  'series-parallel': 's08', array: 's09', 'partial-shade': 's10', temperature: 's11', 'energy-route': 's12', troubleshooting: 's13', assessment: 's14',
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, Number(v)));

export function createApi(ctx) {
  const { app } = ctx;
  const ok = () => api.getSimulationState();
  const api = {
    scenarios: Object.keys(SCENARIO_TO_SCENE),
    loadScenario(scenarioId) {
      const sid = SCENARIO_TO_SCENE[scenarioId];
      const idx = ctx.story.list.findIndex((x) => x.id === sid);
      if (sid == null || idx < 0) throw new Error(`Unknown scenario ${scenarioId}`);
      if (app.state.mode === 'demo') return ok(); // stall route is locked
      ctx.story.go(idx);
      return ok();
    },
    selectComponent(componentId) {
      const id = String(componentId).replace(/^component:/, '');
      if (!['module', 'mounting', 'dccable', 'protection', 'inverter', 'meter', 'earthing', 'acdist', 'combiner'].includes(id)) throw new Error('Unknown component');
      ctx.story.selectComponent(id);
      return ok();
    },
    setIrradiance(value) { app.updateSim((s) => { s.env.irradiance = clamp(value, 0, 1100); }); return ok(); },
    setCellTemperature(value) { app.updateSim((s) => { s.env.cellTemp = clamp(value, 0, 80); }); return ok(); },
    setPanelTilt(value) { app.updateSim((s) => { s.rack.tilt = clamp(value, 0, 60); }); return ok(); },
    setPanelAzimuth(value) { app.updateSim((s) => { s.rack.azimuth = clamp(value, 90, 270); }); return ok(); },
    setTimeOfDay(value) { app.updateSim((s) => { s.env.hour = clamp(value, 6, 18); s.env.sunOverride = null; }); return ok(); },
    showExplodedView(on = true) {
      if (app.state.view !== 'inspect') { app.set({ view: 'inspect' }); ctx.world.focus('inspect'); }
      ctx.animateExplode(app.state.explode, on ? 1 : 0, 1.2);
      return ok();
    },
    showThermalView(on = true) { app.setOverlay('thermal', !!on); return ok(); },
    startAssessment(assessmentId = 'final') {
      if (assessmentId === 'final') ctx.story.go(ctx.story.list.findIndex((x) => x.id === SCENARIO_TO_SCENE.assessment));
      else if (FAULTS[assessmentId]) startMission(app, { kind: 'mission', faults: [assessmentId] });
      return ok();
    },
    resetScenario() { ctx.story.replay(); return ok(); },
    getSimulationState() {
      const st = app.state;
      const r = app.roof;
      const trainer = st.role === 'trainer';
      return {
        lessonId: ctx.story.scene.id,
        learningObjective: `${ctx.story.scene.id}.title`,
        selectedComponent: st.selected,
        language: st.lang,
        topology: { roof: r.topology.valid ? `${r.topology.series}S${r.topology.parallel}P` : r.topology.code, bench: app.bench.topology.valid ? `${app.bench.topology.series}S${app.bench.topology.parallel}P` : app.bench.topology.code },
        environment: { timeOfDay: st.sim.env.hour, sun: r.sun, beamIrradiance: st.sim.env.irradiance, planeOfArrayIrradiance: Math.round(r.poa), cellTemperature: st.sim.env.cellTemp, tilt: st.sim.rack.tilt, azimuth: st.sim.rack.azimuth, site: st.sim.rack.site },
        measurements: { dcV: +r.dcV.toFixed(2), dcI: +r.dcI.toFixed(2), dcW: Math.round(r.dcW), acW: Math.round(r.acW), pvAvailableW: Math.round(r.pvAvailableW), inverterState: r.inverterState, energyKWh: +st.energyKWh.toFixed(3), strings: r.strings.map((s) => ({ I: +s.I.toFixed(2), bypassed: s.bypassed.length })) },
        // Fault identity is hidden from learners until earned.
        activeFaults: trainer ? st.sim.activeFaults : (st.mission ? st.mission.faults.filter((f) => f.diagnosed).map((f) => f.id) : []),
        attempts: Object.fromEntries(Object.entries(st.progress.cfu).map(([k, v]) => [k, { attempts: v.attempts, correct: v.correct }])),
        availableActions: ['loadScenario', 'selectComponent', 'setIrradiance', 'setCellTemperature', 'setPanelTilt', 'setPanelAzimuth', 'setTimeOfDay', 'showExplodedView', 'showThermalView', 'startAssessment', 'resetScenario'],
        simulationNotice: 'Representative training values — not a digital twin or design tool.',
      };
    },
  };
  return api;
}
