// Packs models-src/*.glb into public/models/<name>.glb.js — classic scripts that register the GLB
// bytes as base64 on window.__SWIFTEE_GLB. Classic <script> tags load from file:// (double-clicked
// dist/index.html on a stall laptop), where fetch()/XHR of a .glb is blocked by the browser.
// To swap a model: replace the .glb in models-src/ and run `npm run models` (also runs before dev/build).
//
// While packing, embedded PNG/JPEG textures are re-encoded to WebP (cwebp, quality 82; 85 for normal maps) and
// marked with the glTF extension EXT_texture_webp, which three.js's GLTFLoader reads. A texture keeps its original
// format if WebP is not smaller. The sources in models-src/ are never modified. Without cwebp, models are packed as-is.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'models-src');
const out = path.join(root, 'public', 'models');
const QUALITY = 82, NORMAL_QUALITY = 85;

let hasCwebp = true;
try { execFileSync('cwebp', ['-version'], { stdio: 'ignore' }); } catch (e) { hasCwebp = false; console.warn('[models] cwebp not found: textures packed unconverted'); }

const pad4 = (n) => (n + 3) & ~3;

/** Rewrites one GLB with WebP textures. Returns { glb, report }. */
function webpTextures(buf, name) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${name}: not a GLB`);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen;
  const bin = binStart < buf.length ? buf.subarray(binStart + 8, binStart + 8 + buf.readUInt32LE(binStart)) : Buffer.alloc(0);
  const images = json.images || [];
  if (!images.length || !hasCwebp || (json.buffers || []).length !== 1) return { glb: buf, report: [] };

  // images used as normal maps get a slightly higher quality (lossy artefacts show as bumps)
  const normalImgs = new Set();
  for (const m of json.materials || []) {
    const ti = m.normalTexture?.index;
    if (ti != null && json.textures[ti]?.source != null) normalImgs.add(json.textures[ti].source);
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'glbwebp-'));
  const replace = new Map(); // bufferView index → new bytes
  const converted = new Set();
  const report = [];
  images.forEach((img, i) => {
    if (img.bufferView == null || !/image\/(png|jpeg)/.test(img.mimeType || '')) return;
    const bv = json.bufferViews[img.bufferView];
    const bytes = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    const inF = path.join(tmp, `${i}.${img.mimeType.endsWith('png') ? 'png' : 'jpg'}`);
    const outF = path.join(tmp, `${i}.webp`);
    fs.writeFileSync(inF, bytes);
    const q = normalImgs.has(i) ? NORMAL_QUALITY : QUALITY;
    execFileSync('cwebp', ['-quiet', '-q', String(q), '-m', '6', '-metadata', 'none', inF, '-o', outF]);
    const webp = fs.readFileSync(outF);
    const ok = webp.length < bytes.length;
    report.push({ image: img.name || i, from: img.mimeType, before: bytes.length, after: ok ? webp.length : bytes.length, kept: !ok });
    if (!ok) return;
    replace.set(img.bufferView, webp);
    img.mimeType = 'image/webp';
    converted.add(i);
  });
  fs.rmSync(tmp, { recursive: true, force: true });
  if (!converted.size) return { glb: buf, report };

  for (const tex of json.textures || []) {
    if (!converted.has(tex.source)) continue;
    tex.extensions = { ...tex.extensions, EXT_texture_webp: { source: tex.source } };
    delete tex.source;
  }
  for (const k of ['extensionsUsed', 'extensionsRequired']) json[k] = [...new Set([...(json[k] || []), 'EXT_texture_webp'])];

  // rebuild the binary chunk: every bufferView in order, 4-byte aligned, new bytes for the converted images
  const parts = [];
  let off = 0;
  json.bufferViews.forEach((bv, i) => {
    const data = replace.get(i) || bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    bv.byteOffset = off;
    bv.byteLength = data.length;
    parts.push(data);
    const p = pad4(data.length) - data.length;
    if (p) parts.push(Buffer.alloc(p));
    off += pad4(data.length);
  });
  json.buffers[0].byteLength = off;
  const newBin = Buffer.concat(parts);
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  js = Buffer.concat([js, Buffer.alloc(pad4(js.length) - js.length, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + js.length + 8 + newBin.length, 8);
  const chunk = (len, type) => { const c = Buffer.alloc(8); c.writeUInt32LE(len, 0); c.writeUInt32LE(type, 4); return c; };
  return { glb: Buffer.concat([header, chunk(js.length, 0x4e4f534a), js, chunk(newBin.length, 0x004e4942), newBin]), report };
}

fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) if (f.endsWith('.glb.js')) fs.rmSync(path.join(out, f));
const names = [];
let texBefore = 0, texAfter = 0, glbBefore = 0, glbAfter = 0;
const verbose = process.argv.includes('--report');
for (const f of fs.readdirSync(src).filter((x) => x.endsWith('.glb')).sort()) {
  const name = f.replace(/\.glb$/, '');
  const raw = fs.readFileSync(path.join(src, f));
  const { glb, report } = webpTextures(raw, name);
  if (glb.length > raw.length) throw new Error(`${name}: packed GLB larger than its source`);
  for (const r of report) {
    texBefore += r.before; texAfter += r.after;
    if (verbose) console.log(`  ${name} · ${r.image} ${r.from} ${r.before} → ${r.after}${r.kept ? ' (kept original)' : ''}`);
  }
  glbBefore += raw.length; glbAfter += glb.length;
  fs.writeFileSync(path.join(out, `${name}.glb.js`),
    `(window.__SWIFTEE_GLB=window.__SWIFTEE_GLB||{})[${JSON.stringify(name)}]="${glb.toString('base64')}";\n`);
  names.push(name);
}
const kb = (n) => `${(n / 1024).toFixed(0)} KiB`;
console.log(`[models] packed ${names.length}; textures ${kb(texBefore)} → ${kb(texAfter)} (WebP); models ${kb(glbBefore)} → ${kb(glbAfter)}`);
