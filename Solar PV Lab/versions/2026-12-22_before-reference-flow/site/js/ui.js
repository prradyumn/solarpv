// Touch-friendly, keyboard-accessible controls for the cards: segmented buttons, a slider, and a round dial (tilt / direction).
import { E } from './dom.js';
import { sfx } from './sfx.js';

// segmented buttons: items = [label...], value = index; onPick(i)
export function segmented(par, items, value, onPick, label = '') {
  const g = E('div', 'seg', par); g.setAttribute('role', 'radiogroup'); if (label) g.setAttribute('aria-label', label);
  const bs = items.map((txt, i) => {
    const b = E('button', 'seg-b' + (i === value ? ' on' : ''), g, txt); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(i === value));
    b.onclick = () => { sfx('tap'); set(i); onPick(i); };
    return b;
  });
  const set = i => bs.forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-checked', String(k === i)); });
  return { el: g, set };
}
// slider with a live value read-out. fmt(v) -> text
export function slider(par, { label, min, max, step, value, fmt, onInput }) {
  const row = E('label', 'sld', par), top = E('span', 'sld-top', row); E('span', 'sld-l', top, label); const val = E('b', 'sld-v', top, fmt(value));
  const inp = E('input', '', row); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = value; inp.setAttribute('aria-label', label);
  const paint = () => { const f = (inp.value - min) / (max - min) * 100; inp.style.setProperty('--f', f + '%'); val.textContent = fmt(+inp.value); inp.setAttribute('aria-valuetext', fmt(+inp.value)); };
  inp.addEventListener('input', () => { paint(); onInput(+inp.value); });
  paint();
  return { el: row, set: v => { inp.value = v; paint(); }, input: inp };
}
// round dial. kind 'tilt' (0..60, a panel seen from the side) or 'dir' (0..360 compass). value in degrees.
export function dial(par, { kind, label, value, onInput, marks = [] }) {
  const wrap = E('div', 'dial dial-' + kind, par), cap = E('div', 'dial-cap', wrap); E('span', 'dial-l', cap, label); const val = E('b', 'dial-v', cap, '');
  const S = 'http://www.w3.org/2000/svg', svg = document.createElementNS(S, 'svg'); svg.setAttribute('viewBox', '0 0 120 120'); svg.setAttribute('class', 'dial-svg');
  svg.setAttribute('role', 'slider'); svg.setAttribute('tabindex', '0'); svg.setAttribute('aria-label', label);
  const min = kind === 'tilt' ? 0 : 0, max = kind === 'tilt' ? 60 : 359, stepKey = kind === 'tilt' ? 1 : 5;
  svg.setAttribute('aria-valuemin', min); svg.setAttribute('aria-valuemax', max);
  const el = (t, a) => { const n = document.createElementNS(S, t); for (const k in a) n.setAttribute(k, a[k]); svg.appendChild(n); return n; };
  let needle, panel, knob;
  if (kind === 'dir') {
    el('circle', { cx: 60, cy: 60, r: 50, class: 'd-ring' });
    for (let a = 0; a < 360; a += 15) { const r0 = a % 90 ? 45 : 41, x = Math.sin(a * Math.PI / 180), y = -Math.cos(a * Math.PI / 180); el('line', { x1: 60 + x * r0, y1: 60 + y * r0, x2: 60 + x * 50, y2: 60 + y * 50, class: 'd-tick' }); }
    marks.forEach(([txt, a]) => { const x = Math.sin(a * Math.PI / 180), y = -Math.cos(a * Math.PI / 180); const t = el('text', { x: 60 + x * 31, y: 60 + y * 31 + 4, class: 'd-mark' + (a === 0 ? ' n' : '') }); t.textContent = txt; });
    needle = el('path', { d: 'M60 18 L66 60 L54 60 Z', class: 'd-needle' });
    el('circle', { cx: 60, cy: 60, r: 6, class: 'd-hub' });
  } else {
    el('path', { d: 'M14 100 A86 86 0 0 1 ' + (14 + 86 * Math.cos(Math.PI / 3)) + ' ' + (100 - 86 * Math.sin(Math.PI / 3)), class: 'd-arc' });
    el('line', { x1: 10, y1: 100, x2: 112, y2: 100, class: 'd-ground' });
    for (let a = 0; a <= 60; a += 10) { const x = Math.cos(a * Math.PI / 180), y = -Math.sin(a * Math.PI / 180); el('line', { x1: 14 + x * 80, y1: 100 + y * 80, x2: 14 + x * 88, y2: 100 + y * 88, class: 'd-tick' }); }
    panel = el('rect', { x: 14, y: 96, width: 78, height: 8, rx: 2, class: 'd-panel' });
    knob = el('circle', { cx: 92, cy: 100, r: 7, class: 'd-knob' });
  }
  let v = value;
  const draw = () => {
    if (kind === 'dir') { needle.setAttribute('transform', `rotate(${v} 60 60)`); }
    else { panel.setAttribute('transform', `rotate(${-v} 14 100)`); const a = v * Math.PI / 180; knob.setAttribute('cx', 14 + 78 * Math.cos(a)); knob.setAttribute('cy', 100 - 78 * Math.sin(a)); }
    const txt = Math.round(v) + '°'; val.textContent = txt; svg.setAttribute('aria-valuenow', Math.round(v)); svg.setAttribute('aria-valuetext', (wrap.fmt ? wrap.fmt(v) : txt));
    if (wrap.fmt) val.textContent = wrap.fmt(v);
  };
  const setV = (nv, fire = true) => {
    nv = kind === 'dir' ? ((Math.round(nv / 5) * 5) % 360 + 360) % 360 : Math.max(0, Math.min(60, Math.round(nv)));
    if (nv === v) return; v = nv; draw(); if (fire) onInput(v);
  };
  const fromPointer = e => {
    const r = svg.getBoundingClientRect(), sx = 120 / r.width;
    const px = (e.clientX - r.left) * sx, py = (e.clientY - r.top) * sx;
    if (kind === 'dir') setV(Math.atan2(px - 60, -(py - 60)) * 180 / Math.PI);
    else setV(Math.atan2(100 - py, Math.max(1, px - 14)) * 180 / Math.PI);
  };
  svg.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); svg.setPointerCapture(e.pointerId); svg.focus({ preventScroll: true }); fromPointer(e); });
  svg.addEventListener('pointermove', e => { if (svg.hasPointerCapture(e.pointerId)) fromPointer(e); });
  svg.addEventListener('keydown', e => {
    const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 3, PageDown: -3 }[e.key];
    if (d) { e.preventDefault(); setV(v + d * stepKey); } else if (e.key === 'Home') setV(min); else if (e.key === 'End') setV(max);
  });
  wrap.append(svg); draw();
  return { el: wrap, set: nv => { v = nv; draw(); }, get value() { return v; }, setFmt(f) { wrap.fmt = f; draw(); } };
}
