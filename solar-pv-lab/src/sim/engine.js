// Swiftee Solar PV Lab — simulation engine.
// Pure and deterministic: no DOM, no three.js. Every number shown in the UI derives from here
// or from an authored diagnostic case (see faults.js). All values are representative teaching
// values (brief §Simulation engine), not certified design data.

export const REF = Object.freeze({
  moduleRatedW: 250,
  vmp: 30, // V at maximum power, reference conditions
  imp: 250 / 30, // ≈ 8.33 A
  voc: 37.5, // open-circuit voltage (V), illustrative 60-cell value — needs SME sign-off
  isc: 8.9, // short-circuit current (A), illustrative
  performanceRatio: 0.8, // typical whole-day losses (heat, dust, wiring, inverter) for the day-energy estimate
  cellsPerModule: 60,
  substrings: 3,
  cellsPerSubstring: 20,
  cellCols: 6, // portrait module: 6 columns × 10 rows; substrings = column pairs
  cellRows: 10,
  gRef: 1000, // W/m²
  tRef: 25, // °C
  gamma: -0.004, // power coefficient per °C
  inverterEff: 0.96, // fixed for teaching
  inverterVmin: 45, // illustrative MPPT input window (assumption, needs SME approval)
  inverterVmax: 100,
  diffuseFraction: 0.2, // share of light a beam-shaded cell still receives (illustrative)
  latitude: 23, // Gujarat ≈ 22–24° N
  refTilt: 23, // fixed tilt ≈ latitude: the panel squarely faces the equinox noon sun
  sunPeakElevation: 67, // equinox noon sun at 23° N = 90° − latitude, so the reference geometry gives 1,000 W/m²
});

const EPS = 1e-9;
const deg = Math.PI / 180;

// ---------------------------------------------------------------------------------------------
// Uniform module model (PVWatts-inspired point-value model, brief formula)
// ---------------------------------------------------------------------------------------------

/** Irradiance factor: G/1000, with the low-light quadratic below 125 W/m². */
export function irradianceFactor(g) {
  if (!(g > 0)) return 0;
  return g > 125 ? g / REF.gRef : (0.008 * g * g) / REF.gRef;
}

/** Temperature factor 1 + γ(Tc − 25), clamped non-negative. */
export function temperatureFactor(tc) {
  return Math.max(0, 1 + REF.gamma * (tc - REF.tRef));
}

/** Pdc for one module under uniform conditions. */
export function modulePowerUniform(g, tc, rated = REF.moduleRatedW) {
  return Math.max(0, rated * irradianceFactor(g) * temperatureFactor(tc));
}

// ---------------------------------------------------------------------------------------------
// Sun & orientation (simplified direct-beam exercise). Frame: east, north, up. Azimuth from
// north, clockwise (south = 180°). Tilt from horizontal.
// ---------------------------------------------------------------------------------------------

export function sunVector(elevationDeg, azimuthDeg) {
  const el = elevationDeg * deg;
  const az = azimuthDeg * deg;
  return { e: Math.cos(el) * Math.sin(az), n: Math.cos(el) * Math.cos(az), u: Math.sin(el) };
}

export function panelNormal(tiltDeg, azimuthDeg) {
  const b = tiltDeg * deg;
  const az = azimuthDeg * deg;
  return { e: Math.sin(b) * Math.sin(az), n: Math.sin(b) * Math.cos(az), u: Math.cos(b) };
}

/** cos(incidence angle) between sun ray and panel normal, ≥ 0; 0 if the sun is below the horizon. */
export function incidenceCos(sun, tiltDeg, panelAzDeg) {
  if (sun.elevation <= 0) return 0;
  const s = sunVector(sun.elevation, sun.azimuth);
  const p = panelNormal(tiltDeg, panelAzDeg);
  return Math.max(0, s.e * p.e + s.n * p.n + s.u * p.u);
}

export function incidenceAngleDeg(sun, tiltDeg, panelAzDeg) {
  return Math.acos(Math.min(1, incidenceCos(sun, tiltDeg, panelAzDeg))) / deg;
}

/** Illustrative sun path: rises due east at 06:00, peaks due south at 12:00, sets west at 18:00. */
export function sunFromTime(hour) {
  const frac = (hour - 6) / 12;
  if (frac <= 0 || frac >= 1) return { elevation: -5, azimuth: frac <= 0 ? 90 : 270 };
  return {
    elevation: REF.sunPeakElevation * Math.sin(Math.PI * frac),
    azimuth: 90 + 180 * frac,
  };
}

/** Effective plane-of-array irradiance = beam × max(0, cos θ). */
export function planeOfArrayIrradiance(beam, sun, tiltDeg, panelAzDeg) {
  return beam * incidenceCos(sun, tiltDeg, panelAzDeg);
}

/** Best attainable cos θ within the rack's mechanical range (used to score CFU 06 practical). */
export function attainableIncidence(sun, range = { tilt: [0, 60], azimuth: [90, 270] }, step = 1) {
  let best = { cos: 0, tilt: range.tilt[0], azimuth: range.azimuth[0] };
  for (let t = range.tilt[0]; t <= range.tilt[1] + EPS; t += step) {
    for (let a = range.azimuth[0]; a <= range.azimuth[1] + EPS; a += step) {
      const c = incidenceCos(sun, t, a);
      if (c > best.cos + EPS) best = { cos: c, tilt: t, azimuth: a };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Whole-day energy of a fixed position (orientation lesson: why fixed arrays face south at tilt ≈ latitude)
// ---------------------------------------------------------------------------------------------

/** Illustrative clear-sky beam: the low morning and evening sun is weaker (its light crosses more air). */
export function clearSkyBeam(elevationDeg) {
  return elevationDeg > 0 ? REF.gRef * Math.sin(elevationDeg * deg) : 0;
}

/** Energy (kWh, "units") a fixed array collects over the simulated clear day at this tilt and direction. */
export function dayEnergyKWh(tiltDeg, panelAzDeg, ratedW = 4 * REF.moduleRatedW) {
  const dt = 0.25;
  let wh = 0;
  for (let h = 6 + dt / 2; h < 18; h += dt) {
    const sun = sunFromTime(h);
    wh += ratedW * irradianceFactor(clearSkyBeam(sun.elevation) * incidenceCos(sun, tiltDeg, panelAzDeg)) * dt;
  }
  return (wh * REF.performanceRatio) / 1000;
}

let bestDay = null;
/** Best fixed position over the whole day within the rack's range (cached). */
export function bestFixedDay() {
  if (bestDay) return bestDay;
  let best = { kWh: 0, tilt: 0, azimuth: 180 };
  for (let t = 0; t <= 60; t++) for (let a = 90; a <= 270; a += 5) {
    const e = dayEnergyKWh(t, a);
    if (e > best.kWh + EPS) best = { kWh: e, tilt: t, azimuth: a };
  }
  bestDay = best;
  return best;
}

// ---------------------------------------------------------------------------------------------
// I–V curve (illustrative explicit model through Isc, the maximum power point and Voc)
// ---------------------------------------------------------------------------------------------

const IV_C2 = (REF.vmp / REF.voc - 1) / Math.log(1 - REF.imp / REF.isc);
const IV_C1 = (1 - REF.imp / REF.isc) * Math.exp(-REF.vmp / (IV_C2 * REF.voc));

/** Current (A) of one module at voltage v (V) under reference conditions. */
export function moduleCurrentAt(v) {
  if (v <= 0) return REF.isc;
  if (v >= REF.voc) return 0;
  return Math.max(0, REF.isc * (1 - IV_C1 * (Math.exp(v / (IV_C2 * REF.voc)) - 1)));
}

/**
 * I–V curve of `series` × `parallel` identical modules. Irradiance scales the current, cell temperature scales the
 * voltage (same factors as the power model, so the curve's maximum power point is the engine's operating point).
 */
export function ivCurve({ g = REF.gRef, tc = REF.tRef, series = 1, parallel = 1, points = 48 } = {}) {
  const kI = irradianceFactor(g) * parallel;
  const kV = temperatureFactor(tc) * series;
  const pts = [];
  for (let n = 0; n <= points; n++) {
    const v = (REF.voc * n) / points;
    pts.push([v * kV, moduleCurrentAt(v) * kI]);
  }
  return { pts, voc: REF.voc * kV, isc: REF.isc * kI, vmp: REF.vmp * kV, imp: REF.imp * kI, pmp: REF.vmp * kV * REF.imp * kI };
}

// ---------------------------------------------------------------------------------------------
// Cell / substring / module model (bounded mismatch model with bypass diodes)
// ---------------------------------------------------------------------------------------------

/** Substring index (0..2) of a cell index (0..59). Cells are numbered row-major, 6 columns. */
export function substringOfCell(cellIndex) {
  const col = cellIndex % REF.cellCols;
  return Math.floor(col / 2);
}

/**
 * Electrical description of one module's three substrings.
 * @param {object} m
 *  g        plane-of-array irradiance on this module (W/m²)
 *  tc       cell temperature (°C)
 *  soiling  fraction of light lost to dust 0..1
 *  shade    optional array(60) of beam-shade fraction per cell 0..1
 *  defects  optional {cellIndex: currentFactor} (authored hotspot / cell damage)
 */
export function moduleSubstrings(m) {
  const tf = temperatureFactor(m.tc ?? REF.tRef);
  const vSub = (REF.vmp / REF.substrings) * tf;
  const soil = Math.min(1, Math.max(0, m.soiling ?? 0));
  const out = [];
  for (let s = 0; s < REF.substrings; s++) {
    let minFactor = Infinity;
    let shadedCells = 0;
    for (let c = 0; c < REF.cellsPerModule; c++) {
      if (substringOfCell(c) !== s) continue;
      const sh = m.shade ? Math.min(1, Math.max(0, m.shade[c] || 0)) : 0;
      if (sh > 0.05) shadedCells++;
      const gCell = (m.g ?? 0) * (1 - soil) * (1 - sh * (1 - REF.diffuseFraction));
      let f = irradianceFactor(gCell);
      if (m.defects && m.defects[c] != null) f *= m.defects[c];
      if (f < minFactor) minFactor = f;
    }
    out.push({ module: m.id, index: s, v: vSub, i: REF.imp * minFactor, shadedCells });
  }
  return out;
}

/**
 * One series string's step-wise P–V behaviour. Substrings carrying less current than the operating
 * current are bypassed by their diode; the string then keeps the remaining voltage.
 * Returns current available at bus voltage V.
 */
function stringCurrentAt(sorted, cumV, V) {
  for (let m = 0; m < sorted.length; m++) {
    if (cumV[m] + EPS >= V) return sorted[m].i;
  }
  return 0;
}

/**
 * Solve the operating point of parallel strings sharing one MPPT bus.
 * @param {Array<Array<substring>>} strings  each string = substrings in series (open strings excluded by caller)
 * @param {{vMin?:number, vMax?:number}} window  optional input voltage window of the connected device
 */
export function solveParallelStrings(strings, window = {}) {
  const prepared = strings.map((subs) => {
    const sorted = [...subs].sort((a, b) => b.i - a.i);
    const cumV = [];
    let acc = 0;
    for (const s of sorted) cumV.push((acc += s.v));
    return { subs, sorted, cumV };
  });
  const vMin = window.vMin ?? 0;
  const vMax = window.vMax ?? Infinity;
  const candidates = new Set();
  for (const p of prepared) for (const v of p.cumV) if (v >= vMin - EPS && v <= vMax + EPS) candidates.add(+v.toFixed(9));
  if (vMin > 0) candidates.add(vMin);
  let best = { V: 0, P: 0, currents: prepared.map(() => 0) };
  for (const V of candidates) {
    if (V <= 0) continue;
    const currents = prepared.map((p) => stringCurrentAt(p.sorted, p.cumV, V));
    const P = V * currents.reduce((a, b) => a + b, 0);
    if (P > best.P + EPS) best = { V, P, currents };
  }
  const stringResults = prepared.map((p, k) => {
    const I = best.currents[k];
    const bypassed = I > EPS ? p.subs.filter((s) => s.i + 1e-6 < I).map((s) => ({ module: s.module, index: s.index })) : [];
    return { V: best.P > 0 ? best.V : 0, I, P: best.V * I, bypassed };
  });
  return { V: best.P > 0 ? best.V : 0, I: best.currents.reduce((a, b) => a + b, 0), P: best.P, strings: stringResults };
}

// ---------------------------------------------------------------------------------------------
// Connection graph / topology validation
// ---------------------------------------------------------------------------------------------

class UnionFind {
  constructor() { this.p = new Map(); }
  find(x) {
    if (!this.p.has(x)) this.p.set(x, x);
    let r = x;
    while (this.p.get(r) !== r) r = this.p.get(r);
    while (this.p.get(x) !== r) { const n = this.p.get(x); this.p.set(x, r); x = n; }
    return r;
  }
  union(a, b) { this.p.set(this.find(a), this.find(b)); }
}

export const TOPOLOGY_ERRORS = Object.freeze({
  OK: 'ok',
  EMPTY: 'empty',
  SHORT_MODULE: 'short_module',
  SHORT_LOAD: 'short_load',
  REVERSED: 'reversed',
  INCOMPLETE: 'incomplete',
  BRANCH: 'branch',
  UNEQUAL: 'unequal',
  UNUSED: 'unused',
});

/**
 * Validate a virtual wiring graph.
 * Terminals: "<moduleId>+", "<moduleId>-", and the load / inverter / meter terminals "L+", "L-".
 * @param {string[]} moduleIds
 * @param {Array<[string,string]>} connections
 * @returns {{valid:boolean, code:string, strings:string[][], series:number, parallel:number, detail?:any}}
 */
export function analyseTopology(moduleIds, connections) {
  const fail = (code, detail) => ({ valid: false, code, strings: [], series: 0, parallel: 0, detail });
  if (!connections || connections.length === 0) return fail(TOPOLOGY_ERRORS.EMPTY);
  const uf = new UnionFind();
  const used = new Set();
  for (const [a, b] of connections) { uf.union(a, b); used.add(a); used.add(b); }
  const net = (t) => uf.find(t);
  const members = new Map();
  const all = ['L+', 'L-', ...moduleIds.flatMap((id) => [`${id}+`, `${id}-`])];
  for (const t of all) {
    const n = net(t);
    if (!members.has(n)) members.set(n, []);
    members.get(n).push(t);
  }
  for (const id of moduleIds) if (net(`${id}+`) === net(`${id}-`) && used.has(`${id}+`)) return fail(TOPOLOGY_ERRORS.SHORT_MODULE, id);
  if (net('L+') === net('L-')) return fail(TOPOLOGY_ERRORS.SHORT_LOAD);
  if (!used.has('L+') || !used.has('L-')) return fail(TOPOLOGY_ERRORS.INCOMPLETE, 'load');

  const posNet = members.get(net('L+'));
  const negNet = members.get(net('L-'));
  if (posNet.some((t) => t.endsWith('-'))) return fail(TOPOLOGY_ERRORS.REVERSED);
  if (negNet.some((t) => t.endsWith('+'))) return fail(TOPOLOGY_ERRORS.REVERSED);

  // Walk each string from the negative bus to the positive bus.
  const starts = negNet.filter((t) => t !== 'L-').map((t) => t.slice(0, -1));
  const visited = new Set();
  const strings = [];
  for (const start of starts) {
    const chain = [];
    let cur = start;
    for (let guard = 0; guard <= moduleIds.length; guard++) {
      if (visited.has(cur)) return fail(TOPOLOGY_ERRORS.BRANCH, cur);
      visited.add(cur);
      chain.push(cur);
      const n = net(`${cur}+`);
      if (n === net('L+')) break;
      const m = members.get(n);
      const others = m.filter((t) => t !== `${cur}+`);
      if (others.length === 0) return fail(TOPOLOGY_ERRORS.INCOMPLETE, cur);
      if (others.length > 1) return fail(TOPOLOGY_ERRORS.BRANCH, cur);
      const next = others[0];
      if (next.startsWith('L') || next.endsWith('+')) return fail(TOPOLOGY_ERRORS.REVERSED, cur);
      cur = next.slice(0, -1);
    }
    strings.push(chain);
  }
  // Any module touched but not part of a complete string → incomplete; untouched → unused.
  for (const id of moduleIds) {
    if (visited.has(id)) continue;
    if (used.has(`${id}+`) || used.has(`${id}-`)) return fail(TOPOLOGY_ERRORS.INCOMPLETE, id);
    return fail(TOPOLOGY_ERRORS.UNUSED, id);
  }
  if (strings.length === 0) return fail(TOPOLOGY_ERRORS.INCOMPLETE);
  const len = strings[0].length;
  if (strings.some((s) => s.length !== len)) return fail(TOPOLOGY_ERRORS.UNEQUAL);
  return { valid: true, code: TOPOLOGY_ERRORS.OK, strings, series: len, parallel: strings.length };
}

/** Canonical wiring for an S×P array of the given module ids (row-major strings). */
export function buildArrayConnections(moduleIds, seriesCount) {
  const conns = [];
  for (let s = 0; s < moduleIds.length / seriesCount; s++) {
    const chain = moduleIds.slice(s * seriesCount, (s + 1) * seriesCount);
    conns.push(['L-', `${chain[0]}-`]);
    for (let k = 0; k < chain.length - 1; k++) conns.push([`${chain[k]}+`, `${chain[k + 1]}-`]);
    conns.push([`${chain[chain.length - 1]}+`, 'L+']);
  }
  return conns;
}

// ---------------------------------------------------------------------------------------------
// System evaluation
// ---------------------------------------------------------------------------------------------

/**
 * Evaluate the full system: modules → topology → (open strings) → inverter.
 * @param {object} input
 *   modules:   [{id, g, tc, soiling, shade, defects}]
 *   topology:  result of analyseTopology
 *   openStrings: Set of string indexes interrupted (fault)
 *   device:    'inverter' | 'meter'  (bench measurement display has no voltage window)
 *   inverterAvailable: boolean
 */
export function evaluateSystem({ modules, topology, openStrings = new Set(), device = 'inverter', inverterAvailable = true }) {
  const byId = new Map(modules.map((m) => [m.id, m]));
  const sumAvailable = modules.reduce((a, m) => a + modulePowerUniformLike(m), 0);
  const result = {
    valid: !!topology?.valid,
    topologyCode: topology?.code ?? 'empty',
    pvAvailableW: 0,
    dcV: 0, dcI: 0, dcW: 0, acW: 0,
    strings: [],
    inverterState: 'idle',
    moduleSumW: sumAvailable,
  };
  if (!topology?.valid) {
    result.inverterState = 'no_input';
    return result;
  }
  const subsByString = topology.strings.map((chain) => chain.flatMap((id) => moduleSubstrings(byId.get(id))));
  const closedIdx = subsByString.map((_, k) => k).filter((k) => !openStrings.has(k));
  // PV availability = unconstrained MPP of the connected strings (what the array could give).
  const avail = solveParallelStrings(closedIdx.map((k) => subsByString[k]));
  result.pvAvailableW = avail.P;

  const isInverter = device === 'inverter';
  const window = isInverter ? { vMin: REF.inverterVmin, vMax: REF.inverterVmax } : {};
  const op = solveParallelStrings(closedIdx.map((k) => subsByString[k]), window);
  // Open-circuit indication for the strings when the inverter is not drawing power (illustrative).
  const stringsOut = topology.strings.map((chain, k) => {
    const idx = closedIdx.indexOf(k);
    const s = idx >= 0 ? op.strings[idx] : null;
    return { modules: chain, open: openStrings.has(k), V: s ? s.V : 0, I: s ? s.I : 0, P: s ? s.P : 0, bypassed: s ? s.bypassed : [] };
  });

  if (isInverter && !inverterAvailable) {
    result.inverterState = 'fault';
    result.strings = stringsOut.map((s) => ({ ...s, I: 0, P: 0, bypassed: [] }));
    result.dcV = avail.V; // array sits near its operating voltage on the display, no current drawn
    return result;
  }
  if (isInverter && avail.V > REF.inverterVmax + EPS) {
    // Array voltage above the illustrative inverter input limit: inverter refuses to start.
    result.inverterState = 'over_voltage';
    result.dcV = avail.V;
    result.strings = stringsOut.map((s) => ({ ...s, I: 0, P: 0, bypassed: [] }));
    return result;
  }
  if (op.P <= EPS) {
    result.inverterState = avail.P > EPS && isInverter ? 'out_of_window' : 'no_input';
    result.strings = stringsOut;
    return result;
  }
  result.dcV = op.V;
  result.dcI = op.I;
  result.dcW = op.P;
  result.strings = stringsOut;
  result.acW = isInverter ? op.P * REF.inverterEff : 0;
  result.inverterState = 'running';
  return result;
}

function modulePowerUniformLike(m) {
  // Per-module stand-alone MPP (used for the "sum of modules" comparison line).
  const subs = moduleSubstrings(m);
  return solveParallelStrings([subs]).P;
}

// ---------------------------------------------------------------------------------------------
// Energy accumulator
// ---------------------------------------------------------------------------------------------

export class EnergyAccumulator {
  constructor() { this.wh = 0; }
  /** @param watts actual delivered power, @param hours simulated time step in hours */
  add(watts, hours) { if (watts > 0 && hours > 0) this.wh += watts * hours; return this.kWh; }
  get kWh() { return this.wh / 1000; }
  reset() { this.wh = 0; }
}

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

export function round(v, dp = 0) {
  const k = 10 ** dp;
  return Math.round(v * k) / k;
}
