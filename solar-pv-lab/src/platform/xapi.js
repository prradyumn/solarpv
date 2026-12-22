/* xAPI event layer — the FLN math games' layer as ported in the Types of Joints playbook (§16): same 7 verbs,
   same statement shape and context fields, sent through the SwiftPAL Platform Bridge declared inline in index.html.
   The lab reports its current screen with setSlide({ id, type, phase, index }).
     activity_launched  "Let's start"                 screen_viewed     tour, each storyboard scene, score, summary
     question_started   each CFU                       question_answered every CFU attempt (score 1 only when right first time)
     activity_completed the "What you learned" screen  hint_used         a hint shown after a wrong answer */

// Lesson codes. TODO: replace with the official codes from the content team (one place).
export const CARD = { skill_code: 'ITI_SOLAR_PV_LAB', lo_code: 'ITI_SOLAR_PV', part_label: '' };
const DEV_MODE = new URLSearchParams(window.location.search).get('dev') === '1';

let current = null;
export const setSlide = (s) => { current = s; };

export const XAPI = (function () {
  const t0 = Date.now();
  const qs = new URLSearchParams(window.location.search);
  let answered = 0, firstTry = 0;
  function fmt(type) {
    type = String(type || '');
    return /DRAG|MATCH|ORDER/.test(type) ? 'drag' : /BUILD|TASK/.test(type) ? 'build' : /NUMERIC/.test(type) ? 'numeric' : 'mcq';
  }
  function ctx() {
    const s = current;
    return {
      skill_code: CARD.skill_code,
      lo_code: CARD.lo_code || String(CARD.skill_code || '').split('_S')[0],
      medium: qs.get('medium') || qs.get('lang') || 'en',
      session_ms: Date.now() - t0,
      question_id: s ? s.id : null,
      question_index: s ? (s.index ?? null) : null,
      template: s ? s.type : null,
      question_format: s ? fmt(s.type) : 'mcq',
      phase: s ? s.phase : null,
      context_id: qs.get('context_id') || null,
      journey_id: qs.get('journey_id') || null,
    };
  }
  function send(verb, object, result) {
    const statement = { verb, object: object || null, result: result || null, context: ctx() };
    // eslint-disable-next-line no-undef
    try { SwiftPAL.sendEvent(statement); } catch (e) { /* analytics must never break the lesson */ }
    try { if (DEV_MODE) XAPI.log.push(statement); } catch (e) { /* ignore */ }
    return statement;
  }
  return {
    log: [],
    launched() { send('activity_launched', { type: 'activity', id: CARD.skill_code }); },
    screen(id) { send('screen_viewed', { type: 'screen', id }); },
    question(id) { send('question_started', { type: 'question', id }); },
    answered(obj, isCorrect, attempt) {
      answered += 1; if (isCorrect && attempt === 1) firstTry += 1;
      send('question_answered', obj, { score: (isCorrect && attempt === 1) ? 1 : 0, attempt, is_correct: !!isCorrect });
    },
    hint(id) { send('hint_used', { type: 'hint', id: id || 'cfu' }); },
    replay(chip) { send('audio_replayed', { type: 'audio', id: chip || 'chip' }); },
    completed() {
      send('activity_completed', { type: 'activity', id: CARD.skill_code },
        { completed: true, progress: 100, score: answered ? Math.round((firstTry / answered) * 100) / 100 : 0, duration_ms: Date.now() - t0 });
    },
  };
})();
try { if (DEV_MODE) window.XAPI = XAPI; } catch (e) { /* ignore */ }

export const tapObj = (id, text, uiIndex, originalIndex) => ({ type: 'text', id, text: text ?? null, mediaUrl: null, ui_index: uiIndex ?? null, original_index: originalIndex ?? null });
export const screen = (id, type, phase, index) => { setSlide({ id, type, phase, index }); XAPI.screen(id); };
export const question = (id, type, phase, index) => { setSlide({ id, type, phase, index }); XAPI.question(id); };
