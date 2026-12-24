// Checks for understanding (CFU 00–12 of the reference flow) and rubric scoring. Numbers in the questions are for OUR system
// (8 × 540 W, two strings of 4, 4 kW inverter at 97 %) and come from the engine — see source/reference/gap-analysis.md and the
// check in source/tests/flow-numbers.test.mjs.
//   choice : tap an answer (shuffled) · pick : tap the part in 3D or in the list · order : tap the items in order
//   numeric: type a number · task : do it in 3D, then Submit (never revealed)
// Feedback that teaches: wrong first try -> hint for that answer, try again (option crossed out); second wrong try -> the answer is
// revealed with its explanation (scores 0). Wrong answers to critical (safety) CFUs set a safety flag on the trainer report.
import { F } from './fstate.js';

export const CFUS = {
  '00': { type: 'choice', q: 'cfu.00.q', options: ['opt.b.fix', 'opt.b.on', 'opt.b.swap'], correct: 'opt.b.fix', hint: 'cfu.00.hint', explain: 'cfu.00.explain', critical: true, competency: 'safety' },
  '01': { type: 'choice', q: 'cfu.01.q', options: ['opt.live.no', 'opt.live.off', 'opt.live.dc'], correct: 'opt.live.no', hint: 'cfu.01.hint', explain: 'cfu.01.explain', critical: true, competency: 'safety' },
  '02': { type: 'pick', q: 'cfu.02.q', correct: id => id === 'component:inverter', hint: 'cfu.02.hint', explain: 'cfu.02.explain', competency: 'identification',
    list: ['component:module', 'component:protection', 'component:inverter', 'component:meter', 'component:acdist'] },
  '03': { type: 'order', q: 'cfu.03.q', items: ['h.cell', 'h.module', 'h.string', 'h.array'], hint: 'cfu.03.hint', explain: 'cfu.03.explain', competency: 'identification' },
  '04': { type: 'pick', q: 'cfu.04.q', correct: id => id === 'layer:cells', hint: 'cfu.04.hint', explain: 'cfu.04.explain', competency: 'identification',
    list: ['layer:glass', 'layer:eva', 'layer:cells', 'layer:backsheet', 'layer:jbox'] },
  '05': { type: 'choice', q: 'cfu.05.q', options: ['opt.p1080', 'opt.p2150', 'opt.p4320'], correct: 'opt.p2150', hint: 'cfu.05.hint', explain: 'cfu.05.explain', competency: 'measurement' },
  '06': { type: 'choice', q: 'cfu.06.q', options: ['opt.or.s23', 'opt.or.e23', 'opt.or.s45'], correct: 'opt.or.s23', hint: 'cfu.06.hint', explain: 'cfu.06.explain', competency: 'measurement' },
  '07': { type: 'task', q: 'cfu.07.q', note: 'cfu.07.wiring', hint: 'cfu.07.hint', explain: 'cfu.07.explain', competency: 'configuration',
    check: () => F.bench && F.bench.topo.valid && F.bench.topo.series === 2 && Math.abs(F.bench.v - 83.2) < 3 },
  '08': { type: 'choice', q: 'cfu.08.q', options: ['opt.series', 'opt.parallel', 'opt.equal'], correct: 'opt.equal', hint: 'cfu.08.hint', explain: 'cfu.08.explain', competency: 'configuration' },
  '09p': { type: 'choice', q: 'cfu.09p.q', options: ['opt.s8a', 'opt.s8b', 'opt.s8c'], correct: 'opt.s8a', hint: 'cfu.09p.hint', explain: 'cfu.09p.explain', competency: 'configuration',
    precondition: () => F.roofOk(), preconditionMsg: 'cfu.09p.needArray' },
  '09': { type: 'choice', q: 'cfu.09.q', options: ['opt.shade.interdep', 'opt.shade.diode', 'opt.shade.cool'], correct: 'opt.shade.interdep', hint: 'cfu.09.hint', explain: 'cfu.09.explain', competency: 'explanation' },
  '10': { type: 'choice', q: 'cfu.10.q', options: ['opt.p3710', 'opt.p4320', 'opt.p4930'], correct: 'opt.p3710', hint: 'cfu.10.hint', explain: 'cfu.10.explain', competency: 'measurement' },
  '11': { type: 'numeric', q: 'cfu.11.q', answer: 2910, tolerance: 1, hint: 'cfu.11.hint', explain: 'cfu.11.explain', competency: 'measurement' },
  '12': { type: 'choice', q: 'cfu.12.q', options: ['opt.iso.off', 'opt.iso.gloves', 'opt.iso.inv'], correct: 'opt.iso.off', hint: 'cfu.12.hint', explain: 'cfu.12.explain', critical: true, competency: 'safety' },
};

export const cfuDone = r => !!(r && (r.correct || r.revealed));
const rec = id => (F.progress.cfu[id] = F.progress.cfu[id] || { attempts: 0, correct: false, firstTry: false, hints: 0 });
export function revealCfu(id) { rec(id).revealed = true; }
export function recordAttempt(id, correct) {
  const r = rec(id);
  r.attempts += 1;
  if (correct && !r.correct) { r.correct = true; r.firstTry = r.attempts === 1; }
  if (!correct) r.hints += 1;
  if (CFUS[id] && CFUS[id].critical && !correct) F.progress.safetyFlag = true;
  return { correct, firstTry: r.firstTry, attempts: r.attempts };
}

const RUBRIC = [['safety', 20], ['identification', 10], ['configuration', 20], ['measurement', 20], ['diagnosis', 20], ['explanation', 10]];
const cfuScore = r => (!r || !r.correct ? 0 : r.firstTry ? 1 : .6);
export function computeReport() {
  const p = F.progress, buckets = Object.fromEntries(RUBRIC.map(([k]) => [k, []]));
  for (const [id, def] of Object.entries(CFUS)) buckets[def.competency].push(cfuScore(p.cfu[id]));
  buckets.safety.push(Math.min(1, (p.hazards.length || 0) / 5));
  buckets.identification.push(Math.min(1, (p.components.length || 0) / 9));
  if (p.tasks.orientChallenge != null) buckets.measurement.push(p.tasks.orientChallenge ? 1 : .4);
  const missions = [F.missionResult, F.assessmentResult].filter(Boolean);
  for (const m of missions) for (const f of m.faults) {
    buckets.diagnosis.push(f.diagnosed ? (f.dxAttempts <= 1 ? 1 : f.dxAttempts === 2 ? .7 : .5) * (f.evidenceOk ? 1 : .6) : 0);
    buckets.explanation.push(f.remedied ? (f.rmAttempts <= 1 ? 1 : .6) : 0);
  }
  const rows = RUBRIC.map(([k, w]) => { const a = buckets[k]; return { key: k, weight: w, score: a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0 }; });
  const total = rows.reduce((a, r) => a + r.score * r.weight, 0), ids = Object.keys(CFUS);
  const firstTry = ids.filter(id => p.cfu[id] && p.cfu[id].firstTry).length;
  const hints = ids.reduce((a, id) => a + ((p.cfu[id] && p.cfu[id].hints) || 0), 0) + missions.reduce((a, m) => a + (m.hints || 0), 0);
  const evidence = missions.reduce((a, m) => a + ((m.evidence && m.evidence.length) || 0), 0);
  return { rows, total, firstTry, cfuCount: ids.length, hints, evidence, practice: rows.filter(r => r.score < .6).map(r => r.key), safetyFlag: p.safetyFlag, missions };
}
export const level = s => (s >= .8 ? 3 : s >= .5 ? 2 : 1);
