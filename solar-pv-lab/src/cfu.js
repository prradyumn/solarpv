// Checks for understanding (CFU 01–11 + practicals) and rubric scoring.
// Comprehension is measured through action, prediction and evidence, not only multiple choice.

export const CFUS = {
  '00': { type: 'choice', q: 'cfu.00.q', options: ['opt.b.fix', 'opt.b.on', 'opt.b.swap'], correct: 'opt.b.fix', hint: 'cfu.00.hint', explain: 'cfu.00.explain', critical: true, competency: 'safety' },
  '01': { type: 'choice', q: 'cfu.01.q', options: ['opt.live.no', 'opt.live.off', 'opt.live.dc'], correct: 'opt.live.no', hint: 'cfu.01.hint', explain: 'cfu.01.explain', critical: true, competency: 'safety' },
  '02': { type: 'pick', q: 'cfu.02.q', correct: (id) => id === 'component:inverter', hint: 'cfu.02.hint', explain: 'cfu.02.explain', competency: 'identification',
    list: ['component:module', 'component:protection', 'component:inverter', 'component:meter', 'component:acdist'] },
  '03': { type: 'order', q: 'cfu.03.q', items: ['h.cell', 'h.module', 'h.string', 'h.array'], hint: 'cfu.03.hint', explain: 'cfu.03.explain', competency: 'identification' },
  '04': { type: 'pick', q: 'cfu.04.q', correct: (id) => id === 'layer:cells', hint: 'cfu.04.hint', explain: 'cfu.04.explain', competency: 'identification',
    list: ['layer:glass', 'layer:encapF', 'layer:cells', 'layer:backsheet', 'layer:jbox'] },
  '05': { type: 'choice', q: 'cfu.05.q', options: ['opt.w250', 'opt.w500', 'opt.w1000'], correct: 'opt.w500', hint: 'cfu.05.hint', explain: 'cfu.05.explain', competency: 'measurement' },
  '06': { type: 'choice', q: 'cfu.06.q', options: ['opt.or.s23', 'opt.or.e23', 'opt.or.s45'], correct: 'opt.or.s23', hint: 'cfu.06.hint', explain: 'cfu.06.explain', competency: 'measurement' },
  '07': { type: 'task', q: 'cfu.07.q', note: 'cfu.07.wiring', hint: 'cfu.07.hint', explain: 'cfu.07.explain', competency: 'configuration',
    check: (app) => app.bench.topology.valid && app.bench.topology.series === 2 && Math.abs(app.bench.dcV - 60) < 1 },
  '08': { type: 'choice', q: 'cfu.08.q', options: ['opt.series', 'opt.parallel', 'opt.equal'], correct: 'opt.equal', hint: 'cfu.08.hint', explain: 'cfu.08.explain', competency: 'configuration' },
  '09p': { type: 'choice', q: 'cfu.09p.q', options: ['opt.s4a', 'opt.s4b', 'opt.s4c'], correct: 'opt.s4a', hint: 'cfu.09p.hint', explain: 'cfu.09p.explain', competency: 'configuration',
    precondition: (app) => app.roof.topology.valid && app.roof.topology.series === 2 && app.roof.topology.parallel === 2 && app.roof.inverterState === 'running',
    preconditionMsg: 'cfu.09p.needArray' },
  '09': { type: 'choice', q: 'cfu.09.q', options: ['opt.shade.interdep', 'opt.shade.diode', 'opt.shade.cool'], correct: 'opt.shade.interdep', hint: 'cfu.09.hint', explain: 'cfu.09.explain', competency: 'explanation' },
  '10': { type: 'choice', q: 'cfu.10.q', options: ['opt.w840', 'opt.w1000', 'opt.w1160'], correct: 'opt.w840', hint: 'cfu.10.hint', explain: 'cfu.10.explain', competency: 'measurement' },
  '11': { type: 'numeric', q: 'cfu.11.q', answer: 768, tolerance: 1, hint: 'cfu.11.hint', explain: 'cfu.11.explain', competency: 'measurement' },
  // isolation before touching a connector (DGT shutdown procedure): asked after the troubleshooting mission
  '12': { type: 'choice', q: 'cfu.12.q', options: ['opt.iso.off', 'opt.iso.gloves', 'opt.iso.inv'], correct: 'opt.iso.off', hint: 'cfu.12.hint', explain: 'cfu.12.explain', critical: true, competency: 'safety' },
};

/** A CFU is finished when it was answered correctly, or when the answer was revealed after a second wrong try (playbook §11). */
export const cfuDone = (r) => !!(r && (r.correct || r.revealed));

/** Mark a CFU as revealed (shown the right answer after two wrong tries; scores 0). */
export function revealCfu(app, id) {
  app.progress((p) => { const r = (p.cfu[id] ||= { attempts: 0, correct: false, firstTry: false, hints: 0 }); r.revealed = true; });
}

/** Record an attempt. Returns {correct, firstTry}. */
export function recordAttempt(app, id, correct) {
  let result;
  app.progress((p) => {
    const r = (p.cfu[id] ||= { attempts: 0, correct: false, firstTry: false, hints: 0 });
    r.attempts += 1;
    if (correct && !r.correct) {
      r.correct = true;
      r.firstTry = r.attempts === 1;
    }
    if (!correct) r.hints += 1;
    if (CFUS[id]?.critical && !correct) p.safetyFlag = true;
    result = { correct, firstTry: r.firstTry, attempts: r.attempts };
  });
  app.log('cfu', { id, correct });
  return result;
}

const RUBRIC = [
  ['safety', 20], ['identification', 10], ['configuration', 20], ['measurement', 20], ['diagnosis', 20], ['explanation', 10],
];

/** Score a CFU record: 1 first try, 0.6 after hints, 0 not completed. */
function cfuScore(r) {
  if (!r || !r.correct) return 0;
  return r.firstTry ? 1 : 0.6;
}

export function computeReport(app) {
  const p = app.state.progress;
  const buckets = Object.fromEntries(RUBRIC.map(([k]) => [k, []]));
  for (const [id, def] of Object.entries(CFUS)) buckets[def.competency].push(cfuScore(p.cfu[id]));
  // Safety also credits the hazard inspection; identification credits component exploration.
  buckets.safety.push(Math.min(1, (p.hazards?.length || 0) / 5));
  buckets.identification.push(Math.min(1, (p.components?.length || 0) / 9));
  // Orientation practical (scene 7) counts towards measurement interpretation.
  if (p.tasks.orientChallenge != null) buckets.measurement.push(p.tasks.orientChallenge ? 1 : 0.4);
  // Diagnosis & explanation from missions (scene 13 + 14).
  const missions = [app.state.missionResult, app.state.assessmentResult].filter(Boolean);
  for (const m of missions) {
    for (const f of m.faults) {
      buckets.diagnosis.push(f.diagnosed ? (f.dxAttempts <= 1 ? 1 : f.dxAttempts === 2 ? 0.7 : 0.5) * (f.evidenceOk ? 1 : 0.6) : 0);
      buckets.explanation.push(f.remedied ? (f.rmAttempts <= 1 ? 1 : 0.6) : 0);
    }
  }
  const rows = RUBRIC.map(([k, w]) => {
    const arr = buckets[k];
    const score = arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
    return { key: k, weight: w, score };
  });
  const total = rows.reduce((a, r) => a + r.score * r.weight, 0);
  const cfuIds = Object.keys(CFUS);
  const firstTry = cfuIds.filter((id) => p.cfu[id]?.firstTry).length;
  const hints = cfuIds.reduce((a, id) => a + (p.cfu[id]?.hints || 0), 0) + missions.reduce((a, m) => a + (m.hints || 0), 0);
  const evidence = missions.reduce((a, m) => a + (m.evidence?.length || 0), 0);
  const practice = rows.filter((r) => r.score < 0.6).map((r) => r.key);
  return { rows, total, firstTry, cfuCount: cfuIds.length, hints, evidence, practice, safetyFlag: p.safetyFlag, missions };
}

export function level(score) {
  return score >= 0.8 ? 3 : score >= 0.5 ? 2 : 1;
}
