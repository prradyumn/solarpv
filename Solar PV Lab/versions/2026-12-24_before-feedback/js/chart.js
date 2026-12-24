// Live I-V and P-V chart on a <canvas> (S4 shading lab). Current (cyan, left axis) and power (yellow, right axis) against voltage,
// a faint "no shade" reference, Isc / Voc / Pmax markers and the MPP dot.  Redraws in well under a millisecond.
export class IVChart {
  constructor(par, labels) {
    this.L = labels;                                               // { v, i, p, isc, voc, pmp }
    this.cv = document.createElement('canvas'); this.cv.className = 'iv-chart'; this.cv.setAttribute('role', 'img'); par.append(this.cv);
    this.ro = new ResizeObserver(() => this.draw()); this.ro.observe(this.cv);
  }
  destroy() { this.ro.disconnect(); this.cv.remove(); }
  set(curve, ref, opts = {}) { this.curve = curve; this.ref = ref; this.opts = opts; this.draw(); }
  draw() {
    const cv = this.cv, w = cv.clientWidth || 300, h = cv.clientHeight || 190, dpr = Math.min(2, devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
    const css = getComputedStyle(document.documentElement), txt = css.getPropertyValue('--muted').trim() || '#94a0b8', gridC = css.getPropertyValue('--border').trim() || 'rgba(118,148,230,.22)';
    const cI = css.getPropertyValue('--accent').trim() || '#0dd3ef', cP = '#ffb81c';
    const c = this.curve, r = this.ref; if (!c || !c.v || !c.v.length) return;
    const pad = { l: 34, r: 40, t: 12, b: 28 }, W = w - pad.l - pad.r, Hh = h - pad.t - pad.b;
    const vMax = niceMax(Math.max(c.voc, r ? r.voc : 0) * 1.04), iMax = niceMax(Math.max(c.isc, r ? r.isc : 0) * 1.12), pMax = niceMax(Math.max(c.pmp, r ? r.pmp : 0) * 1.15);
    const X = v => pad.l + v / vMax * W, YI = i => pad.t + Hh - i / iMax * Hh, YP = p => pad.t + Hh - p / pMax * Hh;
    x.font = '500 10px Poppins, GU, sans-serif'; x.lineWidth = 1;
    // grid + axes
    x.strokeStyle = gridC; x.fillStyle = txt;
    for (let k = 0; k <= 4; k++) { const yy = pad.t + Hh * k / 4; x.beginPath(); x.moveTo(pad.l, yy); x.lineTo(pad.l + W, yy); x.stroke(); }
    x.textAlign = 'right'; x.textBaseline = 'middle';
    for (let k = 0; k <= 4; k++) { x.fillStyle = cI; x.fillText(fmt(iMax * k / 4), pad.l - 5, YI(iMax * k / 4)); }
    x.textAlign = 'left';
    for (let k = 0; k <= 4; k++) { x.fillStyle = cP; x.fillText(fmt(pMax * k / 4), pad.l + W + 5, YP(pMax * k / 4)); }
    x.textAlign = 'center'; x.textBaseline = 'top'; x.fillStyle = txt;
    for (let k = 0; k <= 4; k++) x.fillText(fmt(vMax * k / 4), X(vMax * k / 4), pad.t + Hh + 4);
    x.fillText(this.L.v, pad.l + W / 2, pad.t + Hh + 15);
    x.save(); x.translate(9, pad.t + Hh / 2); x.rotate(-Math.PI / 2); x.textBaseline = 'middle'; x.fillStyle = cI; x.fillText(this.L.i, 0, 0); x.restore();
    x.save(); x.translate(w - 7, pad.t + Hh / 2); x.rotate(Math.PI / 2); x.textBaseline = 'middle'; x.fillStyle = cP; x.fillText(this.L.p, 0, 0); x.restore();
    const path = (cur, Y, key) => { x.beginPath(); for (let k = 0; k < cur.v.length; k++) { const yy = Y(key === 'p' ? cur.v[k] * cur.i[k] : cur.i[k]); k ? x.lineTo(X(cur.v[k]), yy) : x.moveTo(X(cur.v[k]), yy); } x.stroke(); };
    if (r && this.opts.showRef !== false) { x.setLineDash([4, 4]); x.lineWidth = 1.2; x.strokeStyle = 'rgba(160,175,200,.55)'; path(r, YI, 'i'); path(r, YP, 'p'); x.setLineDash([]); }
    x.lineWidth = 2.4; x.strokeStyle = cP; path(c, YP, 'p');
    x.lineWidth = 2.6; x.strokeStyle = cI; path(c, YI, 'i');
    // markers: Isc on the current axis, Voc on the voltage axis, MPP on both curves
    const dot = (px, py, col, rr = 4) => { x.fillStyle = col; x.beginPath(); x.arc(px, py, rr, 0, 7); x.fill(); };
    dot(X(0), YI(c.isc), cI); dot(X(c.voc), YI(0), cI);
    x.fillStyle = txt; x.textBaseline = 'bottom'; x.textAlign = 'left'; x.fillText(this.L.isc, X(0) + 6, YI(c.isc) - 2);
    x.textAlign = 'right'; x.fillText(this.L.voc, X(c.voc) - 4, YI(0) - 4);
    if (c.pmp > 0) {
      x.strokeStyle = 'rgba(255,255,255,.35)'; x.setLineDash([2, 3]); x.lineWidth = 1;
      x.beginPath(); x.moveTo(X(c.vmp), YP(c.pmp)); x.lineTo(X(c.vmp), pad.t + Hh); x.stroke(); x.setLineDash([]);
      dot(X(c.vmp), YP(c.pmp), cP, 5.5); dot(X(c.vmp), YI(c.imp), '#fff', 4);
      x.fillStyle = cP; x.textAlign = X(c.vmp) > pad.l + W * .7 ? 'right' : 'left'; x.textBaseline = 'bottom';
      x.fillText(this.L.pmp + ' ' + Math.round(c.pmp) + ' W', X(c.vmp) + (x.textAlign === 'left' ? 7 : -7), YP(c.pmp) - 3);
    }
    this.cv.setAttribute('aria-label', `${this.L.isc} ${c.isc.toFixed(1)} A, ${this.L.voc} ${c.voc.toFixed(1)} V, ${this.L.pmp} ${Math.round(c.pmp)} W`);
  }
}
function niceMax(v) { if (!(v > 0)) return 1; const e = Math.pow(10, Math.floor(Math.log10(v))), f = v / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e; }
const fmt = v => v >= 100 ? Math.round(v) + '' : v >= 10 ? v.toFixed(0) : v === 0 ? '0' : v.toFixed(1);
