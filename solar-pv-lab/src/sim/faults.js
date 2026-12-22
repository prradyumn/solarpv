// Fault scenario bank (brief §Fault scenario bank). Each scenario is deterministic and resettable:
// `apply` mutates a fresh copy of the default simulation state. Fault identity stays hidden from the
// learner; evidence is revealed only through the tools listed in `evidence`.

import { REF } from './engine.js';

export const DIAGNOSES = [
  'environment_cloud', 'partial_shading', 'soiling', 'open_string', 'high_temperature',
  'inverter_unavailable', 'hotspot', 'poor_orientation',
];

export const REMEDIES = [
  'compare_expected', 'move_array', 'clean_module', 'restore_string', 'explain_temperature',
  'escalate_inverter', 'refer_inspection', 'optimise_orientation',
];

// Tools available in the troubleshooting mission.
export const TOOLS = ['dashboard', 'irradiance', 'clamp', 'thermal', 'temperature', 'visual', 'inverter', 'angle'];

export const FAULTS = {
  cloud: {
    environmental: true,
    apply(s) { s.env.irradiance = 450; s.env.weather = 'cloudy'; },
    diagnosis: 'environment_cloud',
    remedy: 'compare_expected',
    evidence: ['irradiance', 'dashboard', 'clamp'],
    restore(s) { /* environmental: nothing to repair; learner compares against expected */ },
  },
  tankShade: {
    apply(s) { s.env.hour = 15.25; s.rack.site = 'A'; },
    diagnosis: 'partial_shading',
    remedy: 'move_array',
    evidence: ['visual', 'clamp', 'irradiance'],
    restore(s) { s.rack.site = 'B'; },
  },
  dust: {
    apply(s) { s.modules.M3.soiling = 0.45; },
    diagnosis: 'soiling',
    remedy: 'clean_module',
    evidence: ['visual', 'clamp'],
    restore(s) { s.modules.M3.soiling = 0; },
  },
  openString: {
    apply(s) { s.openStrings = [1]; },
    diagnosis: 'open_string',
    remedy: 'restore_string',
    evidence: ['clamp', 'visual'],
    restore(s) { s.openStrings = []; },
  },
  highTemp: {
    environmental: true,
    apply(s) { s.env.cellTemp = 65; },
    diagnosis: 'high_temperature',
    remedy: 'explain_temperature',
    evidence: ['temperature', 'thermal'],
    restore(s) { /* environmental — explanation only */ },
  },
  inverter: {
    apply(s) { s.inverterAvailable = false; },
    diagnosis: 'inverter_unavailable',
    remedy: 'escalate_inverter',
    evidence: ['inverter', 'dashboard'],
    restore(s) { s.inverterAvailable = true; },
  },
  hotspot: {
    apply(s) { s.modules.M2.defects = { 26: 0.7 }; s.modules.M2.hotspotCell = 26; },
    diagnosis: 'hotspot',
    remedy: 'refer_inspection',
    evidence: ['thermal'],
    // A virtual reset never "repairs" a suspect physical module; the module is replaced in the
    // simulation only after referral to a qualified inspector.
    restore(s) { s.modules.M2.defects = null; s.modules.M2.hotspotCell = null; },
  },
  orientation: {
    apply(s) { s.rack.tilt = 55; s.rack.azimuth = 255; },
    diagnosis: 'poor_orientation',
    remedy: 'optimise_orientation',
    evidence: ['angle', 'irradiance'],
    restore(s) { s.rack.tilt = REF.refTilt; s.rack.azimuth = 180; },
  },
};

// Stall MVP uses three representative faults; classroom uses the full bank.
export const STALL_FAULTS = ['openString', 'tankShade', 'dust'];
export const ALL_FAULTS = Object.keys(FAULTS);

/** Deterministic seeded pick (mulberry32) so a trainer can replay the same mission. */
export function seededPick(list, seed, count = 1) {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pool = [...list];
  const out = [];
  while (out.length < count && pool.length) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  return out;
}
