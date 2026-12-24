// World-space labels with leader lines (the template's look: black pill, grey line fading toward the label, knob on the object;
// cyan when selected, a green tick once explored).  Two layouts:
//   'above'  : the pill sits `lift` px above its anchor (rooftop parts)
//   'column' : pills stack in a left-aligned column beside the object (exploded module), each at its anchor's height, never
//              overlapping. The column holds still: it is laid out from `project` (a steady view), re-laid only when the layout
//              has really changed, and then glides there; sizes are measured once, not every frame.
// items: [{ id, text, pos: () => THREE.Vector3 }]
import * as sc from './scene.js';

const SVG = 'http://www.w3.org/2000/svg';
const GREY = 'rgb(140,140,140)', CYAN = 'rgb(0,255,255)';

export class Labels {
  constructor(box, items, { onClick = null, layout = 'above', lift = 54, colX = null, keepOut = null, project = null } = {}) {
    this.box = box; this.layout = layout; this.lift = lift; this.colX = colX; this.keepOut = keepOut; this.project = project || sc.project; this.dirty = true;
    this.svg = document.createElementNS(SVG, 'svg'); this.svg.id = 'leaders'; this.svg.setAttribute('aria-hidden', 'true');
    const defs = document.createElementNS(SVG, 'defs'); this.svg.appendChild(defs); box.prepend(this.svg);
    this.items = items.map(cfg => {
      const el = document.createElement('button'); el.type = 'button'; el.className = 'plant-label' + (onClick ? '' : ' static'); el.dataset.id = cfg.id;
      const span = document.createElement('span'); span.textContent = cfg.text; el.appendChild(span);
      el.addEventListener('pointerdown', e => e.stopPropagation());
      if (onClick) el.addEventListener('click', e => { e.stopPropagation(); onClick(cfg.id); }); else el.tabIndex = -1;
      const knob = document.createElement('div'); knob.className = 'knob';
      const grad = document.createElementNS(SVG, 'linearGradient'); grad.id = 'grad-' + cfg.id; grad.setAttribute('gradientUnits', 'userSpaceOnUse');
      const s0 = document.createElementNS(SVG, 'stop'); s0.setAttribute('offset', '0'); const s1 = document.createElementNS(SVG, 'stop'); s1.setAttribute('offset', '1');
      grad.append(s0, s1); defs.appendChild(grad);
      const line = document.createElementNS(SVG, 'polygon'); line.setAttribute('fill', `url(#${grad.id})`); this.svg.appendChild(line);
      box.append(knob, el);
      const L = { cfg, el, knob, line, grad, stops: [s0, s1], cyan: false };
      this.setLineColor(L, false); return L;
    });
    this.k = 0;
  }
  get(id) { return this.items.find(l => l.cfg.id === id); }
  setText(id, txt) { const l = this.get(id); if (l) l.el.firstChild.textContent = txt; this.dirty = true; }
  setLineColor(l, cyan) {
    l.cyan = cyan; const c = cyan ? CYAN : GREY;
    l.stops[0].setAttribute('stop-color', c); l.stops[0].setAttribute('stop-opacity', '0.05');
    l.stops[1].setAttribute('stop-color', c); l.stops[1].setAttribute('stop-opacity', '1');
    l.knob.classList.toggle('active', cyan); sc.wake();
  }
  setActive(id, solo = false) {
    for (const o of this.items) { const on = o.cfg.id === id; o.el.classList.toggle('highlight', on); this.setLineColor(o, on); this.setFaded(o, solo && !on); }
  }
  setFaded(l, on) { l.faded = on; [l.el, l.line, l.knob].forEach(e => e.classList.toggle('faded', on)); sc.wake(); }
  resetAll() { for (const l of this.items) { l.el.classList.remove('highlight'); this.setLineColor(l, false); this.setFaded(l, false); } }
  setDone(id, on = true) { const l = this.get(id); if (l) l.el.classList.toggle('done', on); this.dirty = true; }
  measure() { for (const l of this.items) { l.bw = l.el.offsetWidth || 80; l.h = l.el.offsetHeight || 26; } this.dirty = false; this.mAt = performance.now(); }
  // width of the widest pill as it will be once ticked (tick 12k + gap 4k): the column never changes width as parts get explored
  maxWidth() { let w = 0; for (const l of this.items) w = Math.max(w, (l.bw || 0) + (l.el.classList.contains('done') ? 0 : 16 * (this.k || 1))); return w ? Math.ceil(w) : 216; }
  mark(id, kind) { const l = this.get(id); if (!l) return; l.el.classList.remove('wrong', 'right'); void l.el.offsetWidth; if (kind) l.el.classList.add(kind); }
  destroy() { this.svg.remove(); for (const l of this.items) { l.el.remove(); l.knob.remove(); } }

  update() {
    const H = innerHeight, W = innerWidth, k = Math.max(.75, Math.min(1.35, 1.15 * H / 900));
    if (k !== this.k) { this.k = k; this.box.style.setProperty('--label-k', k + 'px'); this.dirty = true; }
    if (this.layout === 'column') return this.updateColumn(H, W);
    const minX = this.keepOut ? this.keepOut() : 0, sd = document.getElementById('side'), sr = sd && !sd.hidden && W > 760 ? sd.getBoundingClientRect() : null, maxX = sr && sr.width ? sr.left - 4 : W, top = (W <= 820 ? 104 : 84);
    const rows = [];
    let mx = 0, mn = 0; if (this.items.length > 5) { for (const l of this.items) if (!l.faded) { mx += sc.project(l.cfg.pos()).x; mn++; } mx /= mn || 1; }   // many names close together: fan them out sideways
    for (const l of this.items) {
      const q = sc.project(l.cfg.pos()); if (l.cfg.pos.hidden && !l.cfg.always) q.vis = false;      // its part is behind the model: so is the label
      const bw = l.el.offsetWidth || 80, h = l.el.offsetHeight || 26;
      let x, y;
      if (this.layout === 'column') { x = (this.colX ? this.colX() : W * .72) + bw / 2; y = q.y; }
      else { x = q.x + (mn > 5 ? Math.max(-150, Math.min(150, (q.x - mx) * 1.1)) : 0); y = q.y - (l.cfg.lift || (l.cyan ? Math.max(90, this.lift) : this.lift)); }
      x = Math.min(Math.max(x, minX + bw / 2 + 8), maxX - bw / 2 - 8); y = Math.min(Math.max(y, top + h / 2), H - 90);
      if (q.x < minX - 4 || q.x > maxX + 4) q.vis = false;                 // its part is behind a card: no label squeezed to the edge
      if (q.vis && !l.faded) rows.push({ l, q, x, y, bw, h }); else [l.el, l.knob, l.line].forEach(e => { e.style.visibility = 'hidden'; });
    }
    if (this.layout === 'column') {                                  // de-overlap vertically, keeping the order of the anchors
      rows.sort((a, b) => a.q.y - b.q.y);
      for (let i = 1; i < rows.length; i++) { const p = rows[i - 1], r = rows[i], gap = (p.h + r.h) / 2 + 6; if (r.y - p.y < gap) r.y = p.y + gap; }
      const over = rows.length ? rows[rows.length - 1].y - (H - 100) : 0;
      if (over > 0) rows.forEach(r => { r.y -= over; });
    } else {                                                         // pills that would overlap: the higher one moves further up
      rows.sort((a, b) => b.y - a.y);
      const placed = [];
      for (const r of rows) {
        for (let guard = 0; guard < 30; guard++) {
          const dot = rows.find(p => p !== r && p.q.vis && Math.abs(p.q.x - r.x) < r.bw / 2 + 7 && Math.abs(p.q.y - r.y) < r.h / 2 + 7);      // never on top of another part's dot
          if (dot) { r.y = dot.q.y - r.h / 2 - 10; continue; }
          const hit = placed.find(p => Math.abs(p.x - r.x) < (p.bw + r.bw) / 2 + 6 && Math.abs(p.y - r.y) < (p.h + r.h) / 2 + 4);
          if (!hit) break; r.y = hit.y - (hit.h + r.h) / 2 - 6;
        }
        placed.push(r);
      }
    }
    for (const { l, q, x, y, bw, h } of rows) {
      const vis = q.vis;
      l.el.style.transform = `translate(${(x - bw / 2).toFixed(1)}px, ${(y - h / 2).toFixed(1)}px)`;
      l.el.style.visibility = vis ? '' : 'hidden';
      l.knob.style.transform = `translate(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px)`; l.knob.style.visibility = vis ? '' : 'hidden';
      const sx = this.layout === 'column' ? x - bw / 2 : x, sy = this.layout === 'column' ? y : y + h / 2, ex = q.x, ey = q.y;
      const w0 = 1, w1 = 3.2, dx = ex - sx, dy = ey - sy, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
      const pts = [[sx + nx * w0 / 2, sy + ny * w0 / 2], [ex + nx * w1 / 2, ey + ny * w1 / 2], [ex - nx * w1 / 2, ey - ny * w1 / 2], [sx - nx * w0 / 2, sy - ny * w0 / 2]];
      l.line.setAttribute('points', pts.map(v => v.map(n => n.toFixed(1)).join(',')).join(' '));
      l.line.style.visibility = vis ? '' : 'hidden';
      l.grad.setAttribute('x1', sx); l.grad.setAttribute('y1', sy); l.grad.setAttribute('x2', ex); l.grad.setAttribute('y2', ey);
    }
  }

  updateColumn(H, W) {
    const now = performance.now(), dt = Math.min(.05, this.last ? Math.max(0, now - this.last) / 1000 : 1 / 60); this.last = now;
    if (this.dirty || !this.mAt || now - this.mAt > 700) this.measure();                 // a late web font or a tick mark changes a width
    const top = (W <= 820 ? 104 : 84), bottom = H - 92, gap = 7, x0 = Math.round(this.colX ? this.colX() : W * .72);
    const rows = this.items.map((l, i) => { const p = l.cfg.pos(); return { l, i, q: sc.project(p), r: this.project(p) }; });
    // ideal height = the anchor's own height, in the anchors' order, never overlapping, inside the free band
    rows.sort((a, b) => a.r.y - b.r.y || a.i - b.i);
    let prev = null;
    for (const r of rows) { r.y = Math.max(top + r.l.h / 2, r.r.y); if (prev) r.y = Math.max(r.y, prev.y + (prev.l.h + r.l.h) / 2 + gap); prev = r; }
    let lim = bottom;
    for (let i = rows.length - 1; i >= 0; i--) { const r = rows[i]; r.y = Math.min(r.y, lim - r.l.h / 2); lim = r.y - r.l.h / 2 - gap; }
    // follow while the layout is really moving (a fly, a drag, the stack opening), freeze once it has come to rest
    let far = this.x0 == null || Math.abs(x0 - this.x0) > 6, drift = 0;
    for (const r of rows) { if (r.l.ty == null || Math.abs(r.y - r.l.ty) > 8) far = true; if (r.l.iy != null) drift = Math.max(drift, Math.abs(r.y - r.l.iy)); r.l.iy = r.y; }
    const snap = sc.S.snapLabels > 0; if (snap) far = true;
    if (far || (now < (this.follow || 0) && drift > .25)) this.follow = now + 300;
    if (now < (this.follow || 0)) { this.x0 = x0; for (const r of rows) { r.l.ty = r.y; if (r.l.y == null) r.l.y = r.y; } sc.wake(350); }
    const a = 1 - Math.exp(-dt / .1), still = now >= (this.follow || 0);
    for (const { l, q } of rows) {
      if (snap) l.y = l.ty;
      l.y += (l.ty - l.y) * a; if (Math.abs(l.ty - l.y) < .3) l.y = l.ty; else sc.wake(200);
      const x = Math.max(8, Math.min(this.x0, W - l.bw - 8)), y = still && l.y === l.ty ? Math.round(l.y) : l.y, vis = q.vis;
      l.el.style.transform = `translate(${x}px, ${(y - l.h / 2).toFixed(still ? 0 : 2)}px)`;
      l.el.style.visibility = vis ? '' : 'hidden';
      l.knob.style.transform = `translate(${q.x.toFixed(2)}px, ${q.y.toFixed(2)}px)`; l.knob.style.visibility = vis ? '' : 'hidden';
      const sx = x, sy = y, ex = q.x, ey = q.y, w0 = 1, w1 = 3.2, dx = ex - sx, dy = ey - sy, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
      const pts = [[sx + nx * w0 / 2, sy + ny * w0 / 2], [ex + nx * w1 / 2, ey + ny * w1 / 2], [ex - nx * w1 / 2, ey - ny * w1 / 2], [sx - nx * w0 / 2, sy - ny * w0 / 2]];
      l.line.setAttribute('points', pts.map(v => v.map(n => n.toFixed(2)).join(',')).join(' '));
      l.line.style.visibility = vis ? '' : 'hidden';
      l.grad.setAttribute('x1', sx); l.grad.setAttribute('y1', sy); l.grad.setAttribute('x2', ex); l.grad.setAttribute('y2', ey);
    }
  }
}
