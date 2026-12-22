// UI sound effects synthesised with Web Audio (no files), from the playbook (§12): short and quiet.
// Silenced by the Sound setting (state.sound) and in reduced-audio test runs.
let ctx = null, master = null, enabled = true;
export const setSoundEnabled = (on) => { enabled = !!on; };
function audio() {
  if (!enabled) return null;
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      ctx = new AC(); master = ctx.createGain(); master.gain.value = 0.22; master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch (e) { return null; }
}
function note(c, freq, at, dur = 0.18, type = 'sine', gain = 1) {
  const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
const SOUNDS = {
  tap: (c) => note(c, 1320, 0, 0.05, 'triangle', 0.35),
  correct: (c) => { note(c, 880, 0, 0.22); note(c, 1318.5, 0.09, 0.32); },
  wrong: (c) => { note(c, 311, 0, 0.18, 'triangle', 0.6); note(c, 262, 0.1, 0.26, 'triangle', 0.55); },
  sparkle: (c) => [1568, 1976, 2349].forEach((f, i) => note(c, f, i * 0.06, 0.2, 'sine', 0.45)),
  finish: (c) => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => note(c, f, i * 0.11, i === 3 ? 0.6 : 0.22, 'sine', 0.8)),
};
export function sfx(name) {
  const c = audio(), s = SOUNDS[name];
  if (c && s) { try { s(c); } catch (e) { /* never break the lesson */ } }
}
