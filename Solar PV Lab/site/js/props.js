// Draggable shade objects (S4): leaf, bird dropping, paper sheet. Drag a chip from the card onto a module (or tap the chip: it drops
// onto a cell of M03); drag a placed object to move it, drag it off the array to remove it.  Objects lie on the glass and follow the
// module when it is tilted / turned; their footprint feeds the engine as per-cell cover (lab.propsChanged).
import * as sc from './scene.js';
import { lab, propsChanged } from './lab.js';
import { sfx } from './sfx.js';

const OPAC = { leaf: .97, dropping: .9, paper: .98 };
const SIZE = { leaf: [.21, .12], dropping: [.07, .07], paper: [.37, .62] };    // metres (ellipse / rect footprint)
let drag = null, onChange = () => {}, canvasOff = null;

// snap: the leaf sits on one cell, the paper on one pair of columns (= one bypass section)
function snap(kind, m, u, v) {
  if (kind === 'leaf') return [(Math.min(5, Math.floor(u * 6)) + .5) / 6, (Math.min(23, Math.floor(v * 24)) + .5) / 24];
  if (kind === 'paper') { const [w, h] = sc.moduleCellSize(m), hv = SIZE.paper[1] / 2 / h; return [(Math.min(2, Math.floor(u * 3)) + .5) / 3, Math.min(1 - hv, Math.max(hv, v))]; }
  return [u, v];
}
function place(p, m, u, v) {
  [u, v] = snap(p.o.kind, m, u, v);
  Object.assign(p.o, { m, u, v });
  sc.placeProp(p.mesh, m, u, v, p.o.rot);
}
export function addProp(kind, m = 2, u = .42, v = .46) {
  const mesh = sc.makeProp(kind);
  const p = { mesh, o: { kind, m, u, v, rot: kind === 'leaf' ? 0 : 0, w: SIZE[kind][0], h: SIZE[kind][1], opacity: OPAC[kind] } };
  place(p, m, u, v); lab.props.push(p); propsChanged(); onChange(p); return p;
}
export function removeProp(p) { p.mesh.removeFromParent(); lab.props.splice(lab.props.indexOf(p), 1); propsChanged(); onChange(null); }
export function clearProps() { lab.props.slice().forEach(p => p.mesh.removeFromParent()); lab.props.length = 0; propsChanged(); onChange(null); }

// chip in the card: pointer-drag onto the array, or click (keyboard / quick tap) to drop it on a default cell
export function chip(btnEl, kind) {
  let moved = false, sx = 0, sy = 0;
  btnEl.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    sx = e.clientX; sy = e.clientY; moved = false;
    const id = e.pointerId;
    const mv = ev => {
      if (ev.pointerId !== id) return;
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 8) return;
      if (!moved) { moved = true; drag = { p: null, kind }; ghost(kind, true); sc.controls.enabled = false; }
      moveDrag(ev.clientX, ev.clientY);
    };
    const up = ev => {
      if (ev.pointerId !== id) return;
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      if (moved) endDrag(ev.clientX, ev.clientY);
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  btnEl.addEventListener('click', () => { if (moved) { moved = false; return; } sfx('tap'); addProp(kind, 2, .42, .46); });
}
let ghostEl = null;
function ghost(kind, on, x, y) {
  if (on && !ghostEl) { ghostEl = document.createElement('div'); ghostEl.className = 'prop-ghost ' + kind; document.body.append(ghostEl); }
  if (!on && ghostEl) { ghostEl.remove(); ghostEl = null; }
  if (ghostEl && x != null) ghostEl.style.transform = `translate(${x - 22}px, ${y - 22}px)`;
}
function moveDrag(x, y) {
  const hit = sc.pickModule(x, y);
  if (hit) {
    if (!drag.p) { drag.p = { mesh: sc.makeProp(drag.kind), o: { kind: drag.kind, m: hit.m, u: hit.u, v: hit.v, rot: 0, w: SIZE[drag.kind][0], h: SIZE[drag.kind][1], opacity: OPAC[drag.kind] } }; lab.props.push(drag.p); }
    drag.p.mesh.visible = true; place(drag.p, hit.m, hit.u, hit.v); ghost(drag.kind, false); propsChanged();
  } else {
    if (drag.p) { drag.p.mesh.visible = false; }
    ghost(drag.kind, true, x, y);
  }
}
function endDrag(x, y) {
  const hit = sc.pickModule(x, y);
  ghost(null, false); sc.controls.enabled = true;
  if (drag && drag.p) {
    if (!hit) removeProp(drag.p); else { sfx('tap'); propsChanged(); onChange(drag.p); }
  }
  drag = null;
}
// drag objects that are already on the glass
export function enableCanvasDrag(cb) {
  onChange = cb || (() => {});
  const cv = document.getElementById('c');
  const down = e => {
    if (!lab.props.length) return;
    const hit = sc.pickModule(e.clientX, e.clientY); if (!hit) return;
    const [w, h] = sc.moduleCellSize(hit.m);
    const p = lab.props.find(q => q.o.m === hit.m && Math.hypot((q.o.u - hit.u) * w, (q.o.v - hit.v) * h) < Math.max(q.o.w, q.o.h) * .6);
    if (!p) return;
    e.stopImmediatePropagation(); e.preventDefault(); sc.controls.enabled = false; drag = { p, kind: p.o.kind };
    const id = e.pointerId;
    const mv = ev => { if (ev.pointerId === id) moveDrag(ev.clientX, ev.clientY); };
    const up = ev => { if (ev.pointerId !== id) return; removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); endDrag(ev.clientX, ev.clientY); };
    addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true);
  };
  cv.addEventListener('pointerdown', down, true);
  canvasOff = () => cv.removeEventListener('pointerdown', down, true);
  return () => { canvasOff && canvasOff(); canvasOff = null; onChange = () => {}; };
}
