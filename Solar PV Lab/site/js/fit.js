// No word is ever split over two lines, cut off or drawn outside its box, in any language and on any screen size.
// Text wraps only between words (css: overflow-wrap normal). When one word is still wider than its box (a long Tamil / Telugu / Odia
// word in a narrow sort bin, dropdown or chip), that box's font gets a little smaller until the word fits (never below MIN of its size).
// Runs again whenever the screen size, the language (new text) or a font changes.
const SEL = ['#banner', '#tip', '#rotate h2', '#panel h3', '#panel p', '#panel li', '#panel .opt', '#panel dt', '#panel dd', '.age-row',
  '.char-name', '.dd-val', '.dd-item', '.sort-chip', '.sort-bin-text b', '.sort-empty', '.btn', '.nav-btn', '#stepLabel',
  '.try-text', '.sf-opt', '.try-key', '.ss-title', '.ss-tag', '.ss-start', '.qs-card h3', '.qs-topic-summary', '.qs-recap b', '.qs-recap span',
  '.qs-btn', '.qs-btn-ghost', '.qs-ring small', '.qs-stats small', '.tour-tooltip-title', '.tour-tooltip-body', '.tour-skip-btn', '.tour-nav-btn',
  '.ctrl-row h4', '.ctrl-grid b', '.ctrl-grid i', '.lm-title', '.lm-sub', '.lm-val', '.lm-item', '.lm-btn'].join(',');
const MIN = .7;

// Too wide = the text runs past the content box. scrollWidth alone missed a word that ran into the right padding
// (it then touched the border of its chip / pill), so the text's own width is compared with the width inside the padding too.
const range = document.createRange();
function overflows(el) {
  if (el.scrollWidth > el.clientWidth + 1) return true;
  const cs = getComputedStyle(el), inner = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const scale = el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;   // a pop / rise animation scales the box
  range.selectNodeContents(el);
  return range.getBoundingClientRect().width / (scale || 1) > inner + 1;
}

// Items of one kind (all sorted chips, all type names, all recap names...) always share ONE font size, so one long word does not
// make its chip smaller than the others: the whole group takes the size of the item that had to shrink the most.
const GROUPS = ['.sort-chip.in', '.sortp .sort-tray > .sort-chip', '.sort-bin-text b', '.qs-recap b', '.qs-recap span', '.lm-item', '.lm-btn',
  '.qs-actions .qs-btn, .qs-actions .qs-btn-ghost', '.tour-nav-btn', '#panel > .opt', '.sf-opt', '.dd-item', '.ctrl-grid b', '.ctrl-grid i', '.try-text'];

const base = new WeakMap();   // element -> its designed font size (px)
function fitOne(el) {
  if (el.dataset.fit) { el.style.fontSize = ''; delete el.dataset.fit; }       // back to the designed size first (the box may have grown)
  base.delete(el);
  if (!el.getClientRects().length || getComputedStyle(el).display === 'inline') return;   // hidden, or inline (no box of its own)
  let size = parseFloat(getComputedStyle(el).fontSize); const min = size * MIN;
  base.set(el, size);
  while (overflows(el) && size > min) { size -= .5; el.style.fontSize = size + 'px'; el.dataset.fit = 1; }
}
function fitGroup(sel) {
  const els = [...document.querySelectorAll(sel)].filter(el => base.has(el));
  if (els.length < 2) return;
  const ratio = Math.min(...els.map(el => parseFloat(getComputedStyle(el).fontSize) / base.get(el)));
  if (ratio >= .999) return;
  els.forEach(el => { el.style.fontSize = (base.get(el) * ratio).toFixed(2) + 'px'; el.dataset.fit = 1; });
}
// Sort it: five bins in one row while every example name fits its bin on one line at the full size (English); when one does not
// (a long Tamil / Telugu word), the bins go 3 + 2 (.sort-grid.wide), so each chip is about twice as wide and no text has to shrink.
// Decided for ALL ten names (not only the sorted ones), so the layout never jumps while the student is sorting.
const ctx = document.createElement('canvas').getContext('2d');
function sortLayout() {
  const g = document.querySelector('.sort-grid[data-words]'), probe = g && g.querySelector('.sort-probe');
  if (!probe || !g.getClientRects().length) return;
  g.classList.remove('wide', 'tight');
  const zone = probe.parentElement, zs = getComputedStyle(zone), cs = getComputedStyle(probe);
  const room = zone.clientWidth - parseFloat(zs.paddingLeft) - parseFloat(zs.paddingRight)
    - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
  ctx.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
  let tooLong = Math.max(...JSON.parse(g.dataset.words).map(w => ctx.measureText(w).width)) > room;
  g.querySelectorAll('.sort-bin-text b').forEach(b => {       // the type names too, against the inside of their bin
    const bin = b.closest('.sort-bin'), ns = getComputedStyle(bin), bs = getComputedStyle(b);
    ctx.font = bs.fontWeight + ' ' + bs.fontSize + ' ' + bs.fontFamily;
    if (ctx.measureText(b.textContent).width > bin.clientWidth - parseFloat(ns.paddingLeft) - parseFloat(ns.paddingRight)) tooLong = true;
  });
  if (tooLong) {
    g.classList.add('wide');
    if (g.scrollWidth > g.clientWidth + 1) g.classList.add('tight');   // the 3 columns at their names' width do not fit the card either
  }
}
export const fitText = () => {
  document.querySelectorAll('[data-fit]').forEach(el => { el.style.fontSize = ''; delete el.dataset.fit; });
  sortLayout();
  document.querySelectorAll(SEL).forEach(fitOne); GROUPS.forEach(fitGroup);
};

let raf = 0, tm = 0;
// once on the next frame, and once more a moment later (a box whose size is still transitioning, e.g. with reduced motion, is measured again)
const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; fitText(); }); clearTimeout(tm); tm = setTimeout(fitText, 150); };
new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true });
addEventListener('resize', schedule);
if (document.fonts) { document.fonts.addEventListener('loadingdone', schedule); document.fonts.ready.then(schedule); }
