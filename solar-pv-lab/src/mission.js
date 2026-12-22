// Troubleshooting mission (scene 13) and final practical assessment (scene 14).
// Evidence text is generated from live simulation readings; fault identity is never shown to the
// learner — only what each tool observes.
import { FAULTS, TOOLS, DIAGNOSES, REMEDIES, seededPick, ALL_FAULTS, STALL_FAULTS } from './sim/faults.js';
import { defaultSimState } from './sim/system.js';
import { t, fmt } from './i18n.js';
import { cellTemperature } from './scene/world.js';
import { ROOF_MODULE_IDS } from './scene/layout.js';

export { TOOLS, DIAGNOSES, REMEDIES };

export function startMission(app, { kind = 'mission', faults = null, seed = Date.now() % 100000, exclude = [], count = 1, pool = null } = {}) {
  const src = (pool || (app.state.mode === 'demo' ? STALL_FAULTS : ALL_FAULTS)).filter((f) => !exclude.includes(f));
  const chosen = faults || pickCompatible(src, seed, count);
  app.loadFaults(chosen);
  app.resetEnergy();
  const m = {
    kind, seed, faults: chosen.map((id) => ({ id, diagnosed: false, remedied: false, dxAttempts: 0, rmAttempts: 0, evidenceOk: false })),
    toolsUsed: [], evidence: [], hints: 0, stage: 'investigate', feedback: null,
    before: { dc: app.roof.dcW, ac: app.roof.acW }, after: null, expected: app.expected.dcW,
  };
  app.set({ mission: m, missionActive: true });
  app.log('mission_start', { kind, faults: chosen, seed });
  return m;
}

// Some combinations would mask each other (e.g. inverter fault hides everything); avoid them.
function pickCompatible(src, seed, count) {
  for (let k = 0; k < 20; k++) {
    const pick = seededPick(src, seed + k, count);
    if (count === 1) return pick;
    const bad = pick.includes('inverter') || (pick.includes('cloud') && pick.includes('tankShade')) || (pick.includes('orientation') && pick.includes('tankShade'));
    if (!bad) return pick;
  }
  return seededPick(src.filter((f) => f !== 'inverter'), seed, count);
}

function setMission(app, fn) {
  const m = JSON.parse(JSON.stringify(app.state.mission));
  fn(m);
  app.set({ mission: m });
  return m;
}

/** Use a diagnostic tool → evidence line(s) from current readings. */
export function useTool(app, tool) {
  const r = app.roof;
  const sim = app.state.sim;
  const lines = [];
  const reveal = { ...app.state.reveal };
  switch (tool) {
    case 'dashboard':
      lines.push(t('ev.dashboard', { dc: fmt(r.dcW), ac: fmt(r.acW), exp: fmt(app.expected.dcW) }));
      break;
    case 'irradiance': {
      let s = t('ev.irradiance', { poa: fmt(r.poa), beam: fmt(sim.env.irradiance) });
      const shaded = r.shade[0].reduce((a, b) => a + b, 0);
      if (shaded > 0.5) s += t('ev.irradianceShade', { low: fmt(r.poa * 0.2) });
      lines.push(s);
      break;
    }
    case 'clamp':
      lines.push(t('ev.clamp', { i1: fmt(r.strings[0]?.I || 0, 2), i2: fmt(r.strings[1]?.I || 0, 2) }));
      break;
    case 'thermal': {
      app.setOverlay('thermal', true);
      const hot = ROOF_MODULE_IDS.find((id) => sim.modules[id].hotspotCell != null);
      const base = sim.env.cellTemp; // same value as the temperature sensor
      if (hot) lines.push(t('ev.thermalHot', { t: fmt(cellTemperature(sim, hot, sim.modules[hot].hotspotCell) - base) }));
      else if (sim.env.cellTemp >= 45) lines.push(t('ev.thermalWarm', { t: fmt(base) }));
      else lines.push(t('ev.thermalNormal', { t: fmt(base) }));
      break;
    }
    case 'temperature':
      lines.push(t('ev.temperature', { t: fmt(sim.env.cellTemp) }));
      break;
    case 'visual': {
      let any = false;
      if (ROOF_MODULE_IDS.some((id) => sim.modules[id].soiling > 0.1)) { lines.push(t('ev.visualDust')); reveal.soiling = true; any = true; }
      if (r.shade.some((a) => a.some((v) => v > 0))) { lines.push(t('ev.visualShadow')); any = true; }
      if (sim.openStrings.length) { lines.push(t('ev.visualConnector')); reveal.connector = true; any = true; }
      if (sim.env.irradiance < 700) { lines.push(t('ev.visualClouds')); any = true; }
      if (!any) lines.push(t('ev.visualClear'));
      break;
    }
    case 'inverter':
      reveal.inverterCode = true;
      lines.push(r.inverterState === 'fault' ? t('ev.inverterFault', { pv: fmt(r.pvAvailableW) }) : t('ev.inverterOk', { ac: fmt(r.acW) }));
      break;
    case 'angle':
      app.set({ showOrientationAids: true });
      lines.push(t('ev.angle', { tilt: fmt(sim.rack.tilt), az: fmt(sim.rack.azimuth), inc: fmt(r.incidence) }));
      break;
    default:
  }
  app.set({ reveal });
  setMission(app, (m) => {
    if (!m.toolsUsed.includes(tool)) m.toolsUsed.push(tool);
    m.evidence.push({ tool, text: lines.join(' ') });
    m.feedback = null;
  });
  app.log('tool', { tool });
  // Camera support for the inspection tools
  return lines;
}

export function submitDiagnosis(app, dx) {
  const m = app.state.mission;
  const open = m.faults.filter((f) => !f.diagnosed);
  const match = open.find((f) => FAULTS[f.id].diagnosis === dx);
  const assess = m.kind === 'assessment';
  let feedback;
  setMission(app, (mm) => {
    if (match) {
      const f = mm.faults.find((x) => x.id === match.id);
      f.dxAttempts += 1;
      const evidenceOk = FAULTS[f.id].evidence.some((tool) => mm.toolsUsed.includes(tool));
      if (!evidenceOk) {
        feedback = { kind: 'hint', key: 'm.needEvidence' };
        mm.hints += 1;
      } else {
        f.diagnosed = true;
        f.evidenceOk = true;
        mm.current = f.id;
        mm.stage = 'remedy';
        feedback = { kind: 'ok', key: 'm.dxCorrect' };
      }
    } else {
      // count the attempt against the first open fault
      const f = mm.faults.find((x) => x.id === open[0]?.id);
      if (f) f.dxAttempts += 1;
      const total = mm.faults.reduce((a, x) => a + x.dxAttempts, 0);
      if (assess && total < 2) feedback = { kind: 'hint', key: 'hint.limited' };
      else feedback = { kind: 'hint', key: `hint.${open[0]?.id}` };
      mm.hints += 1;
    }
    mm.feedback = feedback;
  });
  app.log('diagnosis', { dx, correct: feedback.kind === 'ok' });
  return feedback;
}

export function applyRemedy(app, rm) {
  const m = app.state.mission;
  const f = m.faults.find((x) => x.id === m.current);
  if (!f) return null;
  const ok = FAULTS[f.id].remedy === rm;
  let feedback;
  if (ok) {
    app.restoreFault(f.id);
    if (f.id === 'tankShade') app.updateSim((s) => { s.rack.site = 'B'; });
    if (f.id === 'dust') app.set({ reveal: { ...app.state.reveal, soiling: true } });
  }
  setMission(app, (mm) => {
    const ff = mm.faults.find((x) => x.id === f.id);
    ff.rmAttempts += 1;
    if (ok) {
      ff.remedied = true;
      mm.current = null;
      const remaining = mm.faults.filter((x) => !x.remedied).length;
      mm.stage = remaining ? 'investigate' : 'done';
      feedback = { kind: 'ok', key: remaining ? 'm.solved' : 'm.allSolved' };
      if (!remaining) mm.after = { dc: app.roof.dcW, ac: app.roof.acW, expected: app.expected.dcW };
    } else {
      feedback = { kind: 'hint', key: 'm.remedyWrong' };
      mm.hints += 1;
    }
    mm.feedback = feedback;
  });
  if (ok) app.set({ overlays: { ...app.state.overlays, thermal: false } });
  app.log('remedy', { rm, correct: ok });
  return feedback;
}

export function finishMission(app) {
  const m = app.state.mission;
  if (!m) return;
  const key = m.kind === 'assessment' ? 'assessmentResult' : 'missionResult';
  app.set({ [key]: m, missionActive: false });
}

export function resetToHealthy(app) {
  const s = defaultSimState();
  app.set({ sim: s, mission: null, missionActive: false, reveal: { soiling: false, connector: false, inverterCode: false } });
}
