// Short feedback line at the top centre (reference "toast"): ok / hint / warn. Text from strings.json, {vars} filled in.
import { t } from './audio.js';
let el = null, tm = 0;
const fmt = (s, o = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => o[k] ?? '');
export function toast(key, kind = 'ok', vars = {}, ms = 4200) {
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); document.body.append(el); el.onclick = hideToast; }
  el.textContent = fmt(t(key) || key, vars); el.className = kind; el.hidden = false;
  clearTimeout(tm); tm = setTimeout(hideToast, ms);
}
export function hideToast() { if (el) el.hidden = true; clearTimeout(tm); }
