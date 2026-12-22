// Default simulation state + derivation of every displayed reading from state.
import {
  REF, sunFromTime, planeOfArrayIrradiance, analyseTopology, evaluateSystem, buildArrayConnections,
  incidenceAngleDeg, attainableIncidence,
} from './engine.js';
import { computeRoofShade } from '../scene/shading.js';
import { ROOF_MODULE_IDS, BENCH_MODULE_IDS } from '../scene/layout.js';
import { FAULTS } from './faults.js';

export function defaultSimState() {
  return {
    env: { hour: 12, irradiance: 1000, cellTemp: 25, weather: 'clear', sunOverride: null },
    rack: { tilt: REF.refTilt, azimuth: 180, site: 'A' },
    modules: Object.fromEntries(ROOF_MODULE_IDS.map((id) => [id, { soiling: 0, defects: null, hotspotCell: null }])),
    roofWiring: buildArrayConnections(ROOF_MODULE_IDS, 2),
    benchWiring: [],
    openStrings: [],
    inverterAvailable: true,
    activeFaults: [],
  };
}

export function cloneSim(s) {
  return JSON.parse(JSON.stringify(s));
}

export function applyFaults(sim, faultIds) {
  const s = cloneSim(sim);
  for (const id of faultIds) FAULTS[id].apply(s);
  s.activeFaults = [...faultIds];
  return s;
}

export function sunOf(sim) {
  return sim.env.sunOverride || sunFromTime(sim.env.hour);
}

/** Effective beam irradiance after weather. */
export function beamOf(sim) {
  return sim.env.irradiance;
}

export function deriveRoof(sim, shadeCache) {
  const sun = sunOf(sim);
  const poa = planeOfArrayIrradiance(beamOf(sim), sun, sim.rack.tilt, sim.rack.azimuth);
  const shade = shadeCache || computeRoofShade(sun, sim.rack);
  const modules = ROOF_MODULE_IDS.map((id, k) => ({
    id,
    g: poa,
    tc: sim.env.cellTemp,
    soiling: sim.modules[id].soiling,
    defects: sim.modules[id].defects,
    shade: shade[k],
  }));
  const topology = analyseTopology(ROOF_MODULE_IDS, sim.roofWiring);
  const res = evaluateSystem({
    modules, topology, openStrings: new Set(sim.openStrings), device: 'inverter', inverterAvailable: sim.inverterAvailable,
  });
  return {
    sun, poa, shade, modules, topology, ...res,
    incidence: incidenceAngleDeg(sun, sim.rack.tilt, sim.rack.azimuth),
    attainable: attainableIncidence(sun),
  };
}

/** Expected output for the same environment with a healthy, unshaded, correctly wired array. */
export function deriveExpected(sim) {
  const clean = defaultSimState();
  clean.env = { ...sim.env };
  // Environmental conditions are "expected"; equipment faults and avoidable shading are not.
  clean.rack = { tilt: sim.rack.tilt, azimuth: sim.rack.azimuth, site: 'A' };
  const noShade = ROOF_MODULE_IDS.map(() => new Float32Array(60));
  return deriveRoof(clean, noShade);
}

export function deriveBench(sim) {
  // Isolated bench: reference lamp at 1,000 W/m², 25 °C, measurement display (no voltage window).
  const modules = BENCH_MODULE_IDS.map((id) => ({ id, g: REF.gRef, tc: REF.tRef, soiling: 0 }));
  const topology = analyseTopology(BENCH_MODULE_IDS, sim.benchWiring);
  const res = evaluateSystem({ modules, topology, device: 'meter' });
  return { topology, ...res };
}
