// window.SolarLab: the controlled interface for an LMS (validated, clamped; the stall route is locked).
// flow = { step, go(i), list() } from flow.js
import { state } from './state.js';
import { F, set } from './fstate.js';
import * as lab from './lab.js';

const SCENARIO = { install: 's00', 'test-switch-on': 's00t', intro: 's01', safety: 's02', components: 's03', hierarchy: 's04', 'module-inspection': 's05', irradiance: 's06', orientation: 's07',
  'series-parallel': 's08', array: 's09', 'partial-shade': 's10', temperature: 's11', 'energy-route': 's12', troubleshooting: 's13', assessment: 's14' };
const clamp = (v, a, b) => Math.min(b, Math.max(a, Number(v)));

export function makeApi(flow) {
  const ok = () => api.getSimulationState(), goTo = sid => { const i = flow.list().findIndex(s => s.id === sid); if (i >= 0 && i !== F.idx) flow.go(i); };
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
