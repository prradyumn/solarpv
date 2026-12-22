import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REF, modulePowerUniform, analyseTopology, evaluateSystem, buildArrayConnections, sunFromTime,
  incidenceCos, attainableIncidence, EnergyAccumulator, moduleSubstrings, solveParallelStrings,
  dayEnergyKWh, bestFixedDay, ivCurve, moduleCurrentAt,
} from '../src/sim/engine.js';
import { defaultSimState, deriveRoof, deriveBench, deriveExpected, applyFaults } from '../src/sim/system.js';
import { computeRoofShade } from '../src/scene/shading.js';
import { FAULTS, seededPick } from '../src/sim/faults.js';

const IDS = ['M1', 'M2', 'M3', 'M4'];
const near = (a, b, tol = 0.6) => assert.ok(Math.abs(a - b) <= tol, `expected ≈${b}, got ${a}`);
const uniform = (g, tc) => IDS.map((id) => ({ id, g, tc }));
const array2s2p = analyseTopology(IDS, buildArrayConnections(IDS, 2));

// ---- Brief "Reference test cases" table ----
test('reference 1,000 W/m², 25 °C → 1,000 W DC, 960 W AC', () => {
  const r = evaluateSystem({ modules: uniform(1000, 25), topology: array2s2p });
  near(r.dcW, 1000); near(r.acW, 960); near(r.dcV, 60, 0.01); near(r.dcI, 16.67, 0.01);
});

for (const [tc, w] of [[35, 960], [45, 920], [55, 880], [65, 840]]) {
  test(`reference irradiance, ${tc} °C → ${w} W DC`, () => {
    near(evaluateSystem({ modules: uniform(1000, tc), topology: array2s2p }).dcW, w);
  });
}

test('uniform 500 W/m² → 500 W; 20% reduction → 800 W', () => {
  near(evaluateSystem({ modules: uniform(500, 25), topology: array2s2p }).dcW, 500);
  near(evaluateSystem({ modules: uniform(800, 25), topology: array2s2p }).dcW, 800);
});

test('no illumination → 0 W', () => {
  const r = evaluateSystem({ modules: uniform(0, 25), topology: array2s2p });
  assert.equal(r.dcW, 0); assert.equal(r.acW, 0);
});

test('one of two matched strings interrupted → ≈500 W', () => {
  const r = evaluateSystem({ modules: uniform(1000, 25), topology: array2s2p, openStrings: new Set([1]) });
  near(r.dcW, 500); assert.equal(r.strings[1].I, 0);
});

test('inverter unavailable → 0 W AC, PV availability still reported', () => {
  const r = evaluateSystem({ modules: uniform(1000, 25), topology: array2s2p, inverterAvailable: false });
  assert.equal(r.acW, 0); near(r.pvAvailableW, 1000); assert.equal(r.inverterState, 'fault');
});

test('low-light quadratic is continuous at 125 W/m² and non-negative', () => {
  near(modulePowerUniform(125, 25), modulePowerUniform(125.0001, 25), 0.01);
  assert.ok(modulePowerUniform(50, 25) >= 0);
  near(modulePowerUniform(100, 25), 250 * 0.008 * 100 * 100 / 1000);
});

// ---- Series / parallel benchmark ----
test('bench series 60 V / 8.33 A / 500 W, parallel 30 V / 16.67 A / 500 W', () => {
  const s = defaultSimState();
  s.benchWiring = [['L-', 'B1-'], ['B1+', 'B2-'], ['B2+', 'L+']];
  let b = deriveBench(s);
  assert.ok(b.topology.valid); near(b.dcV, 60, 0.01); near(b.dcI, 8.33, 0.01); near(b.dcW, 500);
  s.benchWiring = [['B1+', 'B2+'], ['B1-', 'B2-'], ['B1+', 'L+'], ['B2-', 'L-']];
  b = deriveBench(s);
  assert.ok(b.topology.valid); near(b.dcV, 30, 0.01); near(b.dcI, 16.67, 0.01); near(b.dcW, 500);
  assert.equal(b.topology.parallel, 2);
});

// ---- Topology validation ----
test('topology rejects shorts, reversed polarity, incomplete and unequal strings', () => {
  const ids = ['B1', 'B2'];
  assert.equal(analyseTopology(ids, []).code, 'empty');
  assert.equal(analyseTopology(ids, [['B1+', 'B1-'], ['B2+', 'L+'], ['B2-', 'L-']]).code, 'short_module');
  assert.equal(analyseTopology(ids, [['B1+', 'L+'], ['B1-', 'L+'], ['B2-', 'L-']]).code, 'short_module');
  assert.equal(analyseTopology(ids, [['B1-', 'L+'], ['B1+', 'B2-'], ['B2+', 'L-']]).code, 'reversed');
  assert.equal(analyseTopology(ids, [['L-', 'B1-'], ['B1+', 'L+']]).code, 'unused');
  assert.equal(analyseTopology(ids, [['L-', 'B1-'], ['B1+', 'B2-']]).code, 'incomplete');
  assert.equal(analyseTopology(IDS, [['L-', 'M1-'], ['M1+', 'M2-'], ['M2+', 'M3-'], ['M3+', 'L+'], ['L-', 'M4-'], ['M4+', 'L+']]).code, 'unequal');
  assert.ok(array2s2p.valid); assert.equal(array2s2p.series, 2); assert.equal(array2s2p.parallel, 2);
});

test('4 in parallel (30 V) is below the illustrative inverter window; 4 in series exceeds it', () => {
  const par = evaluateSystem({ modules: uniform(1000, 25), topology: analyseTopology(IDS, buildArrayConnections(IDS, 1)) });
  assert.equal(par.inverterState, 'out_of_window'); assert.equal(par.acW, 0); near(par.pvAvailableW, 1000);
  const ser = evaluateSystem({ modules: uniform(1000, 25), topology: analyseTopology(IDS, buildArrayConnections(IDS, 4)) });
  assert.equal(ser.inverterState, 'over_voltage'); assert.equal(ser.acW, 0);
});

// ---- Sun & orientation ----
test('reference geometry: equinox noon sun at 67° (= 90° − latitude 23°), panel tilted 23° south → cos θ = 1', () => {
  const sun = sunFromTime(12);
  near(sun.elevation, 67, 1e-9); near(sun.azimuth, 180, 1e-9);
  near(incidenceCos(sun, 23, 180), 1, 1e-9);
  assert.equal(incidenceCos(sunFromTime(5), 23, 180), 0);
});

test('optimal tilt depends on sun position (CFU 06)', () => {
  const morning = attainableIncidence(sunFromTime(9));
  const noon = attainableIncidence(sunFromTime(12));
  assert.notEqual(morning.azimuth, noon.azimuth);
  near(noon.tilt, 23, 1);
});

test('whole-day energy: the best fixed position faces south at a tilt close to the latitude', () => {
  const best = bestFixedDay();
  assert.equal(best.azimuth, 180);
  assert.ok(Math.abs(best.tilt - REF.latitude) <= 8, `best tilt ${best.tilt}`);
  const ref = dayEnergyKWh(REF.refTilt, 180);
  assert.ok(ref / best.kWh >= 0.98, 'tilt = latitude is within 2% of the best');
  assert.ok(ref > 4.5 && ref < 6, `1 kW gives about 5 units a day, got ${ref}`);
  const morning = attainableIncidence(sunFromTime(9.5)); // pointing at the 09:30 sun wins now, loses over the day
  assert.ok(dayEnergyKWh(morning.tilt, morning.azimuth) / best.kWh < 0.95);
  assert.ok(dayEnergyKWh(10, 180) < ref && dayEnergyKWh(45, 180) < ref);
});

// ---- I–V curve (illustrative) ----
test('I–V curve passes through Isc, the maximum power point and Voc; light scales current, heat lowers voltage', () => {
  near(moduleCurrentAt(0), REF.isc, 1e-9); near(moduleCurrentAt(REF.vmp), REF.imp, 1e-3); near(moduleCurrentAt(REF.voc), 0, 1e-3);
  const stc = ivCurve({ series: 2, parallel: 2 });
  near(stc.voc, 75, 1e-9); near(stc.isc, 17.8, 1e-9); near(stc.pmp, 1000, 1e-6);
  const peak = Math.max(...stc.pts.map(([v, i]) => v * i));
  assert.ok(peak <= 1012 && peak >= 990, `curve peak ${peak} should sit at the engine's 1,000 W`);
  const dim = ivCurve({ g: 500, series: 2, parallel: 2 });
  near(dim.isc, 8.9, 1e-9); near(dim.voc, 75, 1e-9);
  const hot = ivCurve({ tc: 65, series: 2, parallel: 2 });
  near(hot.isc, 17.8, 1e-9); near(hot.voc, 63, 1e-9); near(hot.pmp, 840, 1e-6);
});

// ---- Partial shading (bounded mismatch model) ----
test('shading a few cells causes disproportionate loss; bypass diode conducts', () => {
  const shade = new Float32Array(60);
  shade[0] = 1; shade[6] = 1; // 2 cells (3% of area) in substring 0
  const subs = moduleSubstrings({ id: 'X', g: 1000, tc: 25, shade });
  const r = solveParallelStrings([subs]);
  near(r.P, 250 * 2 / 3, 1); // one third lost (≫ 3%)
  assert.equal(r.strings[0].bypassed.length, 1);
  assert.equal(r.strings[0].bypassed[0].index, 0);
});

test('energy accumulator integrates W × h', () => {
  const e = new EnergyAccumulator();
  e.add(960, 0.5); e.add(960, 0.5);
  near(e.kWh, 0.96, 1e-9);
});

// ---- Geometry: water tank shadow (scene 10) ----
test('water tank does not shade the array at noon but does mid-afternoon at site A; site B is clear', () => {
  const rack = { tilt: 23, azimuth: 180, site: 'A' };
  const sum = (arrs) => arrs.reduce((a, m) => a + m.reduce((x, y) => x + y, 0), 0);
  assert.equal(sum(computeRoofShade(sunFromTime(12), rack)), 0);
  const pm = computeRoofShade(sunFromTime(15.25), rack);
  assert.ok(sum(pm) > 0, 'expected tank shadow at 15:15');
  assert.ok(sum(pm) < 60, 'shadow should be partial, not whole array');
  assert.equal(sum(computeRoofShade(sunFromTime(15.25), { ...rack, site: 'B' })), 0);
});

// ---- Fault scenarios produce the expected observable signatures ----
test('fault bank signatures', () => {
  const base = defaultSimState();
  const run = (f) => deriveRoof(applyFaults(base, [f]));
  near(run('openString').dcW, 500);
  near(run('highTemp').dcW, 840);
  assert.equal(run('inverter').acW, 0);
  near(run('cloud').dcW, 450);
  const dust = run('dust');
  assert.ok(dust.dcW < 1000 && dust.dcW > 500, `dust ${dust.dcW}`);
  const shade = run('tankShade');
  const exp = deriveExpected(applyFaults(base, ['tankShade']));
  assert.ok(shade.dcW < exp.dcW * 0.95, `shade ${shade.dcW} vs expected ${exp.dcW}`);
  assert.ok(run('orientation').dcW < 800);
  assert.ok(run('hotspot').dcW < 1000);
  for (const id of Object.keys(FAULTS)) assert.ok(FAULTS[id].evidence.length > 0);
});

test('seeded pick is deterministic', () => {
  assert.deepEqual(seededPick(['a', 'b', 'c', 'd'], 42, 2), seededPick(['a', 'b', 'c', 'd'], 42, 2));
});
