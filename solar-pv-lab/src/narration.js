// Recorded narration: one clip per on-screen instruction, per language (made by scripts/narration.mjs with
// Narakeet: English "sheela", Gujarati "sandy"). The clip for the current instruction plays when it appears.
// Clips are plain files next to index.html, so they also play from file:// offline:
//   audio/<lang>/<id>.ogg  Ogg Opus — Chrome, Edge, Firefox, Android
//   audio/<lang>/<id>.m4a  AAC     — Safari on Mac, iPhone and iPad (and the fallback if an .ogg fails to load)
// Safari and iOS only allow sound that a tap started, so the first tap anywhere unlocks the audio element.
import manifest from './narration.json';

const STORE = 'pvlab-narration';
const SILENT = 'data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA';

/** The clip id for a dictionary key and its vars (must match narrationLines() in scripts/narration.mjs). */
export const narrationId = (key, vars) => (vars?.n != null ? `${key}-${vars.n}` : key);

export class Narrator {
  constructor() {
    this.el = new Audio();
    this.el.preload = 'auto';
    this.el.setAttribute('playsinline', '');
    let saved = null;
    try { saved = localStorage.getItem(STORE); } catch (e) { /* private mode */ }
    this.on = saved !== 'off';
    this.cur = null; // `${lang}:${id}` of the clip last asked for
    this.listeners = [];
    const can = (type) => /probably|maybe/.test(this.el.canPlayType?.(type) || '');
    // Safari's Ogg support varies by version, so Safari always gets AAC; everyone else Ogg when they can play it
    const safari = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);
    this.exts = (!safari && can('audio/ogg; codecs=opus')) ? ['ogg', 'm4a'] : ['m4a', 'ogg'];
    this.el.addEventListener('error', () => this._fallback());
    this._unlocked = false;
    const unlock = () => {
      if (this._unlocked) return;
      this._unlocked = true;
      removeEventListener('pointerdown', unlock, true);
      removeEventListener('keydown', unlock, true);
      if (this.el.src && !this.el.paused) return; // a clip is already playing
      this.el.src = SILENT;
      this.el.play().catch(() => {});
    };
    addEventListener('pointerdown', unlock, true);
    addEventListener('keydown', unlock, true);
  }

  has(id, lang) { return !!manifest[id]?.[lang]; }

  _start() {
    const { id, lang, ext } = this.want;
    this.el.src = `audio/${lang}/${id}.${this.exts[ext]}`;
    this.el.play().catch((e) => {
      // NotAllowedError: the browser wants a tap first; the next line after a tap will play
      if (e?.name !== 'AbortError' && e?.name !== 'NotAllowedError') this._fallback();
    });
  }

  _fallback() {
    if (!this.want || this.el.src.startsWith('data:')) return;
    if (this.want.ext + 1 >= this.exts.length) return; // both formats failed: the text stays on screen
    this.want.ext++;
    this._start();
  }

  /** Play the clip for this line unless it is already the current one. */
  play(id, lang) {
    const k = `${lang}:${id}`;
    if (k === this.cur && !this._replay) return;
    // the same line asked again right after it started (the screen rendered twice): let it run
    const fresh = k === this.cur && !this.el.paused && this.el.currentTime < 0.6;
    this._replay = false;
    this.cur = k;
    if (fresh) return;
    this.el.pause();
    if (!this.on || !this.has(id, lang)) return;
    this.want = { id, lang, ext: 0 };
    this._start();
  }

  /** The next play() starts its line again even if it is the current one (scene re-entered, language switched). */
  reset() { this._replay = true; }

  stop() { this.el.pause(); }

  setOn(v) {
    this.on = v;
    try { localStorage.setItem(STORE, v ? 'on' : 'off'); } catch (e) { /* ignore */ }
    if (!v) this.el.pause();
    else { this.cur = null; this.reset(); }
    this.listeners.forEach((f) => f(v));
  }

  onChange(f) { this.listeners.push(f); }
}
