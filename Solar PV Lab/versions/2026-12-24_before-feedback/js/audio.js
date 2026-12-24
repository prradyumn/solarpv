import { state } from './state.js';
import { BCP47 } from './i18n.js';
import { asset, versioned } from './preload.js';
export const t = k => (state.S ? state.S[state.lang][k] ?? state.S.en[k] ?? '' : '');

// Ogg Opus is not playable on older Safari / iPadOS: every clip also exists as AAC (.m4a) next to the .opus file.
const probe = typeof Audio !== 'undefined' ? new Audio() : null;
export const OPUS = !!probe && probe.canPlayType('audio/ogg; codecs="opus"') !== '';

// Text-to-speech stand-in for a missing / unplayable recording. Looks like an Audio element to callers
// (pause(), currentTime, 'ended' / 'error' events), so choose() can chain the explanation after it.
class Speech extends EventTarget {
  constructor(text, lang) {
    super();
    const u = this.u = new SpeechSynthesisUtterance(text);
    u.lang = BCP47[lang] || lang;
    u.onend = () => this.dispatchEvent(new Event('ended'));
    u.onerror = () => this.dispatchEvent(new Event('error'));
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
  pause() { this.u.onend = this.u.onerror = null; speechSynthesis.cancel(); }
  set currentTime(v) {}
  set muted(v) { if (v) this.pause(); }
}
const voiceFor = lang => {
  if (typeof speechSynthesis === 'undefined') return false;
  const want = (BCP47[lang] || lang).slice(0, 2);
  return speechSynthesis.getVoices().some(v => v.lang.toLowerCase().startsWith(want));
};
const plain = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\|/g, ' ');
const speak = text => (text && voiceFor(state.lang) ? (state.cur = new Speech(plain(text), state.lang)) : null);

export const stopAudio = () => {
  if (state.cur) { try { state.cur.pause(); state.cur.currentTime = 0; } catch (e) {} state.cur = null; }
};

export const setMuted = on => {
  state.muted = !!on;
  if (state.muted) stopAudio();
};

// k = manifest key; text = what the clip says (used for text-to-speech when there is no recording or it cannot play)
export const say = (k, text) => {
  stopAudio();
  if (state.muted) return null;
  const A = state.A && state.A[state.lang], key = Array.isArray(k) ? k.find(x => A && A[x]) : k;   // list = first key that has a recording
  const f = A && key && A[key];
  if (!f) return speak(text);
  const src = 'assets/audio/' + (OPUS ? f : f.replace(/\.opus$/, '.m4a'));
  const a = state.cur = new Audio(asset(src));                      // local copy from the preloader when there is one
  const play = () => a.play().catch(err => {
    if (err && err.name !== 'NotAllowedError') return;   // media errors are handled by the error event
    const retry = () => { if (state.cur === a) a.play().catch(() => {}); };
    ['pointerdown', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, retry, { once: true, capture: true }));
  });
  a.addEventListener('error', () => {               // retry the original file, AAC, then text speech
    if (state.cur !== a) return;
    if (a.src.startsWith('blob:') && !a.dataset.fb) { a.dataset.fb = 1; a.src = versioned(src); a.load(); play(); return; }
    if (OPUS && f.endsWith('.opus') && !a.dataset.aacFb) { a.dataset.aacFb = 1; a.src = asset('assets/audio/' + f.replace(/\.opus$/, '.m4a')); a.load(); play(); return; }
    const s = speak(text);
    if (s) s.addEventListener('ended', () => a.dispatchEvent(new Event('ended')), { once: true });
  });
  play();
  return a;
};
