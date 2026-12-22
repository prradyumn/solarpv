// Application store. Shared state (environment, circuit, faults, measurements, progress) persists
// across camera views and language switching; only an explicit scenario reset clears an experiment.
import { defaultSimState, cloneSim, deriveRoof, deriveBench, deriveExpected, applyFaults, sunOf } from './sim/system.js';
import { computeRoofShade } from './scene/shading.js';
import { EnergyAccumulator } from './sim/engine.js';
import { FAULTS } from './sim/faults.js';

export function initialState() {
  const params = new URLSearchParams(location.search);
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  return {
    lang: params.get('lang') === 'gu' ? 'gu' : params.get('lang') === 'en' ? 'en' : (params.get('mode') === 'demo' ? 'gu' : 'en'),
    mode: params.get('mode') === 'demo' ? 'demo' : 'classroom',
    role: params.get('trainer') === '1' ? 'trainer' : 'student',
    usage: 'practice', // demo | practice | assess (trainer setting)
    sceneIdx: 0,
    view: 'site',
    overlays: { flow: true, xray: false, thermal: false },
    explode: 0,
    cellZoom: false,
    sim: defaultSimState(),
    energyKWh: 0,
    reveal: { soiling: false, connector: false, inverterCode: false },
    missionActive: false,
    cellHighlight: null,
    hazardMode: false,
    showOrientationAids: false,
    showSunPath: false,
    ghost: null,
    liftModule: false,
    showRouteLabels: false,
    showTankLabel: false,
    cabinetClosed: false,
    wiringMode: null, // 'bench' | 'roof'
    wiringSelected: null,
    wiringMessage: null,
    showRoofCables: false,
    selected: null, // semantic id of selected object
    info: null, // {title, body} info card
    progress: { hazards: [], components: [], cfu: {}, tasks: {}, sections: [], layers: [], levels: [], events: [], safetyFlag: false },
    cfuOpen: null,
    mission: null,
    assessment: null,
    hintsReduced: false,
    reducedMotion: !!reduced,
    voice: false,
    captions: true,
    bothLangs: false,
    swifteeOpen: false,
    messages: [],
    trainerOpen: false,
    reportOpen: false,
    endScreen: null, build: null, // 'score' | 'summary'
    sound: true,
    camView: null,
    demoStep: 0,
  };
}

export class App {
  constructor() {
    this.state = initialState();
    this.subs = [];
    this.energy = new EnergyAccumulator();
    this.history = [];
    this._shadeKey = null;
    this._shade = null;
    this._derive();
  }

  subscribe(fn) { this.subs.push(fn); }

  /** Shallow-merge a patch (object or fn(state) → patch) and notify. */
  set(patch) {
    const p = typeof patch === 'function' ? patch(this.state) : patch;
    if (!p) return;
    const simChanged = 'sim' in p;
    this.state = { ...this.state, ...p };
    if (simChanged) this._derive();
    this._notify();
  }

  /** Mutate a clone of the simulation state. */
  updateSim(fn) {
    const s = cloneSim(this.state.sim);
    fn(s);
    this.set({ sim: s });
  }

  setOverlay(name, on) {
    this.set({ overlays: { ...this.state.overlays, [name]: on } });
  }

  progress(fn) {
    const p = JSON.parse(JSON.stringify(this.state.progress));
    fn(p);
    this.set({ progress: p });
  }

  log(type, data = {}) {
    this.state.progress.events.push({ t: Date.now(), scene: this.state.sceneIdx + 1, type, ...data });
  }

  _derive() {
    const sim = this.state.sim;
    const sun = sunOf(sim);
    const key = `${sun.elevation.toFixed(3)}|${sun.azimuth.toFixed(3)}|${sim.rack.tilt}|${sim.rack.azimuth}|${sim.rack.site}`;
    if (key !== this._shadeKey) {
      this._shadeKey = key;
      this._shade = computeRoofShade(sun, sim.rack);
    }
    this.roof = deriveRoof(sim, this._shade);
    this.bench = deriveBench(sim);
    this.expected = deriveExpected(sim);
  }

  _notify() { for (const f of this.subs) f(this); }

  /** Called every frame-ish by main: integrate energy & sample the power history. */
  tick(dt) {
    // Simulated clock: 1 real second = 1 simulated minute.
    this.energy.add(this.roof.acW, dt / 60);
    const kwh = this.energy.kWh;
    this._histT = (this._histT || 0) + dt;
    if (this._histT > 0.25) {
      this._histT = 0;
      this.history.push(this.roof.dcW);
      if (this.history.length > 160) this.history.shift();
    }
    if (Math.abs(kwh - this.state.energyKWh) >= 0.001) {
      this.state = { ...this.state, energyKWh: kwh };
      this._notify();
    }
  }

  // ---------------------------------------------------------------------------- wiring actions
  pickTerminal(ctx, id) {
    const st = this.state;
    if (st.wiringMode !== ctx) return;
    if (!st.wiringSelected) {
      this.set({ wiringSelected: id, wiringMessage: null });
      return;
    }
    const a = st.wiringSelected;
    if (a === id) { this.set({ wiringSelected: null }); return; }
    const key = ctx === 'bench' ? 'benchWiring' : 'roofWiring';
    const conns = st.sim[key];
    if (conns.some(([x, y]) => (x === a && y === id) || (x === id && y === a))) {
      this.set({ wiringSelected: null, wiringMessage: 'topo.duplicate' });
      return;
    }
    // Block a direct short across one module or across the input (explanatory feedback).
    const mod = (t) => t.slice(0, -1);
    if (mod(a) === mod(id) && a !== id && !a.startsWith('L')) {
      this.set({ wiringSelected: null, wiringMessage: 'topo.short_module' });
      this.log('wiring_blocked', { ctx, a, b: id, reason: 'short_module' });
      return;
    }
    if (a.startsWith('L') && id.startsWith('L')) {
      this.set({ wiringSelected: null, wiringMessage: 'topo.short_load' });
      this.log('wiring_blocked', { ctx, a, b: id, reason: 'short_load' });
      return;
    }
    this.updateSim((s) => { s[key] = [...s[key], [a, id]]; });
    this.set({ wiringSelected: null, wiringMessage: null });
    this.log('wiring_connect', { ctx, a, b: id });
  }

  removeCable(ctx, idx) {
    const key = ctx === 'bench' ? 'benchWiring' : 'roofWiring';
    this.updateSim((s) => { s[key] = s[key].filter((_, i) => i !== idx); });
  }

  clearWiring(ctx) {
    const key = ctx === 'bench' ? 'benchWiring' : 'roofWiring';
    this.updateSim((s) => { s[key] = []; });
    this.set({ wiringSelected: null, wiringMessage: null });
  }

  // ---------------------------------------------------------------------------- faults
  loadFaults(ids, base = null) {
    const sim = applyFaults(base || defaultSimState(), ids);
    this.set({ sim, reveal: { soiling: false, connector: false, inverterCode: false } });
  }

  restoreFault(id) {
    this.updateSim((s) => { FAULTS[id].restore(s); s.activeFaults = s.activeFaults.filter((f) => f !== id); });
  }

  resetEnergy() { this.energy.reset(); this.history = []; this.set({ energyKWh: 0 }); }
}
