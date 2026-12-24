// MCQ card logic of the template (Types of Plants / Joints), unchanged: pick an option -> Submit -> green / red, a hint + second try
// after a wrong first answer, explanation, Continue.  Progress lives in opts.ui so a language change redraws the same state.
import { t, say } from './audio.js';
import { E, btn } from './dom.js';
import { sfx } from './sfx.js';

export const shuffled = n => { const a = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
//   opts.ui      : object that keeps the student's progress on this question ({ order, sel, wrong: [], tries, done }); the question is
//                  redrawn from it (e.g. after a language change), so the chosen / crossed-out / answered options are not lost
export function choose(p, labels, correct, okTxt, noTxt, done, opts = {}) {
  const ui = opts.ui || {};
  let sel = -1, locked = false, tries = ui.tries || 0;
  const order = ui.order || (ui.order = opts.shuffle ? shuffled(labels.length) : [...labels.keys()]);
  const btns = [], fb = E('p', 'fb', p); fb.hidden = true; fb.setAttribute('role', 'status'); fb.setAttribute('aria-live', 'polite');
  // the wrong first try: that option stays crossed out, its hint shows (voice = recorded hint, else text-to-speech)
  const crossOut = (n, voice) => {
    const hint = opts.hints[n]; btns[n].classList.remove('sel'); btns[n].classList.add('no'); btns[n].disabled = true;
    fb.hidden = false; fb.className = 'fb no'; fb.textContent = hint + ' ' + t('tryAgain') + '.';
    if (voice) say(opts.hintKey ? opts.hintKey(n) : 'incorrect', hint);
  };
  // answered: only the chosen + the right option stay (css), explanation, Continue
  const finish = (n, voice) => {
    const ok = n === correct;
    locked = true; p.classList.add('answered'); btns.forEach(x => { x.disabled = true; x.classList.remove('sel'); });
    btns[n].classList.add(ok ? 'ok' : 'no'); if (!ok) btns[correct].classList.add('ok');
    fb.hidden = false; fb.className = 'fb ' + (ok ? 'ok' : 'no'); fb.textContent = ok ? okTxt : noTxt;
    sub.remove();
    const next = btn(p, t('cont'), () => done(ok && tries === 1));
    next.focus({ preventScroll: true });
    // voice: the explanation that matches this answer (it already starts with "Yes!" / names the right joint); a plain "correct" / "incorrect" only when there is none
    if (voice) { if (opts.explain) say(opts.explain(ok), ok ? okTxt : noTxt); else say(ok ? 'correct' : 'incorrect', t(ok ? 'correct' : 'incorrect')); }
  };
  const pick = n => { sel = ui.sel = n; btns.forEach((x, i) => x.classList.toggle('sel', i === n)); sub.disabled = n < 0; };
  const sub = btn(p, t('submit'), () => {
    if (sel < 0) return;
    tries = ui.tries = tries + 1;
    const ok = sel === correct, hint = opts.hints && opts.hints[sel];
    if (opts.onAnswer) opts.onAnswer(sel, ok, tries, labels[sel], order.indexOf(sel));   // xAPI question_answered (every attempt)
    if (!ok && hint && tries === 1) {                              // first wrong try: hint + try again
      sfx('wrong'); (ui.wrong = ui.wrong || []).push(sel); crossOut(sel, true); pick(-1); return;
    }
    sfx(ok ? 'correct' : 'wrong'); ui.done = sel; finish(sel, true);
  });
  sub.disabled = true;
  order.forEach(n => {
    const b = E('button', 'opt', p, labels[n]); b.type = 'button'; p.insertBefore(b, fb); btns[n] = b;
    b.onclick = () => { if (locked) return; sfx('tap'); pick(n); };
  });
  // redrawn (language change): put back what the student had done. Something already submitted plays its feedback again, in the new
  // language: the explanation of an answered question, else the hint of the wrong first try. Returns true when feedback is playing.
  const wrong = ui.wrong || [], answered = ui.done != null;
  wrong.forEach((n, i) => crossOut(n, !answered && i === wrong.length - 1));
  if (answered) finish(ui.done, true);
  else if (ui.sel != null && ui.sel >= 0) pick(ui.sel);
  return answered || wrong.length > 0;
}

