// Lesson-flow state (reference flow s00–s14 + stall demo d0–d7). One mutable object; set() merges a patch and asks the HUD to update.
// Progress survives Previous / Next and a language change; "Play again" clears it.
const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
export const newProgress = () => ({ ppe: [], hazards: [], components: [], cfu: {}, tasks: {}, sections: [], layers: [], levels: [], safetyFlag: false });
export const F = {
  mode: q.get('mode') === 'demo' ? 'demo' : 'class',
  role: q.get('trainer') === '1' ? 'trainer' : 'learner',
  trainerFault: q.get('fault') || null,
  missionSeed: q.get('seed') != null ? +q.get('seed') : null,
  idx: 0, entered: false,
  progress: newProgress(),
  cfuOpen: null, info: null, selected: null,
  build: null, builds: {}, testing: null, marks: [], mission: null, missionResult: null, assessmentResult: null,
  endScreen: null, reportOpen: false,
  overlays: { xray: false, thermal: false, flow: false },
  bench: { cables: [], sel: null, topo: { valid: false, code: 'empty' }, v: 0, i: 0, p: 0 },
  roof: { cables: [], sel: null, topo: { valid: false, code: 'empty' } },
  site: 'A', solo: null, wireGuide: false, explode: 0, cellZoom: false, hintsReduced: false,
  swifteeOpen: false, messages: [], narration: true,
  roofOk() { const tp = F.roof.topo; return !!(tp.valid && tp.series === 4 && tp.parallel === 2 && F.invRunning); },
  invRunning: false,
};
const subs = new Set();
export const onChange = fn => { subs.add(fn); return () => subs.delete(fn); };
let queued = false;
export function set(patch = {}) {
  Object.assign(F, patch);
  if (queued) return; queued = true;
  queueMicrotask(() => { queued = false; subs.forEach(f => { try { f(); } catch (e) { console.error(e); } }); });
}
export const progress = fn => { fn(F.progress); set(); };
