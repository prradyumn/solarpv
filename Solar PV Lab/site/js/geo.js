// Small geometry + texture helpers. The vendored three.js is trimmed (no Plane / Cylinder / Sphere geometry, no DataTexture,
// no Raycaster), so the few shapes the stub scene and the props need are built here.
import * as THREE from 'three';

const geo = (pos, uv, idx, nrm) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  if (nrm) g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); else g.computeVertexNormals();
  return g;
};
// plane in XZ, facing +Y, centred; u along +X, v along -Z (so v=1 is the far / "top" edge, as the cell UV contract wants)
export function planeXZ(w, d, sx = 1, sz = 1) {
  const pos = [], uv = [], idx = [], n = [];
  for (let j = 0; j <= sz; j++) for (let i = 0; i <= sx; i++) {
    const u = i / sx, v = j / sz; pos.push((u - .5) * w, 0, (.5 - v) * d); uv.push(u, v); n.push(0, 1, 0);
  }
  for (let j = 0; j < sz; j++) for (let i = 0; i < sx; i++) { const a = j * (sx + 1) + i, b = a + sx + 1; idx.push(a, a + 1, b + 1, a, b + 1, b); }
  return geo(pos, uv, idx, n);
}
// plane in XY facing +Z (screens, signs)
export function planeXY(w, h) {
  return geo([-w / 2, -h / 2, 0, w / 2, -h / 2, 0, w / 2, h / 2, 0, -w / 2, h / 2, 0], [0, 0, 1, 0, 1, 1, 0, 1], [0, 1, 2, 0, 2, 3], [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
}
// cylinder along Y, base at y=0
export function cylinder(rTop, rBot, h, seg = 24, caps = true) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= 1; j++) for (let i = 0; i <= seg; i++) {
    const a = i / seg * Math.PI * 2, r = j ? rTop : rBot; pos.push(Math.sin(a) * r, j * h, Math.cos(a) * r); uv.push(i / seg, j);
  }
  for (let i = 0; i < seg; i++) { const a = i, b = i + seg + 1; idx.push(a, a + 1, b + 1, a, b + 1, b); }
  if (caps) for (const [y, r, up] of [[h, rTop, 1], [0, rBot, 0]]) {
    const c = pos.length / 3; pos.push(0, y, 0); uv.push(.5, .5);
    for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; pos.push(Math.sin(a) * r, y, Math.cos(a) * r); uv.push(.5 + Math.sin(a) * .5, .5 + Math.cos(a) * .5); }
    for (let i = 0; i < seg; i++) up ? idx.push(c, c + 1 + i, c + 2 + i) : idx.push(c, c + 2 + i, c + 1 + i);
  }
  const g = geo(pos, uv, idx); return g.toNonIndexed ? flat(g) : g;
}
function flat(g) { const n = g.toNonIndexed(); n.computeVertexNormals(); return n; }
// smooth cylinder (side normals radial) - used for tanks / cables
export function tubeY(r, h, seg = 32) {
  const pos = [], uv = [], idx = [], n = [];
  for (let j = 0; j <= 1; j++) for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; pos.push(Math.sin(a) * r, j * h, Math.cos(a) * r); uv.push(i / seg, j); n.push(Math.sin(a), 0, Math.cos(a)); }
  for (let i = 0; i < seg; i++) { const a = i, b = i + seg + 1; idx.push(a, a + 1, b + 1, a, b + 1, b); }
  return geo(pos, uv, idx, n);
}
export function disc(r, seg = 32) {
  const pos = [0, 0, 0], uv = [.5, .5], idx = [], n = [0, 1, 0];
  for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; pos.push(Math.sin(a) * r, 0, Math.cos(a) * r); uv.push(.5 + Math.sin(a) * .5, .5 + Math.cos(a) * .5); n.push(0, 1, 0); }
  for (let i = 0; i < seg; i++) idx.push(0, i + 1, i + 2);
  return geo(pos, uv, idx, n);
}
export function sphere(r, ws = 24, hs = 16) {
  const pos = [], uv = [], idx = [], n = [];
  for (let j = 0; j <= hs; j++) for (let i = 0; i <= ws; i++) {
    const th = j / hs * Math.PI, ph = i / ws * Math.PI * 2, x = Math.sin(th) * Math.sin(ph), y = Math.cos(th), z = Math.sin(th) * Math.cos(ph);
    pos.push(x * r, y * r, z * r); n.push(x, y, z); uv.push(i / ws, 1 - j / hs);
  }
  for (let j = 0; j < hs; j++) for (let i = 0; i < ws; i++) { const a = j * (ws + 1) + i, b = a + ws + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  return geo(pos, uv, idx, n);
}
// a tube along a list of points (cables)
export function tube(points, r = .006, seg = 8) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), false, 'catmullrom', .2);
  return new THREE.TubeGeometry(curve, Math.max(8, points.length * 10), r, seg, false);
}
export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

// --- data texture without the DataTexture class (trimmed build): a Texture flagged isDataTexture uploads image.data directly ---
export function dataTexture(w, h, data = new Uint8Array(w * h * 4)) {
  const t = new THREE.Texture();
  t.isDataTexture = true; t.image = { data, width: w, height: h };
  t.format = 1023; t.type = 1009;                                 // RGBAFormat, UnsignedByteType
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.flipY = false; t.unpackAlignment = 1;
  t.colorSpace = ''; t.needsUpdate = true;
  return t;
}

// --- procedural textures ----------------------------------------------------------------------------------------------------------
// mono PERC half-cut cells, 6 x 24, as seen from the front: dark blue-black cells with chamfered corners, thin fingers,
// multi-busbar lines, white backsheet gaps, a mid split line. One canvas, shared by every module.
export function cellTexture(aniso = 8) {
  const W = 1024, H = 2048, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  x.fillStyle = '#e9ecef'; x.fillRect(0, 0, W, H);                                   // backsheet (white) between cells
  const cw = W / 6, ch = H / 24, g = 5, mid = 9;                                     // gap px, extra gap at the middle split
  const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(11);
  for (let r = 0; r < 24; r++) for (let col = 0; col < 6; col++) {
    const top = r * ch + (r === 12 ? mid / 2 : 0), bot = (r + 1) * ch - (r === 11 ? mid / 2 : 0);
    const x0 = col * cw + g, y0 = top + g, x1 = (col + 1) * cw - g, y1 = bot - g, w = x1 - x0, h = y1 - y0;
    const ch2 = 10;                                                                  // chamfer (only on the outer corners of a half cell)
    const tone = 18 + rnd() * 6, gr = x.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, `rgb(${tone - 4},${tone + 2},${tone + 22})`); gr.addColorStop(1, `rgb(${tone - 6},${tone - 1},${tone + 16})`);
    x.fillStyle = gr; x.beginPath();
    const cTop = r % 2 === 1, cBot = r % 2 === 0;                                    // half cells: chamfer on the side away from the cut
    x.moveTo(x0 + (cTop ? ch2 : 0), y0); x.lineTo(x1 - (cTop ? ch2 : 0), y0); x.lineTo(x1, y0 + (cTop ? ch2 : 0));
    x.lineTo(x1, y1 - (cBot ? ch2 : 0)); x.lineTo(x1 - (cBot ? ch2 : 0), y1); x.lineTo(x0 + (cBot ? ch2 : 0), y1); x.lineTo(x0, y1 - (cBot ? ch2 : 0)); x.lineTo(x0, y0 + (cTop ? ch2 : 0));
    x.closePath(); x.fill();
    // fingers (horizontal, very fine) and busbars (vertical, 9 thin wires)
    x.strokeStyle = 'rgba(120,130,150,.20)'; x.lineWidth = 1;
    for (let k = 1; k < 18; k++) { const yy = y0 + h * k / 18; x.beginPath(); x.moveTo(x0 + 2, yy); x.lineTo(x1 - 2, yy); x.stroke(); }
    x.strokeStyle = 'rgba(205,210,220,.55)'; x.lineWidth = 1.6;
    for (let k = 1; k <= 9; k++) { const xx = x0 + w * k / 10; x.beginPath(); x.moveTo(xx, y0); x.lineTo(xx, y1); x.stroke(); }
  }
  // ribbons across the mid split
  x.fillStyle = '#c9ced6'; x.fillRect(0, H / 2 - mid / 2 - 1, W, 2); x.fillRect(0, H / 2 + mid / 2 - 1, W, 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; t.needsUpdate = true; return t;
}
// soft noise texture (concrete, dust) - grey
export function noiseTexture(size = 256, base = 128, amp = 40, seed = 3, blobs = 900) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
  x.fillStyle = `rgb(${base},${base},${base})`; x.fillRect(0, 0, size, size);
  const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(seed);
  for (let i = 0; i < blobs; i++) {
    const r = 1 + rnd() * size * .04, v = base + (rnd() - .5) * amp * 2, a = .08 + rnd() * .18;
    x.fillStyle = `rgba(${v | 0},${v | 0},${v | 0},${a})`; x.beginPath(); x.arc(rnd() * size, rnd() * size, r, 0, 7); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}
// equirect sky for the environment map (reflections in glass + frames): clear Gujarat sky, bright horizon haze, warm ground
export function skyTexture(sunAz = 180, sunEl = 45) {
  const W = 512, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2f6fb8'); g.addColorStop(.32, '#6aa3d8'); g.addColorStop(.48, '#c9dceb'); g.addColorStop(.5, '#d8d6cf');
  g.addColorStop(.53, '#8d8577'); g.addColorStop(1, '#4b463f');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // a few soft clouds
  const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(5);
  for (let i = 0; i < 40; i++) { const cx = rnd() * W, cy = H * (.28 + rnd() * .16), r = 8 + rnd() * 26; const rg = x.createRadialGradient(cx, cy, 0, cx, cy, r); rg.addColorStop(0, 'rgba(255,255,255,.35)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = rg; x.fillRect(cx - r, cy - r, 2 * r, 2 * r); }
  // sun glow (equirect: u = azimuth, v = elevation)
  if (sunEl > -2) {
    const u = ((270 - sunAz) / 360 % 1 + 1) % 1 * W, v = (.5 - sunEl / 180) * H;
    const rg = x.createRadialGradient(u, v, 0, u, v, 60); rg.addColorStop(0, 'rgba(255,250,235,1)'); rg.addColorStop(.12, 'rgba(255,244,214,.8)'); rg.addColorStop(1, 'rgba(255,240,210,0)');
    x.fillStyle = rg; x.fillRect(u - 60, v - 60, 120, 120);
  }
  const t = new THREE.CanvasTexture(c); t.mapping = 303; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;   // EquirectangularReflectionMapping
  return t;
}
// leaf / dropping / paper props (alpha textures)
export function propTexture(kind) {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  if (kind === 'leaf') {
    x.translate(S / 2, S / 2); x.rotate(-.5);
    const g = x.createLinearGradient(-110, 0, 110, 0); g.addColorStop(0, '#6f8a2c'); g.addColorStop(.5, '#4d7a22'); g.addColorStop(1, '#8b8a2a');
    x.fillStyle = g; x.beginPath(); x.moveTo(-118, 0); x.bezierCurveTo(-60, -66, 60, -64, 118, 0); x.bezierCurveTo(60, 60, -60, 66, -118, 0); x.fill();
    x.strokeStyle = 'rgba(210,220,150,.75)'; x.lineWidth = 3; x.beginPath(); x.moveTo(-118, 0); x.lineTo(112, 0); x.stroke();
    x.lineWidth = 1.4; for (let i = -3; i <= 3; i++) { const p = i * 28; x.beginPath(); x.moveTo(p, 0); x.quadraticCurveTo(p + 14, -24, p + 30, -44 + Math.abs(i) * 6); x.moveTo(p, 0); x.quadraticCurveTo(p + 14, 24, p + 30, 44 - Math.abs(i) * 6); x.stroke(); }
    x.fillStyle = 'rgba(140,110,40,.35)'; x.beginPath(); x.arc(70, 14, 14, 0, 7); x.fill();
  } else if (kind === 'dropping') {
    const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(9);
    x.fillStyle = 'rgba(236,234,224,.97)'; x.beginPath(); x.arc(S / 2, S / 2, 70, 0, 7); x.fill();
    for (let i = 0; i < 14; i++) { const a = rnd() * 7, d = 50 + rnd() * 60, r = 8 + rnd() * 22; x.beginPath(); x.arc(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, r, 0, 7); x.fill(); }
    x.fillStyle = 'rgba(70,64,52,.85)'; for (let i = 0; i < 7; i++) { x.beginPath(); x.arc(S / 2 + (rnd() - .5) * 60, S / 2 + (rnd() - .5) * 60, 6 + rnd() * 12, 0, 7); x.fill(); }
  } else {                                                            // paper sheet (old newspaper)
    x.fillStyle = '#e8e2d2'; x.fillRect(6, 6, S - 12, S - 12);
    x.fillStyle = 'rgba(60,60,60,.45)'; for (let r = 0; r < 26; r++) for (let k = 0; k < 2; k++) x.fillRect(20 + k * 116, 22 + r * 8.6, 96 - (r * 13 % 30), 3);
    x.fillStyle = 'rgba(40,40,40,.55)'; x.fillRect(20, 14, 210, 6);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t;
}
