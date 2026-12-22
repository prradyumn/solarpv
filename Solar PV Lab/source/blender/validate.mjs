// Validate assets/models/*.glb against contracts/scene-manifest.md
// Usage: node blender/validate.mjs   (needs @gltf-transform/core + extensions + draco3dgltf; set GLTF_TOOLS to a dir
//        whose node_modules has them — default /home/claude/gltftools)
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const tools = process.env.GLTF_TOOLS || '/home/claude/gltftools';
const require = createRequire(path.join(tools, 'package.json'));
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const draco3d = require('draco3dgltf');

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
});

let fail = 0;
const ok = (c, msg) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${msg}`); if (!c) fail++; };
const near = (a, b, e = 0.003) => Math.abs(a - b) <= e;

function triCount(mesh) {
  let t = 0;
  for (const p of mesh.listPrimitives()) {
    const idx = p.getIndices();
    const n = idx ? idx.getCount() : p.getAttribute('POSITION').getCount();
    if (p.getMode() === 4) t += n / 3;
  }
  return t;
}
function bbox(mesh) {
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (const p of mesh.listPrimitives()) {
    const a = p.getAttribute('POSITION'); const v = [0, 0, 0];
    for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[k]); mx[k] = Math.max(mx[k], v[k]); } }
  }
  return { mn, mx, size: mx.map((x, k) => x - mn[k]) };
}
function checkCellUV(node, label) {
  const mesh = node.getMesh();
  if (!mesh) return ok(false, `${label}: no mesh`);
  // the cells primitive = the one whose material has a baseColorTexture
  const prim = mesh.listPrimitives().find(p => p.getMaterial()?.getBaseColorTexture());
  if (!prim) return ok(false, `${label}: no textured cell primitive`);
  const pos = prim.getAttribute('POSITION'), uv = prim.getAttribute('TEXCOORD_0');
  let umin = 1e9, umax = -1e9, vmin = 1e9, vmax = -1e9, xmin = 1e9, xmax = -1e9, zmin = 1e9, zmax = -1e9;
  const P = [0, 0, 0], U = [0, 0];
  const pts = [];
  for (let i = 0; i < pos.getCount(); i++) {
    pos.getElement(i, P); uv.getElement(i, U);
    pts.push([P[0], P[2], U[0], U[1]]);
    umin = Math.min(umin, U[0]); umax = Math.max(umax, U[0]); vmin = Math.min(vmin, U[1]); vmax = Math.max(vmax, U[1]);
    xmin = Math.min(xmin, P[0]); xmax = Math.max(xmax, P[0]); zmin = Math.min(zmin, P[2]); zmax = Math.max(zmax, P[2]);
  }
  const e = 0.002;
  let mapOK = true;
  for (const [x, z, u, v] of pts) {
    const ue = (x - xmin) / (xmax - xmin);          // left (-X, west) -> u=0
    const ve = (zmax - z) / (zmax - zmin);          // bottom/front edge = +Z (south) -> v=0
    if (Math.abs(u - ue) > e || Math.abs(v - ve) > e) mapOK = false;
  }
  ok(near(umin, 0, e) && near(umax, 1, e) && near(vmin, 0, e) && near(vmax, 1, e), `${label}: UV0 spans 0..1 (u ${umin.toFixed(3)}..${umax.toFixed(3)}, v ${vmin.toFixed(3)}..${vmax.toFixed(3)})`);
  ok(mapOK, `${label}: u left->right (-X->+X), v=0 at bottom/front edge (+Z) -> v=1 at top edge (-Z)`);
  ok(near(xmax - xmin, 1.092) && near(zmax - zmin, 2.196), `${label}: cell matrix ${((xmax - xmin) * 1000).toFixed(0)} x ${((zmax - zmin) * 1000).toFixed(0)} mm`);
}

async function inspect(file, required) {
  const p = path.join(root, 'assets/models', file);
  const size = fs.statSync(p).size;
  const doc = await io.read(p);
  const r = doc.getRoot();
  const nodes = new Map(r.listNodes().map(n => [n.getName(), n]));
  console.log(`\n=== ${file}  ${(size / 1e6).toFixed(2)} MB, ${nodes.size} nodes, ${r.listMeshes().length} meshes, ${r.listTextures().length} textures`);
  for (const n of required) ok(nodes.has(n), `node ${n}`);
  // triangles (instances counted per node)
  let total = 0; const per = [];
  for (const n of r.listNodes()) { const m = n.getMesh(); if (m) { const t = triCount(m); total += t; per.push([n.getName(), t]); } }
  per.sort((a, b) => b[1] - a[1]);
  console.log('  top triangle users:', per.slice(0, 8).map(([n, t]) => `${n}=${t}`).join(', '));
  console.log(`  TRIANGLES total: ${total}`);
  for (const t of r.listTextures()) {
    const s = t.getSize();
    ok(s && Math.max(...s) <= 2048, `texture ${t.getName() || t.getURI()} ${s?.join('x')} ${t.getMimeType()}`);
  }
  for (const m of r.listMaterials()) {
    if (/pv_glass|pv_eva|smoked/.test(m.getName())) ok(m.getAlphaMode() === 'BLEND', `material ${m.getName()} alphaMode=${m.getAlphaMode()} alpha=${m.getAlpha().toFixed(2)}`);
  }
  return { doc, nodes, size, total };
}

const MODS = Array.from({ length: 8 }, (_, i) => `M0${i + 1}`);
const siteReq = ['site.roof', 'site.tank', 'site.stair', 'site.surround', 'array.base', 'array.table', 'array.legs',
  ...MODS.map(m => `array.${m}`), ...MODS.map(m => `array.${m}.cells`), ...MODS.map(m => `array.${m}.glass`),
  ...MODS.map(m => `bos.jbox.${m}`), 'bos.cable.S1', 'bos.cable.S2', 'bos.mc4.S1.pos', 'bos.mc4.S1.neg', 'bos.mc4.S2.pos',
  'bos.mc4.S2.neg', 'bos.tray', 'bos.dcdb', 'bos.inverter', 'bos.inverter.display', 'bos.acdb', 'bos.meter', 'bos.earth',
  'anchor.array', 'anchor.inverter', 'anchor.dcdb', 'anchor.mc4', 'anchor.tank', 'anchor.overview'];
const heroReq = ['hero.glass', 'hero.eva_front', 'hero.cells', 'hero.eva_back', 'hero.backsheet', 'hero.frame', 'hero.jbox',
  'hero.jbox.lid', 'hero.diode.1', 'hero.diode.2', 'hero.diode.3', 'hero.cable.pos', 'hero.cable.neg', 'hero.mc4.pos', 'hero.mc4.neg'];

const S = await inspect('site.glb', siteReq);
const H = await inspect('module_hero.glb', heroReq);

// pivots & hierarchy
const N = S.nodes;
const base = N.get('array.base'), table = N.get('array.table');
const bt = base.getTranslation();
ok(near(bt[0], 0) && near(bt[1], 0.45) && near(bt[2], 0), `array.base origin (${bt.map(v => v.toFixed(3))}) == (0, 0.45, 0)`);
ok(table.getParentNode() === base, 'array.table is a child of array.base');
const tt = table.getTranslation();
ok(near(tt[0], 0) && near(tt[1], 0) && near(tt[2], 1.139), `array.table at base-local (${tt.map(v => v.toFixed(3))}) = front-bottom edge (z=+L/2), tilt 0`);
ok(N.get('array.legs').getParentNode() === base, 'array.legs is a child of array.base');
// V2 cable split
for (const sx of ['S1', 'S2']) {
  ok(N.get(`bos.cable.${sx}.array`)?.getParentNode() === table, `bos.cable.${sx}.array follows tilt (child of array.table)`);
  ok(N.get(`bos.cable.${sx}.drop`)?.getParentNode() === base, `bos.cable.${sx}.drop follows azimuth (child of array.base)`);
  ok(N.get(`bos.cable.${sx}.wall`)?.getParentNode() === N.get(`bos.cable.${sx}`), `bos.cable.${sx}.wall static under bos.cable.${sx}`);
  for (const p of ['pos', 'neg']) ok(N.get(`bos.mc4.${sx}.${p}`)?.getParentNode() === table, `bos.mc4.${sx}.${p} child of array.table`);
}
ok(N.has('bos.junction') && N.has('site.clutter') && N.has('site.roof.decals'), 'V2 nodes: bos.junction, site.clutter, site.roof.decals');
ok(N.get('site.roof').getMesh().listPrimitives().some(p => p.getAttribute('COLOR_0')), 'site.roof floor carries COLOR_0 staining');
let xs = [];
for (const m of MODS) {
  const n = N.get(`array.${m}`);
  ok(n.getParentNode() === table, `array.${m} child of table`);
  const t = n.getTranslation(); xs.push(t[0]);
  ok(near(t[1], 0) && near(t[2], -1.139), `array.${m} sits on the table, extends north (-Z) from the axis (z=${t[2].toFixed(3)})`);
  checkCellUV(N.get(`array.${m}.cells`), `array.${m}.cells`);
}
ok(xs.every((x, i) => i === 0 || x > xs[i - 1]) && near(xs[1] - xs[0], 1.154), `modules ordered west->east, pitch ${(xs[1] - xs[0]).toFixed(3)} m (1134 + 20 gap)`);
const fb = bbox(N.get('array.M01.frame').getMesh());
ok(near(fb.size[0], 1.134) && near(fb.size[1], 0.035) && near(fb.size[2], 2.278), `module frame ${fb.size.map(v => (v * 1000).toFixed(1)).join(' x ')} mm (W x T x L)`);
ok(near(fb.mn[1], 0), 'module bottom at table y=0 (front-bottom edge on the tilt axis)');
// display
const disp = N.get('bos.inverter.display').getMesh().listPrimitives()[0];
{ const uv = disp.getAttribute('TEXCOORD_0'); const U = [0, 0]; let a = [], b = [];
  for (let i = 0; i < uv.getCount(); i++) { uv.getElement(i, U); a.push(U[0]); b.push(U[1]); }
  const db = bbox(N.get('bos.inverter.display').getMesh());
  const dims = db.size.filter(v => v > 1e-4).sort((x, y) => y - x);
  ok(Math.min(...a) === 0 && Math.max(...a) === 1 && Math.min(...b) === 0 && Math.max(...b) === 1, 'inverter display UV0 0..1');
  ok(near(dims[0] / dims[1], 16 / 9, 0.02), `inverter display aspect ${(dims[0] / dims[1]).toFixed(3)} (16:9)`);
}
checkCellUV(H.nodes.get('hero.cells'), 'hero.cells');
const hb = bbox(H.nodes.get('hero.frame').getMesh());
ok(near(hb.size[0], 1.134) && near(hb.size[1], 0.035) && near(hb.size[2], 2.278), `hero frame ${hb.size.map(v => (v * 1000).toFixed(1)).join(' x ')} mm`);

ok(S.size <= 12e6, `site.glb ${(S.size / 1e6).toFixed(2)} MB <= 12 MB`);
ok(H.size <= 4e6, `module_hero.glb ${(H.size / 1e6).toFixed(2)} MB <= 4 MB`);
ok(S.total <= 350000, `site triangles ${S.total} <= 350k`);
console.log(`\n${fail ? 'VALIDATION FAILED: ' + fail + ' issue(s)' : 'VALIDATION OK'}`);
process.exit(fail ? 1 : 0);
