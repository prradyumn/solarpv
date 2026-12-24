// Three.js scene for the Solar PV Lab: the rooftop (assets/models/site.glb, or the stub built in js/stub.js with the same node names),
// the hero module for "Inside a module" (module_hero.glb / stub), a real sun placed from solarPosition(), soft shadows, a sky environment
// for reflections, per-module overlay textures (soiling, crack, highlight, thermal), the inverter screen texture, props on the glass.
// Camera logic (render on demand, keep the subject in the space the card leaves free) is the template's (Types of Plants / Joints).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { asset } from './preload.js';
import { cellTexture, dataTexture, sphere, planeXZ, propTexture } from './geo.js';
import { buildSite, buildHero, standardMats, MOD } from './stub.js';
import { buildBVH, uvFrame } from './shading.js';
import { initPost, renderPost, resizePost, postThermal, postProfile, setDof, POST } from './post.js';
import { initEnv, updateEnv, applyLightmaps, showSurround, setLightmapSun, ENV } from './env.js';

const $ = s => document.querySelector(s);
const D2R = Math.PI / 180;
export const norm = s => String(s || '').replace(/\s/g, '_').replace(/[\[\]\.:\/]/g, '');   // GLTFLoader strips dots from node names
export const S = { tRange: [15, 95], tween: null, locked: false, dark: true, lim: { min: 1, max: 60 }, mode: 'site', thermal: false, explode: 0, explodeTo: 0, pulse: false };
export let renderer, scene, camera, controls;
let grid, sunLight, hemi, siteRoot, heroRoot, sunBall, sunPath, compass, clock = new THREE.Clock();
export const NODES = {};                 // normalised name -> object (site + hero)
export const MODS = [];                  // per module: { id, group, cells, frame, tex, data, mat }
export const HERO = { parts: {}, base: {}, box: {}, yc: {}, mats: {}, k: {}, dim: {}, dimTo: {}, sel: {}, selTo: {}, lift: {}, liftTo: {}, end: {}, p: 0, pTo: 0, wait: 0, focus: null, onOpen: [] };
export let BVH = null;
const HOME = { tgt: new THREE.Vector3(0, .6, -.6), d: 27, az: 28, el: 22 };
const DPR = { max: 2, cur: 2, n: 0, sum: 0, last: 0, pending: 0 };
let awakeUntil = 0;
export const wake = (ms = 1200) => { awakeUntil = Math.max(awakeUntil, performance.now() + ms); };
export const node = name => NODES[norm(name)] || null;
// The site GLB put the water tank NORTH of the array, where (lat 23 N, panels facing south) its shadow can never reach the
// panels.  The lesson and the tank-shade fault need the real-world case: a tank EAST of the array, whose shadow crosses the
// east modules on a spring/summer morning while the open south part of the roof (site B) stays clear.  Only the tank body
// and its stand move (meshes up to 2 m across); the long pipe run to the stair room would cut through the array, so it goes.
export const TANK_AT = { x: 7.4, z: 0.6 };
export function placeTank(x, z) {
  const tk = node('site.tank');
  if (tk) {
    tk.updateMatrixWorld(true);
    const all = []; tk.traverse(m => { if (m.isMesh) all.push(m); });
    const bb = m => new THREE.Box3().setFromObject(m), body = all.filter(m => { const s = bb(m).getSize(new THREE.Vector3()); return s.x < 2 && s.z < 2; });
    all.filter(m => !body.includes(m)).forEach(m => m.parent && m.parent.remove(m));
    if (!tk.userData.c0) { const u = new THREE.Box3(); body.forEach(m => u.union(bb(m))); tk.userData.c0 = u.getCenter(new THREE.Vector3()); tk.userData.p0 = tk.position.clone(); }
    const c0 = tk.userData.c0, p0 = tk.userData.p0;
    tk.position.set(p0.x + x - c0.x, p0.y, p0.z + z - c0.z);
  }
  const occ = [];
  ['site.tank', 'site.stair', 'site.roof', 'site.surround', 'bos.inverter', 'bos.dcdb'].forEach(n => { const o = node(n); o && o.traverse(m => { if (m.isMesh && m.visible) occ.push(m); }); });
  siteRoot.updateMatrixWorld(true);
  BVH = buildBVH(occ);
}
export const elevated = (c, d, az = 0, el = 30) => new THREE.Vector3(c.x + d * Math.cos(el * D2R) * Math.sin(az * D2R), c.y + d * Math.sin(el * D2R), c.z + d * Math.cos(el * D2R) * Math.cos(az * D2R));

// ---- loading -----------------------------------------------------------------------------------------------------------------------
async function makeLoader() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  try {
    const { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js');
    const d = new DRACOLoader(); d.setDecoderPath('vendor/draco/'); loader.setDRACOLoader(d);
  } catch (e) { console.warn('[draco]', e); }
  return loader;
}
async function exists(p) { try { const r = await fetch(p, { method: 'HEAD', cache: 'no-cache' }); return r.ok; } catch (e) { return false; } }
async function tryLoad(loader, path) {
  if (!(await exists(path))) return null;
  try {
    let gltf;
    if (path.endsWith('.glb.json')) {                       // the artifact host serves no .glb: the GLB travels as base64 inside JSON
      const j = await fetch(asset(path)).then(r => r.json()), s = atob(j.b64), u = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
      gltf = await loader.parseAsync(u.buffer, 'assets/models/');
    } else gltf = await loader.loadAsync(asset(path));
    const sc = gltf.scene; sc.userData.__glb = true; return sc;
  } catch (e) { console.warn('[glb] ' + path + ' failed, stub used', e); return null; }
}

export async function init() {
  const canvas = $('#c'), q = new URLSearchParams(location.search), stub = q.get('stub') === '1';
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  DPR.max = Math.min(devicePixelRatio, matchMedia('(pointer: coarse)').matches ? 1.5 : 2); DPR.cur = DPR.max; renderer.setPixelRatio(DPR.cur);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = 4; renderer.toneMappingExposure = 1.0;              // ACESFilmicToneMapping (constant; the trimmed build does not export it)
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = 2;            // PCFSoftShadowMap
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(32, 1, .25, 900);                     // near .25 m: depth precision for the 1-2 mm cell / laminate gap
  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.enablePan = false; controls.target.copy(HOME.tgt);
  controls.addEventListener('change', () => wake()); controls.addEventListener('start', () => { wake(60000); S.heroTouched = true; if (S.sway) S.sway.on = false; }); controls.addEventListener('end', () => wake());
  ['pointerdown', 'wheel', 'touchstart', 'keydown'].forEach(ev => addEventListener(ev, () => wake(), { passive: true }));
  controls.minPolarAngle = Math.PI * .05; controls.maxPolarAngle = Math.PI * .485;
  // lights: sky/ground hemisphere + the sun (shadows fitted to the roof)
  hemi = new THREE.HemisphereLight(0xcfe3ff, 0x8b7d6b, .9); scene.add(hemi);
  sunLight = new THREE.DirectionalLight(0xfff6e8, 3.2);
  sunLight.castShadow = true; sunLight.shadow.mapSize.set(2048, 2048);
  const sc = sunLight.shadow.camera; sc.left = -12; sc.right = 12; sc.top = 12; sc.bottom = -12; sc.near = 1; sc.far = 90;
  sunLight.shadow.bias = -.0003; sunLight.shadow.normalBias = .025;
  scene.add(sunLight, sunLight.target);
  grid = new THREE.GridHelper(400, 200, 0x2f4fa8, 0x2f4fa8); grid.position.y = -.32;
  grid.material.transparent = true; grid.material.opacity = .42;
  scene.background = new THREE.Color(0x030c29); scene.add(grid);
  addEventListener('resize', resize); resize(); camera.position.copy(elevated(HOME.tgt, HOME.d, HOME.az, HOME.el)); watchOverlays();
  scene.fog = new THREE.FogExp2(0xbfcad4, .0032);                         // aerial haze (site mode); the hero stage turns it off
  initPost(renderer, scene, camera);
  const envReady = initEnv(renderer, scene).catch(e => console.warn('[env]', e));
  // models
  const cellMap = cellTexture(renderer.capabilities.getMaxAnisotropy());
  const mats = standardMats(cellMap); S.mats = mats;
  const loader = stub ? null : await makeLoader();
  siteRoot = (loader && await tryLoad(loader, 'assets/models/site.glb')) || buildSite(mats);
  heroRoot = (loader && await tryLoad(loader, 'assets/models/module_hero.glb')) || buildHero(mats);
  S.siteFromGLB = !!siteRoot.userData.__glb; scene.add(siteRoot);
  const heroStage = new THREE.Group(); heroStage.name = 'heroStage'; heroStage.add(heroRoot); heroStage.position.set(0, 0, 0); heroStage.visible = false; scene.add(heroStage);
  heroRoot.rotation.y = -Math.PI / 2;                                        // long side across the screen, junction-box end on the right (label side)
  S.heroStage = heroStage;
  [siteRoot, heroRoot].forEach(r => r.traverse(o => { if (o.name) NODES[norm(o.name)] = NODES[norm(o.name)] || o; }));
  setupSite(cellMap); setupHero();
  await envReady;
  S.lightmaps = await applyLightmaps(node).catch(e => { console.warn('[lightmaps]', e); return false; });
  sunBall = makeSunGlow(); scene.add(sunBall);
  compass = makeCompass(); scene.add(compass);
  setTheme(S.dark !== false);
  warmHero();
  renderer.setAnimationLoop(tick);
  wake();
}

// ---- site setup: modules, overlays, shadows, inverter screen ------------------------------------------------------------------------
const firstMesh = o => { let m = null; o && o.traverse(x => { if (!m && x.isMesh) m = x; }); return m; };
function setupSite(cellMap) {
  siteRoot.traverse(o => {
    if (!o.isMesh) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material, decal = m && (m.transparent || /decal/i.test(o.name + (o.parent ? o.parent.name : '')));
    o.castShadow = !decal; o.receiveShadow = true;
    if (decal && m) { m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; o.renderOrder = 1; }
  });
  for (let i = 1; i <= 8; i++) {
    const id = 'M0' + i, group = node('array.' + id), cells = firstMesh(node('array.' + id + '.cells'));
    if (!group || !cells) { console.warn('[scene] missing module', id); continue; }
    const data = new Uint8Array(6 * 24 * 4), tex = dataTexture(6, 24, data);
    const base = cells.material && cells.material.isMeshStandardMaterial ? cells.material : S.mats.cells;
    const mat = patchCells(physicalCells(base), tex);
    if (!mat.map && cellMap) { mat.map = cellMap; }
    cells.material = mat; cells.castShadow = false; cells.receiveShadow = true;
    MODS.push({ id, i: i - 1, group, cells, frame: uvFrame(cells), tex, data, mat });
  }
  // module laminate / backsheet: render only BACK faces into the shadow map, so the cell layer 1-2 mm above never self-shadows
  // (shadow acne showed as zebra stripes); the array still casts its full shadow on the roof
  MODS.forEach(md => md.group.traverse(o => { if (o.isMesh && o !== md.cells && !/frame/i.test(o.name + (o.parent ? o.parent.name : ''))) { o.material = o.material.clone(); o.material.shadowSide = THREE.BackSide; } }));
  // module glass: its optics (Fresnel reflection of the sky, AR-coating sheen) live in the cells' clearcoat layer, which is exact for a
  // thin flat cover glass and needs no transparency sorting; the separate glass meshes are hidden
  siteRoot.traverse(o => { if (o.isMesh && (/glass/i.test(o.name) || /glass/i.test(o.parent && o.parent.name)) && /array/i.test(o.name + (o.parent ? o.parent.name : ''))) { o.visible = false; o.castShadow = false; } });
  // inverter screen
  const disp = firstMesh(node('bos.inverter.display'));
  if (disp) {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 288;
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    t.flipY = !siteRoot.userData.__glb;                                       // glTF UVs have v down (image top = v 0)
    disp.material = new THREE.MeshBasicMaterial({ map: t, toneMapped: false }); disp.castShadow = false;
    S.screen = { canvas: cv, tex: t, mesh: disp };
  }
  // occluders for the per-cell shade rays: everything static that can stand between a cell and the sun
  placeTank(TANK_AT.x, TANK_AT.z);
  // array pivots
  S.base = node('array.base'); S.table = node('array.table'); S.legs = node('array.legs');
  // MC4 connectors: own material so the thermal view / "brown" fault can tint one
  S.mc4 = {};
  ['S1.pos', 'S1.neg', 'S2.pos', 'S2.neg'].forEach(k => {
    const g = node('bos.mc4.' + k); if (!g) return;
    const meshes = []; g.traverse(m => { if (m.isMesh) { m.material = m.material.clone(); meshes.push(m); } });
    S.mc4[k] = { g, meshes, color0: meshes[0] ? meshes[0].material.color.clone() : null };
  });
  // HOME = the whole roof
  const box = new THREE.Box3().setFromObject(node('site.roof') || siteRoot); S.roofBox = box;
}

// cell layer under 3.2 mm AR-coated solar glass: physical clearcoat (ior 1.52) + faint thin-film (violet-blue AR sheen at grazing)
function physicalCells(base) {
  let m = base;
  if (!base.isMeshPhysicalMaterial) {
    m = new THREE.MeshPhysicalMaterial();
    ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'color', 'roughness', 'metalness', 'normalScale', 'aoMapIntensity'].forEach(k => { if (base[k] !== undefined && base[k] !== null) m[k] = base[k] && base[k].clone && !base[k].isTexture ? base[k].clone() : base[k]; });
  } else m = base.clone();
  m.metalness = 0; m.roughness = .55;                                // textured silicon under EVA: the sharp reflection is the glass (clearcoat)
  const an = renderer.capabilities.getMaxAnisotropy();
  if (m.normalMap) { m.normalScale = new THREE.Vector2(.45, .45); m.normalMap.anisotropy = an; m.normalMap.needsUpdate = true; }
  if (m.map) { m.map.anisotropy = an; m.map.needsUpdate = true; }
  m.clearcoat = 1; m.clearcoatRoughness = .035; m.ior = 1.52; m.reflectivity = .5;
  const DBG = new URLSearchParams(location.search).get('cells') || '';
  m.iridescence = DBG.includes('noirid') ? 0 : .22; m.iridescenceIOR = 1.32; m.iridescenceThicknessRange = [240, 360];
  if (DBG.includes('nocc')) m.clearcoat = 0;
  if (DBG.includes('nonorm')) m.normalMap = null;
  m.envMapIntensity = .9;
  m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -4;   // never z-fight with the laminate under it
  return m;
}
// Overlay shader on the cell material: R = dust, G = highlight, B = crack mark, A = temperature (thermal view, 0..1 = 15..95 °C).
function patchCells(mat, tex) {
  const U = { uOv: { value: tex }, uThermal: { value: 0 }, uTime: { value: 0 }, uHiCol: { value: new THREE.Color(0x0dd3ef) }, uGrime: { value: 1 } };
  mat.userData.ov = U;
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vOvUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOvUv = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vOvUv; uniform sampler2D uOv; uniform float uThermal; uniform float uTime; uniform vec3 uHiCol; uniform float uGrime;
      float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(hsh(i), hsh(i+vec2(1,0)), f.x), mix(hsh(i+vec2(0,1)), hsh(i+vec2(1,1)), f.x), f.y); }
      vec4 ovAt(vec2 uv){ vec2 t = uv * vec2(6.0, 24.0) - 0.5; vec2 i = floor(t), f = fract(t);
        vec4 a = texture2D(uOv, (clamp(i, vec2(0), vec2(5,23)) + 0.5) / vec2(6,24)), b = texture2D(uOv, (clamp(i+vec2(1,0), vec2(0), vec2(5,23)) + 0.5) / vec2(6,24));
        vec4 c = texture2D(uOv, (clamp(i+vec2(0,1), vec2(0), vec2(5,23)) + 0.5) / vec2(6,24)), d = texture2D(uOv, (clamp(i+vec2(1,1), vec2(0), vec2(5,23)) + 0.5) / vec2(6,24));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
      vec3 iron(float t){ t = clamp(t, 0.0, 1.0);
        vec3 c0 = vec3(0.02,0.0,0.10), c1 = vec3(0.25,0.0,0.45), c2 = vec3(0.70,0.05,0.42), c3 = vec3(0.95,0.35,0.05), c4 = vec3(1.0,0.78,0.1), c5 = vec3(1.0,1.0,0.92);
        if (t < 0.2) return mix(c0, c1, t/0.2); if (t < 0.45) return mix(c1, c2, (t-0.2)/0.25); if (t < 0.65) return mix(c2, c3, (t-0.45)/0.2);
        if (t < 0.85) return mix(c3, c4, (t-0.65)/0.2); return mix(c4, c5, (t-0.85)/0.15); }
      float crackD(vec2 p){ float d = abs(p.y - (0.18 + 0.62*p.x) - 0.035*sin(p.x*31.0)); d = min(d, abs(p.x - 0.55 - 0.25*(p.y-0.5) - 0.02*sin(p.y*40.0)) + step(p.y, 0.35)*1.0);
        d = min(d, abs(p.y - 0.8 + 0.5*p.x) + step(0.45, p.x)); return d; }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      vec4 ovC = texture2D(uOv, vOvUv);
      // dust: patchy, thicker toward the low (bottom) edge where rain leaves it; a thin grime line along the bottom frame even when clean
      float bottom = 1.0 - smoothstep(0.0, 0.45, vOvUv.y);
      float dust = ovC.r * (0.5 + 0.5 * vnoise(vOvUv * vec2(90.0, 360.0))) * (0.75 + 0.25 * vnoise(vOvUv * vec2(9.0, 30.0))) * (0.7 + 0.6 * bottom);
      dust += uGrime * 0.22 * (1.0 - smoothstep(0.0, 0.035, vOvUv.y)) * (0.6 + 0.4 * vnoise(vOvUv * vec2(160.0, 40.0)));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.44, 0.35), clamp(dust * 0.85, 0.0, 0.8));
      if (ovC.b > 0.5) { vec2 cl = fract(vOvUv * vec2(6.0, 24.0)); float cd = crackD(cl);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.50, 0.40), (1.0 - smoothstep(0.004, 0.018, cd)) * 0.9); }`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= 1.0 - clamp(dust * 1.2, 0.0, 0.92);
          material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.55, clamp(dust * 1.4, 0.0, 1.0));
        #endif
        #ifdef USE_IRIDESCENCE
          material.iridescence *= 1.0 - clamp(dust * 1.5, 0.0, 1.0);
        #endif`)
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;',
        'mapN.xy *= normalScale * clamp(1.0 - (length(vViewPosition) - 3.0) / 12.0, 0.1, 1.0);'))     // busbar relief fades with distance: no moire
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.95, clamp(ovC.r * 1.2, 0.0, 1.0));')
      .replace('#include <opaque_fragment>', `
      outgoingLight += uHiCol * ovC.g * (0.35 + 0.25 * sin(uTime * 4.0));
      if (uThermal > 0.5) { vec4 ob = ovAt(vOvUv); outgoingLight = pow(iron(ob.a), vec3(2.2)) * 1.25; }
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'pv-cells-ov-v4';
  return mat;
}
// write the overlay of one module. fields: dust[144] 0..1, hi[144] 0..1, crack[144] bool, temp[144] °C
export function setOverlay(m, { dust = null, hi = null, crack = null, temp = null } = {}) {
  const md = MODS[m]; if (!md) return;
  const d = md.data;
  for (let r = 0; r < 24; r++) for (let c = 0; c < 6; c++) {
    const k = r * 6 + c, o = (r * 6 + c) * 4;                   // texel row = v row (flipY false)
    d[o] = dust ? Math.round(255 * Math.min(1, dust[k])) : 0;
    d[o + 1] = hi ? Math.round(255 * Math.min(1, hi[k])) : 0;
    d[o + 2] = crack && crack[k] ? 255 : 0;
    d[o + 3] = temp ? Math.round(255 * Math.max(0, Math.min(1, tNorm(temp[k])))) : 0;
  }
  md.tex.needsUpdate = true; S.pulse = !!hi && hi.some(x => x > 0); wake();
}

// ---- thermal camera view: false colour everywhere (cells from the engine, the rest from a rough "surface temperature") -------------
const THERM = {};
function thermMat(t) { const k = Math.round(t * 40); return THERM[k] || (THERM[k] = new THREE.MeshBasicMaterial({ color: ironColor(k / 40), toneMapped: false })); }
export function ironColor(t) {
  const st = [[0, [5, 0, 26]], [.2, [64, 0, 115]], [.45, [179, 13, 107]], [.65, [242, 89, 13]], [.85, [255, 199, 26]], [1, [255, 255, 235]]];
  t = Math.max(0, Math.min(1, t)); let i = 0; while (i < st.length - 2 && t > st[i + 1][0]) i++;
  const [a, ca] = st[i], [b, cb] = st[i + 1], f = (t - a) / (b - a);
  return new THREE.Color(`rgb(${ca.map((x, j) => Math.round(x + (cb[j] - x) * f)).join(',')})`);
}
export const tNorm = T => (T - S.tRange[0]) / (S.tRange[1] - S.tRange[0]);
// temps: connector temperatures; range: [lo, hi] °C of the camera (auto-range like a real IR camera); tAir: air temperature
export function setThermal(on, temps = {}, range = null, tAir = 30) {
  S.thermal = !!on; if (range) S.tRange = range;
  const cellsSet = new Set(MODS.map(m => m.cells));
  siteRoot.traverse(o => {
    if (!o.isMesh || cellsSet.has(o) || (S.screen && o === S.screen.mesh)) return;
    if (/glass/i.test(o.name) || /glass/i.test(o.parent && o.parent.name)) {         // IR camera sees the cells, not a glass layer
      if (on) { if (o.userData.vis0 == null) o.userData.vis0 = o.visible; o.visible = false; } else if (o.userData.vis0 != null) { o.visible = o.userData.vis0; delete o.userData.vis0; }
      return;
    }
    if (on) {
      if (!o.userData.mat0) o.userData.mat0 = o.material;
      let n = '', p = o; while (p && !n) { if (/^(site|array|bos)/.test(p.name)) n = p.name; p = p.parent; }
      // rough surface temperatures (°C above the air) of a sunny rooftop: dark tank / concrete warm, metal and walls cooler
      let dT = 6;
      if (/tank/.test(n)) dT = 16; else if (/roof/.test(n)) dT = 11; else if (/stair/.test(n)) dT = 7; else if (/frame|legs|base|table|tray|rails/.test(n) || /frame|rail|post/.test(o.name)) dT = 3;
      else if (/surround/.test(n)) dT = 8; else if (/cable/.test(n)) dT = 9; else if (/inverter|dcdb|acdb|meter/.test(n)) dT = 5;
      o.material = thermMat(tNorm(tAir + dT));
    } else if (o.userData.mat0) { o.material = o.userData.mat0; delete o.userData.mat0; }
  });
  MODS.forEach(m => { m.mat.userData.ov.uThermal.value = on ? 1 : 0; });
  if (on) for (const k in S.mc4) { const c = S.mc4[k], T = temps[k] ?? 35; c.meshes.forEach(m => { m.material = thermMat(tNorm(T)); }); }
  if (on) { scene.background = new THREE.Color(0x05001a); scene.fog = null; }
  else if (S.mode === 'site') { scene.fog = S.fogSite || scene.fog; if (S.sunAz != null) updateEnv(S.sunAz, S.sunEl, true); }
  else scene.background = HERO.bg;
  showSurround(!on && S.mode === 'site'); postThermal(on); wake();
}
// MC4 "brown / charred" plastic (loose connector fault, visible in the close-up)
export function tintMc4(key, brown) {
  const c = S.mc4[key]; if (!c) return;
  c.meshes.forEach(m => { const mat = m.userData.mat0 || m.material; if (mat.color) mat.color.copy(brown ? new THREE.Color(0x5a3a1e) : c.color0); if (mat.roughness != null) mat.roughness = brown ? .8 : .42; });
  wake();
}

// ---- array orientation ----------------------------------------------------------------------------------------------------------
export function setArray(tilt, az) {
  if (!S.table || !S.base) return;
  S.table.rotation.x = tilt * D2R; S.base.rotation.y = (180 - az) * D2R;
  // stub posts follow the tilt (posts hang from the rails down to the roof)
  if (S.legs) S.legs.children.forEach(p => {
    const u = p.userData.post; if (!u) return;
    const th = tilt * D2R, ty = -.03 * Math.cos(th) - u.z * Math.sin(th), tz = -.03 * Math.sin(th) + u.z * Math.cos(th) + S.table.position.z;
    const y0 = -.45, h = Math.max(.05, ty - y0);
    p.position.set(p.position.x, (ty + y0) / 2, tz); p.scale.y = h;
  });
  // GLB: the rear posts (unit-height mesh) follow the tilt (A3 formula, base space)
  const rear = node('array.legs.rear');
  if (rear) { const th = tilt * D2R; rear.position.z = 1.139 - 1.75 * Math.cos(th) - .081 * Math.sin(th); rear.scale.y = Math.max(.02, 1.75 * Math.sin(th) - .081 * Math.cos(th) + .292); }
  // cables / MC4 / tray are static: hidden while the array is turned away from south (S3 direction dial)
  // V2 GLB: string cables are split (bos.cable.Sx.array on the table + .wall static) and follow the array: nothing to hide
  const turned = !node('bos.cable.S1.array') && Math.abs(((az - 180) % 360 + 540) % 360 - 180) > .5;
  ['bos.cable.S1', 'bos.cable.S2', 'bos.mc4.S1.pos', 'bos.mc4.S1.neg', 'bos.mc4.S2.pos', 'bos.mc4.S2.neg', 'bos.conduits'].forEach(n => { const o = node(n); if (o) o.visible = !turned; });
  siteRoot.updateMatrixWorld(true); wake();
}

// ---- sun --------------------------------------------------------------------------------------------------------------------------
// black-body colour (Tanner Helland approximation), normalised so the brightest channel is 1
export function kelvin(K) {
  const t = K / 100; let r, g, b;
  r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -.1332047592);
  g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -.0755148492);
  b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = new THREE.Color().setRGB(Math.min(255, Math.max(0, r)) / 255, Math.min(255, Math.max(0, g)) / 255, Math.min(255, Math.max(0, b)) / 255, THREE.SRGBColorSpace);
  const m = Math.max(c.r, c.g, c.b); return c.multiplyScalar(1 / m);
}
export const sunVector = (azDeg, elDeg) => new THREE.Vector3(Math.cos(elDeg * D2R) * Math.sin(azDeg * D2R), Math.sin(elDeg * D2R), -Math.cos(elDeg * D2R) * Math.cos(azDeg * D2R));
export function setSun(az, el, dni = 800, dhi = 120) {
  S.dni = dni; S.dhi = dhi;
  if (S.mode === 'hero') { S.sunAz = az; S.sunEl = el; return; }       // the studio keeps its own lights
  const dir = sunVector(az, el); S.sunDir = dir; S.sunEl = el;
  const up = el > 0;
  sunLight.position.copy(dir).multiplyScalar(40); sunLight.target.position.set(0, 0, 0); sunLight.target.updateMatrixWorld();
  sunLight.visible = up;
  const warm = Math.max(0, Math.min(1, (el - 2) / 30));
  // sun colour by elevation: ~5800 K high in the sky down to ~3200 K near the horizon (amber light, blue-grey shadows)
  const K = 3200 + 2600 * Math.pow(Math.max(0, Math.min(1, (el - 2) / 43)), .8);
  sunLight.color.copy(kelvin(K));
  sunLight.intensity = up ? .4 + 2.7 * Math.min(1, dni / 850) : 0;
  // image-based light from the sky env does the ambient; the hemisphere light only fills a little (less when lightmaps are baked)
  hemi.intensity = (up ? .12 + .18 * Math.min(1, (dhi + 40) / 160) : .12) * (S.lightmaps ? .4 : 1);
  hemi.color.setHex(up ? 0xcfe3ff : 0x5d6b8a);
  renderer.toneMappingExposure = up ? .78 : .7;                          // −0.3 EV vs V1: plaster texture keeps its form in full sun
  // soft sun glow in the sky whenever the sun is in frame (site mode); the HDRIs carry their own sun once they land, the glow stays subtle
  sunBall.position.copy(dir).multiplyScalar(300); sunBall.visible = up && S.mode === 'site' && !S.thermal;
  sunBall.material.opacity = Math.min(1, Math.max(0, el / 6)); sunBall.material.color.setRGB(1.6, 1.35 + .2 * warm, 1.0 + .45 * warm);
  S.sunAz = az; updateEnv(az, el, S.mode === 'site' && !S.thermal); setLightmapSun(sunLight.visible ? sunLight.intensity : 0);
  wake();
}
export function setSunPath(points) {                            // points: [[az, el], ...] for the day; drawn as an arc in the sky
  if (sunPath) { scene.remove(sunPath); sunPath.geometry.dispose(); sunPath = null; }
  if (!points) return;
  const v = points.filter(p => p[1] > -2).map(([a, e]) => sunVector(a, e).multiplyScalar(70));
  if (v.length < 2) return;
  const g = new THREE.BufferGeometry().setFromPoints(v);
  sunPath = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffc94d, transparent: true, opacity: .75, toneMapped: false }));
  sunPath.visible = !!S.showSun; scene.add(sunPath); wake();
}
export function showSky(on) { S.showSun = on; if (sunPath) sunPath.visible = on; if (compass) { placeCompass(); compass.visible = on && S.mode === 'site'; } wake(); }
function makeSunGlow() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.06, 'rgba(255,250,235,.95)'); g.addColorStop(.14, 'rgba(255,236,200,.35)'); g.addColorStop(.4, 'rgba(255,225,180,.08)'); g.addColorStop(1, 'rgba(255,220,170,0)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  sp.scale.set(95, 95, 1); sp.renderOrder = -3; sp.visible = false; return sp;
}
// compass: letters painted flat on the roof screed near each parapet (white road-marking paint, a little worn), only in S3
function makeCompass() {
  const g = new THREE.Group(); g.visible = false;
  ['N', 'E', 'S', 'W'].forEach(l => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const k = c.getContext('2d');
    k.fillStyle = l === 'N' ? 'rgba(240,190,40,.92)' : 'rgba(238,238,230,.9)'; k.font = '800 200px Poppins, sans-serif'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.fillText(l, 128, 140);
    k.globalCompositeOperation = 'destination-out';                               // worn paint
    let s0 = 7 + l.charCodeAt(0); const rnd = () => (s0 = (s0 * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 260; i++) { k.fillStyle = `rgba(0,0,0,${.15 + rnd() * .5})`; k.beginPath(); k.arc(rnd() * 256, rnd() * 256, .5 + rnd() * 3, 0, 7); k.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = new THREE.Mesh(planeXZ(.9, .9), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: .85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.userData.letter = l; m.receiveShadow = true; m.renderOrder = 2; g.add(m);
  });
  return g;
}
function placeCompass() {
  const b = S.roofBox; if (!b || !compass) return;
  const inset = 1.0, cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
  const P = { N: [cx, b.min.z + inset], S: [cx, b.max.z - inset], E: [b.max.x - inset, cz], W: [b.min.x + inset, cz] };
  compass.children.forEach(m => { const [x, z] = P[m.userData.letter]; m.position.set(x, .012, z); });   // letters upright for a viewer on the south side
}

// ---- hero (exploded module) ------------------------------------------------------------------------------------------------------
// A clean studio stage. What keeps it steady from one frame to the next:
//  · no coplanar faces: the cell front / back quads are single-sided and a hair apart, the ribbons sit just above the cells
//  · glass and EVA are thin "sheet" materials (see-through body + mirror reflection added on top, premultiplied): no transmission
//    pass; they never write depth and are drawn bottom-up (the camera is always above the stack)
//  · films are drawn a little thicker once the stack is open, so no edge is thinner than a pixel
//  · every motion is time based and eased (explode, focus, sway, labels): nothing depends on the frame rate
const LAYERS = { 'hero.glass': 5, 'hero.eva_front': 4, 'hero.cells': 3, 'hero.eva_back': 2, 'hero.backsheet': 1, 'hero.frame': 0,
  'hero.jbox': -1.4, 'hero.jbox.lid': -2.1, 'hero.diode.1': -1.4, 'hero.diode.2': -1.4, 'hero.diode.3': -1.4,
  'hero.cable.pos': -1.4, 'hero.cable.neg': -1.4, 'hero.mc4.pos': -1.4, 'hero.mc4.neg': -1.4 };
export const EXPLODE_STEP = .28;
const GROUPS = { glass: ['hero.glass'], eva: ['hero.eva_front', 'hero.eva_back'], cells: ['hero.cells'], backsheet: ['hero.backsheet'], frame: ['hero.frame'],
  jbox: ['hero.jbox', 'hero.jbox.lid', 'hero.diode.1', 'hero.diode.2', 'hero.diode.3'], cables: ['hero.cable.pos', 'hero.cable.neg', 'hero.mc4.pos', 'hero.mc4.neg'] };
const TOP = { glass: 5, eva: 4, cells: 3, backsheet: 1, frame: 0 };                     // sheet groups: picking one opens the stack above it
const THICK = { 'hero.glass': 1.6, 'hero.eva_front': 7, 'hero.eva_back': 7, 'hero.backsheet': 6 };
const SHEET_ORDER = { 'hero.eva_back': 1, 'hero.eva_front': 2, 'hero.glass': 3 };
const HERO_VIEW = { tgt: new THREE.Vector3(-.13, .4, 0), d: 4, az: 14, el: 29 };
const FLOOR_Y = -.9, OPEN = .24;
// the stage follows the page theme: a navy studio, or a light one. dim = how far the parts that are not chosen step back; line / pick =
// the outline of each sheet (a clear film has no other visible border), normal and chosen; glass / eva = [body colour, opacity, edge];
// evaTop = [colour, opacity] of the EVA sheet that lies over the cells (kept clear, so the cells show without zooming); cell = [tint, reflection]
const STAGE = {
  dark: { bg: 0x050b1c, pool: 0x1d3a7a, shade: .4, hemi: .25, dim: .5, line: 0x9fc4ff, pick: 0x22e4ff, glass: [0xbfeee0, .07, 0x5fe0b4], eva: [0xf3f6f1, .12, 0xf2f4ee], spec: 1, evaTop: [0xf3f6f1, .12], cell: [0xffffff, .85], veil: '#02040a' },
  light: { bg: 0x9cc6e8, pool: 0xb2d6f2, shade: .2, hemi: 1.5, dim: .8, line: 0x2c4a6b, pick: 0x007f96, glass: [0x2fa593, .5, 0x1f8a6c], eva: [0xf6d58c, .55, 0xcfa24a], spec: .22, evaTop: [0xdfe9f2, .1], cell: [0xaab4d6, .3], veil: '#bccfdc' }
};
const stage = () => STAGE[S.dark === false ? 'light' : 'dark'];

function setupHero() {
  heroRoot.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(heroRoot.matrixWorld).invert();
  for (const n in LAYERS) {
    const o = node(n); if (!o) continue;
    HERO.parts[n] = o; HERO.base[n] = o.position.clone();
    const b = new THREE.Box3().setFromObject(o).applyMatrix4(inv);             // the part in the module's own frame, assembled
    HERO.box[n] = b; HERO.yc[n] = (b.min.y + b.max.y) / 2;
    HERO.k[n] = 0; HERO.dim[n] = HERO.dimTo[n] = 1; HERO.sel[n] = HERO.selTo[n] = 0; HERO.lift[n] = HERO.liftTo[n] = 0;
    o.traverse(m => { if (m.isMesh && m.material && m.material.clone) m.material = m.material.clone(); });   // own copy: focus dims parts one by one
  }
  heroCells(); heroMaterials(); heroStage();
  for (const n in HERO.parts) {
    const sheet = n in SHEET_ORDER, list = HERO.mats[n] = [];
    HERO.parts[n].traverse(m => {
      if (!m.isMesh) return;
      m.castShadow = !sheet; m.receiveShadow = !sheet; if (sheet) m.renderOrder = SHEET_ORDER[n];
      const mt = m.material; if (!sheet) boundHDR(mt);
      if (LAYERS[n] < 0 && mt.color && mt.color.r + mt.color.g + mt.color.b < .18 && !mt.map) { mt.color.lerp(new THREE.Color().setRGB(.085, .09, .1), .85); mt.roughness = Math.max(.42, Math.min(.6, mt.roughness)); mt.envMapIntensity = 1.1; }   // black plastic -> charcoal: light can shape it
      list.push({ m: mt, sheet, glow: LAYERS[n] < 0 && 'emissive' in mt, c0: mt.color.clone(), e0: mt.envMapIntensity, o0: mt.opacity, boost: mt.userData.boost || 1 });
    });
  }
  heroOutlines(); heroTheme(); applyHero();
  S.studioEnv = new THREE.PMREMGenerator(renderer).fromScene(studioScene(), .012).texture;
}
// a slim border round every sheet, in the module's own frame; it travels with its sheet (applyHero) and is never picked
function heroOutlines() {
  HERO.lines = {};
  for (const n of ['hero.glass', 'hero.eva_front', 'hero.eva_back', 'hero.backsheet']) {
    const b = HERO.box[n]; if (!b) continue;
    const g = new THREE.Group(), w = .007, m = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    const X0 = b.max.x - b.min.x, Z0 = b.max.z - b.min.z, cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    [[X0, w, cx, b.min.z], [X0, w, cx, b.max.z], [w, Z0, b.min.x, cz], [w, Z0, b.max.x, cz]].forEach(([x, z, px, pz]) => {
      const e = new THREE.Mesh(new THREE.BoxGeometry(x, w, z), m); e.position.set(px, HERO.yc[n], pz); e.raycast = () => {}; e.renderOrder = (SHEET_ORDER[n] || 0) + .5; g.add(e);
    });
    heroRoot.add(g); HERO.lines[n] = { g, m };
  }
}
// colours of the stage and of the clear sheets for the current theme
function heroTheme() {
  if (!HERO.lines) return;
  const T = stage(), u = HERO.floor.material.uniforms;
  HERO.bg.set(T.bg); u.cIn.value.set(T.pool); u.shA.value = T.shade;
  for (const [n, c] of [['hero.glass', T.glass], ['hero.eva_front', [...T.evaTop, T.eva[2]]], ['hero.eva_back', T.eva]]) for (const r of HERO.mats[n] || []) { r.m.color.set(c[0]); r.o0 = c[1]; r.m.userData.sheet.uEdgeCol.value.set(c[2]); }
  for (const r of HERO.mats['hero.cells'] || []) if (HERO.cells && r.m === HERO.cells.mesh.material) { r.c0.set(T.cell[0]); r.e0 = T.cell[1]; }   // light stage: deep blue-black cells, no grey sheen
  if (S.veil) S.veil.style.background = T.veil;
  if (S.mode === 'hero') { hemi.intensity = T.hemi; if (!S.thermal) scene.background = HERO.bg; postProfile('hero', S.dark === false); }
  heroFocus(HERO.focus || null, true);
}
// keep a material's output below a ceiling: a sub-pixel glint far brighter than white survives multisampling and twinkles as it moves
function boundHDR(m, max = 1.7) {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
  m.onBeforeCompile = (sh, r) => { if (prev) prev.call(m, sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = min(outgoingLight, vec3(' + max.toFixed(2) + '));\n#include <opaque_fragment>'); };
  m.customProgramCacheKey = () => key + '|hdr' + max;
  return m;
}
// +1 when the mesh's first triangle faces up (world), -1 when it faces down
function faceUp(mesh) {
  const g = mesh.geometry, p = g.attributes.position, ix = g.index, at = k => new THREE.Vector3().fromBufferAttribute(p, ix ? ix.getX(k) : k);
  mesh.updateWorldMatrix(true, false);
  const a = at(0).applyMatrix4(mesh.matrixWorld), b = at(1).applyMatrix4(mesh.matrixWorld), c = at(2).applyMatrix4(mesh.matrixWorld);
  return Math.sign(b.sub(a).cross(c.sub(a)).y) || 1;
}
function heroCells() {
  const g = node('hero.cells'), ms = []; g && g.traverse(m => { if (m.isMesh) ms.push(m); });
  const front = ms.find(m => m.material && m.material.map) || ms[0]; if (!front) return;
  const data = new Uint8Array(6 * 24 * 4), tex = dataTexture(6, 24, data);
  const base = front.material && front.material.isMeshStandardMaterial ? front.material : S.mats.cells;
  const m = patchCells(base.clone(), tex); if (!m.map) m.map = S.mats.cells.map;
  m.userData.ov.uGrime.value = 0;                                              // a clean lab sample: no grime line along its edge
  m.color = new THREE.Color(0xffffff); m.roughness = 1; m.metalness = .6; m.envMapIntensity = .85;      // roughness / metal come from the cell maps
  if ('clearcoat' in m) { m.clearcoat = .12; m.clearcoatRoughness = .3; }
  if (m.normalMap) m.normalScale = new THREE.Vector2(.5, .5);
  const an = Math.min(4, renderer.capabilities.getMaxAnisotropy());      // enough to keep the grid crisp at a slant; more lets the fine finger lines moire
  [m.map, m.normalMap, m.roughnessMap].forEach(t => { if (t) { t.anisotropy = an; t.needsUpdate = true; } });
  front.material = m; HERO.cells = { mesh: front, data, tex };
  // the GLB has the cell front, the cell back and the ribbons on ONE plane, all double-sided: they z-fought (wedges flipping every frame)
  ms.forEach(x => {
    if (x === front) { m.side = faceUp(x) > 0 ? THREE.FrontSide : THREE.BackSide; return; }
    const quad = (x.geometry.index ? x.geometry.index.count : x.geometry.attributes.position.count) <= 6;
    if (quad) { x.material.side = faceUp(x) < 0 ? THREE.FrontSide : THREE.BackSide; x.position.y -= .0006; }        // back of the cells
    else { x.position.y += .00012; x.material.polygonOffset = true; x.material.polygonOffsetFactor = -1; x.material.polygonOffsetUnits = -2; }   // ribbons
  });
}
// A thin clear sheet (glass, EVA film). The body is see-through; the mirror reflection of the softboxes is added on top at full
// strength, as on real glass. Edges (object normal not vertical) are denser and tinted. One draw, ordinary alpha blending.
function sheetMaterial({ color, opacity, roughness, ior, env, edgeA, edgeCol, boost }) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness, metalness: 0, ior, envMapIntensity: env, transparent: true, opacity, depthWrite: false, side: THREE.FrontSide });
  m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
  const U = m.userData.sheet = { uEdgeA: { value: edgeA }, uEdgeCol: { value: new THREE.Color(edgeCol) }, uSpec: { value: 1 } };
  m.userData.boost = boost;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vSheetEdge;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSheetEdge = 1.0 - abs(normal.y);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSheetEdge; uniform float uEdgeA, uSpec; uniform vec3 uEdgeCol;')
      .replace('#include <opaque_fragment>', `
        float sE = smoothstep(0.3, 0.9, vSheetEdge);
        float sA = mix(diffuseColor.a, max(diffuseColor.a, uEdgeA), sE);
        vec3 sLit = totalDiffuse / max(diffuseColor.rgb, vec3(0.001));
        vec3 sBody = mix(totalDiffuse, sLit * uEdgeCol, sE) + totalEmissiveRadiance;
        vec3 sSpec = min(reflectedLight.indirectSpecular * uSpec * (1.0 - 0.5 * sE), vec3(1.6));   // softboxes only: a point light on a mirror is a spark
        float sSA = clamp(dot(sSpec, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
        gl_FragColor = vec4(sBody * sA + sSpec, clamp(sA + sSA * (1.0 - sA), 0.0, 1.0));`);
  };
  m.customProgramCacheKey = () => 'pv-sheet-v1';
  return m;
}
// hero layers as real materials: clear glass with a green edge, milky EVA film, cells (set up above), matte white backsheet,
// satin anodised frame; the junction box, diodes, cables and connectors keep their GLB materials
function heroMaterials() {
  const an = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const set = (n, f) => { const o = node(n); o && o.traverse(m => { if (m.isMesh) m.material = f(m.material); }); };
  set('hero.glass', () => sheetMaterial({ color: 0xeef8f4, opacity: .07, roughness: .05, ior: 1.52, env: 1, edgeA: .8, edgeCol: 0x4fc49c, boost: 2 }));   // clear: it shows by its reflection and its green edge
  ['hero.eva_front', 'hero.eva_back'].forEach(n => set(n, () => sheetMaterial({ color: 0xf3f6f1, opacity: .12, roughness: .4, ior: 1.48, env: .32, edgeA: .86, edgeCol: 0xf2f4ee, boost: 1.8 })));
  set('hero.backsheet', m => { const b = new THREE.MeshStandardMaterial({ color: 0xf2f2ef, roughness: .86, metalness: 0, envMapIntensity: .7 }); if (m && m.map) { b.map = m.map; b.map.anisotropy = an; b.map.needsUpdate = true; } return b; });
  set('hero.frame', m => { const f = (m && m.isMeshStandardMaterial) ? m : new THREE.MeshStandardMaterial(); f.color = new THREE.Color(0xd6dade); f.metalness = 1; f.roughness = .42; f.envMapIntensity = 1.2; if (f.normalScale) f.normalScale.set(.3, .3); return f; });
}
// the stage: a pool of light on the floor that fades into the backdrop (no horizon line), a soft contact shadow under the stack,
// a key light (half of it casts the shadow, so layer-on-layer shadows stay grey, never black), a cool rim and a fill
function heroStage() {
  const st = S.heroStage, bg = new THREE.Color(stage().bg);
  HERO.bg = bg;
  const floor = new THREE.Mesh(planeXZ(70, 70), new THREE.ShaderMaterial({
    uniforms: { cIn: { value: new THREE.Color(0x13285c) }, cOut: { value: bg }, r0: { value: .3 }, r1: { value: 7 }, sh: { value: new THREE.Vector2(1.0, .46) }, shA: { value: .4 } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 cIn, cOut; uniform float r0, r1, shA; uniform vec2 sh; varying vec3 vW;
      void main(){ float g = 1.0 - smoothstep(r0, r1, length(vW.xz)); g = g * g * g;
        vec3 c = mix(cOut, cIn, g);
        vec2 q = abs(vW.xz) - sh; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
        c *= 1.0 - shA * (1.0 - smoothstep(-0.35, 0.8, d));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  floor.position.y = FLOOR_Y; floor.name = 'hero.floor'; st.add(floor); HERO.floor = floor;
  const c = HERO_VIEW.tgt, dir = (col, i, x, y, z) => { const l = new THREE.DirectionalLight(col, i); l.position.set(c.x + x, c.y + y, c.z + z); l.target.position.copy(c); st.add(l, l.target); return l; };
  const key = dir(0xfff3e4, 1.9, -3.2, 6.5, 3.6), keyB = dir(0xfff3e4, 1.2, -3.2, 6.5, 3.6), rim = dir(0xa9cdff, 1.5, 2.6, 5.6, -5), fill = dir(0xdfe8ff, .5, 5, 2.2, 5);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.autoUpdate = false;        // redrawn only when a part moves (applyHero)
  Object.assign(key.shadow.camera, { left: -1.8, right: 1.8, top: 1.8, bottom: -1.8, near: 2, far: 14 }); key.shadow.bias = -.0004; key.shadow.normalBias = .012;
  S.studio = { key, keyB, rim, fill };
}
// what the sheets and the metal reflect: a dark room, a warm key softbox (top front left), a long cool strip low behind the stack
// (it draws the soft sweep across the far half of each sheet), a small fill, a faint floor. Panels fade toward their edges.
function studioScene() {
  const sc = new THREE.Scene(), room = new THREE.Mesh(new THREE.BoxGeometry(44, 26, 44), new THREE.MeshBasicMaterial({ color: 0x090b10, side: THREE.BackSide }));
  room.position.y = 7; sc.add(room);
  const panel = (w, h, col, k, pos, look, soft = .4) => {
    const g = new THREE.PlaneGeometry(w, h, 16, 16), p = g.attributes.position, cl = new Float32Array(p.count * 3), c0 = new THREE.Color(col);
    const edge = v => 1 - Math.min(1, Math.max(0, (Math.abs(v) - (1 - soft)) / soft)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, (Math.abs(v) - (1 - soft)) / soft)));
    for (let i = 0; i < p.count; i++) { const f = k * edge(p.getX(i) / (w / 2)) * edge(p.getY(i) / (h / 2)); cl[i * 3] = c0.r * f; cl[i * 3 + 1] = c0.g * f; cl[i * 3 + 2] = c0.b * f; }
    g.setAttribute('color', new THREE.BufferAttribute(cl, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }));
    m.position.set(...pos); m.lookAt(...look); sc.add(m);
  };
  panel(7, 5, 0xfff1df, 4.2, [-7, 10, 6.5], [0, 0, 0]);             // key softbox
  panel(20, 3.4, 0xb9d4ff, 2.1, [0, 2.3, -11], [0, 2.3, 0], .6);    // low back strip (elevation ~3..20 deg): the sweep on the far half of the glass
  panel(24, 6, 0xc8d6f0, .55, [0, 8.2, -11], [0, 2, 0], .5);        // high back wash (~25..45 deg): a soft sheen on the frame and the cells
  panel(5, 5, 0xe6eeff, 1.3, [9, 4, 7], [0, 0, 0]);                 // fill
  panel(30, 30, 0x7a86a2, 1, [0, FLOOR_Y, 0], [0, 10, 0], .7);      // floor: what the sides of the metal frame mirror (keeps them silver, not black)
  return sc;
}
// where a part sits relative to the closed module (its own frame) for explode amount k and focus lift
function heroOffset(n, k, lift, v) {
  v.set(0, LAYERS[n] * EXPLODE_STEP * k + lift, 0);
  if (/cable|mc4/.test(n)) v.z -= .25 * k;                         // cables pull out from under the junction box
  else if (n === 'hero.jbox.lid') v.x += .25 * k;                  // the lid slides clear of the box
  else if (/diode/.test(n)) { v.z -= .2 * k; v.y -= .06 * k; }     // the diodes come out of the box, toward the end of the module
  return v;
}
const _o = new THREE.Vector3(), _pick = new THREE.Color();
// positions + materials from the animated state (HERO.k explode 0..1, .lift, .dim, .sel per part)
function applyHero() {
  if (S.studio) S.studio.key.shadow.needsUpdate = true;
  for (const n in HERO.parts) {
    const o = HERO.parts[n], k = HERO.k[n], s = 1 + ((THICK[n] || 1) - 1) * k;
    o.position.copy(HERO.base[n]).add(heroOffset(n, k, HERO.lift[n], _o)); o.position.y -= HERO.yc[n] * (s - 1); o.scale.y = s;
    const d = HERO.dim[n], sel = HERO.sel[n], ln = HERO.lines && HERO.lines[n];
    if (ln) { const T = stage(); heroOffset(n, k, HERO.lift[n], ln.g.position); ln.m.color.set(T.line).lerp(_pick.set(T.pick), sel); ln.m.opacity = Math.min(1, k * 1.5) * (.35 + .5 * d + .15 * sel); ln.g.visible = k > .02; }
    for (const r of HERO.mats[n] || []) {
      if (r.sheet) { r.m.opacity = Math.min(1, (.02 + (r.o0 - .02) * k) * (.3 + .7 * d) * (1 + sel * (r.boost - 1))); r.m.userData.sheet.uSpec.value = stage().spec * (.25 + .75 * d) * (1 + .35 * sel); }
      else { r.m.color.copy(r.c0).multiplyScalar(d); r.m.envMapIntensity = r.e0 * d; if (r.glow) r.m.emissive.setRGB(.012 * sel, .02 * sel, .036 * sel); }   // parts under the frame: a faint lift when chosen
    }
  }
}
// one part's explode amount for the stack progress p (0..1): the top sheets lead, each one eases in and out
function explodeK(n, p) {
  const lag = .24 * (1 - Math.min(1, Math.abs(LAYERS[n]) / 5)), x = Math.min(1, Math.max(0, (p - lag) / .76));
  return x * x * x * (x * (x * 6 - 15) + 10);
}
function tickHero(dt) {
  let moving = false;
  if (HERO.wait > 0) { HERO.wait -= dt; moving = true; if (HERO.wait <= 0) HERO.pTo = 1; }
  if (HERO.p !== HERO.pTo) {
    HERO.p = HERO.pTo > HERO.p ? Math.min(HERO.pTo, HERO.p + dt / 1.8) : Math.max(HERO.pTo, HERO.p - dt / 1.2);
    for (const n in HERO.parts) HERO.k[n] = explodeK(n, HERO.p);
    S.explode = HERO.p; moving = true;
    if (HERO.p === 1) heroOpened();
  }
  const a = 1 - Math.exp(-dt / .17);
  for (const n in HERO.parts) for (const [cur, to] of [[HERO.dim, HERO.dimTo], [HERO.sel, HERO.selTo], [HERO.lift, HERO.liftTo]]) {
    const d = to[n] - cur[n]; if (!d) continue;
    cur[n] = Math.abs(d) < 1e-3 ? to[n] : cur[n] + d * a; moving = true;
  }
  if (moving) applyHero();
  return moving;
}
function heroOpened() { const q = HERO.onOpen.splice(0); q.forEach(f => { try { f(); } catch (e) { console.warn('[hero]', e); } }); }
// run fn once the stack stands open (at once if it already does): tied to the animation itself, not to a clock
export function heroWhenOpen(fn) { if (HERO.p >= 1 && HERO.wait <= 0) fn(); else HERO.onOpen.push(fn); }
// enter the stage. animated: the closed module settles in, then opens layer by layer; otherwise it is simply open (language switch)
export function heroEnter(animated = true) {
  const v = poseOf('hero');
  setLimits(v.d * .45, v.d * 1.7);
  if (animated) {
    heroFocus(null, true); S.heroTouched = false; HERO.close = false; HERO.onOpen.length = 0;
    HERO.p = HERO.pTo = 0; HERO.wait = .55; for (const n in HERO.parts) HERO.k[n] = 0;
    applyHero();
    setPose(elevated(v.tgt, v.d * 1.14, v.az - 10, v.el + 5), v.tgt, v.fov);
    flyTo(elevated(v.tgt, v.d, v.az, v.el), v.tgt, 2200, v.fov, 0);
  } else { HERO.wait = 0; HERO.p = HERO.pTo = 1; for (const n in HERO.parts) HERO.k[n] = 1; applyHero(); heroOpened(); }
  S.explode = HERO.p; wake(3000);
}
export function explode(on) { HERO.wait = 0; HERO.pTo = on ? 1 : 0; S.explodeTo = HERO.pTo; wake(2500); }
// focus one part: it stays lit, the rest dims, and the sheets above it lift so it can be seen. null = everything back
export function heroFocus(id, snap = false) {
  const g = GROUPS[id] || null, top = id in TOP ? TOP[id] : null;
  for (const n in HERO.parts) {
    const on = !!g && g.includes(n);
    HERO.selTo[n] = on ? 1 : 0; HERO.dimTo[n] = !g || on ? 1 : stage().dim; HERO.liftTo[n] = top != null && LAYERS[n] > top ? OPEN : 0;
    if (snap) { HERO.sel[n] = HERO.selTo[n]; HERO.dim[n] = HERO.dimTo[n]; HERO.lift[n] = HERO.liftTo[n]; }
  }
  HERO.focus = g ? id : null; if (snap) applyHero(); wake(1500);
}
export const heroHighlight = id => heroFocus(id);
// camera for a part: the sheets are read from the home angle (the stack opens instead of the camera moving); the junction box and
// the cables are small and under the frame, so they get a close-up from the end of the module
function heroPose(id) {
  const H = HERO_VIEW, fov = LENS.hero;
  if (id === 'jbox') return { tgt: heroBox(id, true).getCenter(new THREE.Vector3()), d: 1.25, az: 66, el: 27, fov, close: true };
  if (id === 'cables') return { tgt: heroBox(id, true).getCenter(new THREE.Vector3()), d: 2.0, az: 48, el: 33, fov, close: true };
  return { tgt: H.tgt.clone(), d: H.d, az: H.az, el: H.el, fov, close: false };
}
// move the camera for a part. A sheet (or null) is seen from home: no move at all unless the camera is away in a close-up, or
// `force` (the label was tapped off: back to the designed view)
export function heroLook(id, ms = 1100, force = false) {
  const v = heroPose(GROUPS[id] ? id : null);
  if (!v.close && !HERO.close && !force) return;
  HERO.close = v.close;
  setLimits(v.close ? .6 : HERO_VIEW.d * .45, HERO_VIEW.d * 1.7);
  flyTo(elevated(v.tgt, v.d, v.az, v.el), v.tgt, ms, v.fov, 0);
}
// world box of a part group. settled = where it will be once the explode / focus animation has finished
export function heroBox(id, settled = false) {
  const g = GROUPS[id]; if (!g) return null;
  const out = new THREE.Box3(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  heroRoot.updateWorldMatrix(true, false);
  for (const n of g) {
    if (!HERO.box[n]) continue;
    const k = settled ? explodeK(n, HERO.pTo) : HERO.k[n], lift = settled ? HERO.liftTo[n] : HERO.lift[n], b = HERO.box[n].clone();
    out.union(b.translate(heroOffset(n, k, lift, v)).applyMatrix4(m.copy(heroRoot.matrixWorld)));
  }
  return out;
}
// where a label's leader line meets its part: sheets and the frame use the front corner of the end nearer the label column (always
// in clear view, one corner per sheet, evenly spaced up the stack); small parts use their centre. The choice only changes when the
// user orbits right round, with hysteresis so it never flaps.
const _c = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], _n = new THREE.Vector3();
export function heroAnchor(id) {
  const g = GROUPS[id]; if (!g) return new THREE.Vector3();
  const n = id === 'cables' ? 'hero.mc4.pos' : g[0], o = HERO.parts[n], b = HERO.box[n]; if (!o || !b) return new THREE.Vector3();
  if (!(id in TOP)) return o.localToWorld(new THREE.Vector3((b.min.x + b.max.x) / 2, id === 'jbox' ? b.min.y : (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2));
  const y = id === 'frame' ? b.max.y : HERO.yc[n], ix = (b.max.x - b.min.x) * .04, iz = (b.max.z - b.min.z) * .012;
  [[b.min.x + ix, b.min.z + iz], [b.max.x - ix, b.min.z + iz], [b.min.x + ix, b.max.z - iz], [b.max.x - ix, b.max.z - iz]].forEach(([x, z], i) => o.localToWorld(_c[i].set(x, y, z)));
  // score: far to the right and toward the viewer
  const sc = _c.map(v => { _n.copy(v).project(camera); return _n.x - .55 * _n.y; });
  let best = HERO.end[id]; if (best == null) best = 0;
  for (let i = 0; i < 4; i++) if (sc[i] > sc[best] + .08) best = i;
  HERO.end[id] = best;
  return _c[best].clone();
}
// width (px) kept free at the right edge for the label column: the camera frames the stack in what is left
export function heroGutter(fn) { S.gutter = fn || null; S.snapReserve = true; wake(); }
// idle motion: a slow sway about the home angle (the composition and the label column hold still, the light glides over the sheets)
export function heroSway(on) {
  if (!S.sway) S.sway = { on: false, t: 0, ramp: 0 };
  if (on && (S.heroTouched || S.mode !== 'hero')) return;                // the user has taken the camera: leave it alone
  if (on && !S.sway.on) { S.sway.t = 0; S.sway.ramp = 0; }
  S.sway.on = !!on; wake();
}
const _ref = new THREE.PerspectiveCamera();
// screen position of a world point as seen from the home angle while the sway is running (labels are laid out from this, so they
// stand still); otherwise the live camera
export function projectRef(v) {
  const w = S.sway;
  if (!(w && w.on && w.ramp > 0 && S.mode === 'hero' && !S.tween)) return project(v);
  const H = HERO_VIEW, p = v.clone().project(_ref), W = innerWidth, Hh = innerHeight;
  return { x: (p.x * .5 + .5) * W, y: (-p.y * .5 + .5) * Hh, vis: p.z > -1 && p.z < 1 && Math.abs(p.x) <= 1.05 && Math.abs(p.y) <= 1.05 };
}
function tickSway(dt) {
  const w = S.sway; if (!w || !w.on || S.mode !== 'hero' || S.tween) return false;
  const H = HERO_VIEW;
  _ref.copy(camera, false); _ref.position.copy(elevated(H.tgt, H.d, H.az, H.el)); _ref.lookAt(H.tgt); _ref.updateMatrixWorld(true);
  w.ramp = Math.min(1, w.ramp + dt / 3); w.t += dt;
  const r = w.ramp * w.ramp * (3 - 2 * w.ramp), ph = w.t * 2 * Math.PI / 18;
  camera.position.copy(elevated(H.tgt, H.d, H.az + 8 * r * Math.sin(ph), H.el + 1.2 * r * Math.sin(ph * 2 + .6)));
  controls.target.copy(H.tgt);
  return true;
}
// tests / dev: jump to the end of every running stage animation (explode, focus, camera move, view reserve, labels)
export function heroSettle() {
  if (HERO.wait > 0) { HERO.wait = 0; HERO.pTo = 1; }
  HERO.p = HERO.pTo; S.explode = HERO.p;
  for (const n in HERO.parts) { HERO.k[n] = explodeK(n, HERO.p); HERO.dim[n] = HERO.dimTo[n]; HERO.sel[n] = HERO.selTo[n]; HERO.lift[n] = HERO.liftTo[n]; }
  applyHero(); if (HERO.p === 1) heroOpened();
  const tw = S.tween; if (tw && tw.p1) { camera.position.copy(tw.p1); controls.target.copy(tw.t1); camera.fov = tw.f1; camera.updateProjectionMatrix(); S.tween = null; }
  S.snapReserve = true; S.snapLabels = 3; wake();
}
// compile every studio program and upload its textures behind the loading screen, so the first visit does not hitch
function warmHero() {
  const keep = { env: scene.environment, bg: scene.background, fog: scene.fog, hemi: hemi.intensity, exp: renderer.toneMappingExposure, sun: sunLight.visible, ball: sunBall.visible,
    site: siteRoot.visible, key: ENV.key, pos: camera.position.clone(), tgt: controls.target.clone(), fov: camera.fov, near: camera.near, far: camera.far, p: HERO.p };
  try {
    stageState('hero'); const v = poseOf('hero');
    for (const n in HERO.parts) HERO.k[n] = 1; applyHero();
    camera.position.copy(elevated(v.tgt, v.d, v.az, v.el)); camera.lookAt(v.tgt); camera.fov = v.fov; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    renderPost(performance.now(), 0);
  } catch (e) { console.warn('[hero warm-up]', e); }
  for (const n in HERO.parts) HERO.k[n] = explodeK(n, keep.p); applyHero();
  stageState('site');
  scene.environment = keep.env; scene.background = keep.bg; scene.fog = keep.fog; hemi.intensity = keep.hemi; renderer.toneMappingExposure = keep.exp;
  sunLight.visible = keep.sun; sunBall.visible = keep.ball; siteRoot.visible = keep.site; ENV.key = keep.key;
  camera.position.copy(keep.pos); controls.target.copy(keep.tgt); camera.fov = keep.fov; camera.near = keep.near; camera.far = keep.far; camera.updateProjectionMatrix(); controls.update();
}

// ---- modes: 'site' (rooftop) / 'hero' (clean stage) --------------------------------------------------------------------------------
function stageState(mode) {
  S.mode = mode;
  const hero = mode === 'hero';
  siteRoot.visible = !hero; S.heroStage.visible = hero;
  showSurround(!hero); grid.visible = false;                               // V2: real sky on the roof, dark studio for the hero
  if (hero) {
    if (!S.fogSite && scene.fog) S.fogSite = scene.fog;
    sunLight.visible = false; hemi.intensity = stage().hemi; renderer.toneMappingExposure = 1;
    scene.environment = S.studioEnv; ENV.key = '';                          // softbox studio reflections (re-picked when back on the roof)
    scene.background = HERO.bg; scene.fog = null; sunBall.visible = false;
  } else scene.fog = S.fogSite || (S.fogSite = scene.fog || new THREE.FogExp2(0xbfcad4, .0032));
  if (S.studio) { Object.values(S.studio).forEach(l => { l.visible = hero; }); S.studio.key.shadow.needsUpdate = true; }
  camera.near = hero ? .4 : .25; camera.far = hero ? 200 : 900; camera.updateProjectionMatrix();   // tighter depth range on the stage
  postProfile(hero ? 'hero' : 'site', S.dark === false);
}
export function setMode(mode) {
  const changed = S.mode !== mode;
  stageState(mode);
  if (mode !== 'hero') { if (S.sway) S.sway.on = false; if (S.sunAz != null) setSun(S.sunAz, S.sunEl, S.dni, S.dhi); }
  S.autoRotate = false; controls.autoRotate = false;
  if (changed) { S.snapReserve = true; cutIn(); }
  wake();
}
// a change of stage is a cut through black: the new stage fades in once it has really been drawn (never a half-built frame)
function cutIn() {
  if (!S.veil) { const d = S.veil = document.createElement('div'); d.style.cssText = 'position:fixed;inset:0;background:' + stage().veil + ';pointer-events:none;opacity:0'; renderer.domElement.insertAdjacentElement('afterend', d); }
  S.veil.style.transition = 'none'; S.veil.style.opacity = '1'; S.cut = 2;
  clearTimeout(S.cutT); S.cutT = setTimeout(cutDone, 600);                  // never stay dark if the loop is asleep
}
function cutDone() { S.cut = 0; clearTimeout(S.cutT); if (S.veil) { S.veil.style.transition = 'opacity .5s ease'; S.veil.style.opacity = '0'; } }

// ---- props on the glass (leaf / dropping / paper) ----------------------------------------------------------------------------------
const PROP_GEO = {}, PROP_MAT = {};
export const PROP_SIZE = { leaf: [.15, .075], dropping: [.07, .07], paper: [.36, .52] };
export function makeProp(kind) {
  const [w, h] = PROP_SIZE[kind];
  PROP_GEO[kind] = PROP_GEO[kind] || planeXZ(1, 1, kind === 'paper' ? 4 : 1, kind === 'paper' ? 4 : 1);
  PROP_MAT[kind] = PROP_MAT[kind] || new THREE.MeshStandardMaterial({ map: propTexture(kind), alphaTest: .4, roughness: kind === 'dropping' ? .5 : .8, side: THREE.DoubleSide });
  const m = new THREE.Mesh(PROP_GEO[kind], PROP_MAT[kind]); m.scale.set(kind === 'leaf' ? w * 1.0 : w, 1, kind === 'leaf' ? w * 1.0 : h);
  if (kind === 'leaf') m.scale.set(w * 1.05, 1, w * 1.05);
  m.castShadow = true; m.receiveShadow = true; m.userData.kind = kind; m.renderOrder = 4;
  return m;
}
// place a prop on module m at cell-uv (u, v), lying on the glass, rotated by rot
export function placeProp(mesh, m, u, v, rot = 0) {
  const md = MODS[m]; if (!md) return;
  const f = md.frame, p = f.O.clone().addScaledVector(f.U, u).addScaledVector(f.V, v).addScaledVector(f.N, .006);
  if (mesh.parent !== md.cells) md.cells.add(mesh);
  mesh.position.copy(p);
  // orient: local +Y = cells normal, local X along U
  const X = f.U.clone().normalize(), Y = f.N.clone(), Z = new THREE.Vector3().crossVectors(X, Y).normalize();
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  mesh.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot));
  // the cells mesh may be scaled: undo it so the prop keeps its real size
  const s = new THREE.Vector3(); md.cells.getWorldScale(s);
  mesh.userData.s0 = mesh.userData.s0 || mesh.scale.clone();
  mesh.scale.set(mesh.userData.s0.x / s.x, mesh.userData.s0.y / s.y, mesh.userData.s0.z / s.z);
  wake();
}
// screen point -> { m, u, v } on a module (or null)
export function pickModule(clientX, clientY) {
  const ray = rayFrom(clientX, clientY); let best = null;
  for (const md of MODS) {
    const mw = md.cells.matrixWorld, f = md.frame;
    const O = f.O.clone().applyMatrix4(mw), U = f.U.clone().transformDirection(mw).multiplyScalar(f.U.length() * scaleOf(md.cells)), V = f.V.clone().transformDirection(mw).multiplyScalar(f.V.length() * scaleOf(md.cells));
    const N = new THREE.Vector3().crossVectors(U, V).normalize();
    const den = ray.direction.dot(N); if (Math.abs(den) < 1e-6) continue;
    const t = O.clone().sub(ray.origin).dot(N) / den; if (t <= 0) continue;
    const P = ray.origin.clone().addScaledVector(ray.direction, t).sub(O);
    // solve P = u U + v V
    const uu = U.dot(U), uv = U.dot(V), vv = V.dot(V), pu = P.dot(U), pv = P.dot(V), det = uu * vv - uv * uv;
    const u = (pu * vv - pv * uv) / det, v = (pv * uu - pu * uv) / det;
    if (u >= -.02 && u <= 1.02 && v >= -.02 && v <= 1.02 && (!best || t < best.t)) best = { m: md.i, u: Math.min(1, Math.max(0, u)), v: Math.min(1, Math.max(0, v)), t };
  }
  return best;
}
const scaleOf = o => { const s = new THREE.Vector3(); o.getWorldScale(s); return s.x; };
export function rayFrom(cx, cy) {
  const ndc = new THREE.Vector3(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1, .5);
  camera.updateMatrixWorld();
  const p = ndc.clone().unproject(camera), o = camera.position.clone();
  return { origin: o, direction: p.sub(o).normalize() };
}
// module size of the cell area (metres) along u / v
export function moduleCellSize(m) { const md = MODS[m]; if (!md) return [MOD.w, MOD.l]; const s = scaleOf(md.cells); return [md.frame.U.length() * s, md.frame.V.length() * s]; }

// Zoom in on one thing and keep it there: the thing is the centre of every rotation and zoom, so it can never leave the picture.
// v: { at: [x, y, z], d, az, el, fov, wall } - wall = the side (degrees) a wall-mounted part faces: the view cannot swing behind the wall
const freeOrbit = () => { controls.minAzimuthAngle = -Infinity; controls.maxAzimuthAngle = Infinity; };
export function focusOn(v, ms = 1100) {
  const c = v.at.isVector3 ? v.at.clone() : new THREE.Vector3(...v.at);
  setLimits(v.d * .45, v.d * (v.d > 9 ? 1.5 : 2.2));
  flyTo(elevated(c, v.d, v.az, v.el), c, ms, v.fov || 30, 0);
  if (v.wall != null) S.tween.done = () => { controls.minAzimuthAngle = (v.wall - 62) * D2R; controls.maxAzimuthAngle = (v.wall + 62) * D2R; };
}
// ---- camera ------------------------------------------------------------------------------------------------------------------------
export function flyTo(pos, tgt, ms = 1000, fov = null, dof = 0) {
  freeOrbit();
  wake(ms + 1200); setDof(0);
  S.tween = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos.clone(), t1: tgt.clone(), f0: camera.fov, f1: fov || camera.fov, s: performance.now(), ms, dof };
}
// a cinematic move through several key poses: Catmull-Rom splines for position and target, smootherstep timing, fov eased too.
// keys: [{ pos, tgt, fov }]; the current pose is the first key.
export function flyPath(keys, ms = 10000, done = null) {
  freeOrbit();
  const P = [camera.position.clone(), ...keys.map(k => k.pos)], T = [controls.target.clone(), ...keys.map(k => k.tgt)], F = [camera.fov, ...keys.map(k => k.fov || camera.fov)];
  wake(ms + 1200); setDof(0);
  S.tween = { path: { pc: new THREE.CatmullRomCurve3(P, false, 'centripetal'), tc: new THREE.CatmullRomCurve3(T, false, 'centripetal'), F }, s: performance.now(), ms, done };
}
export const vec3 = o => new THREE.Vector3(o.x, o.y, o.z);
export function viewPose(name) { const v = poseOf(name); return v ? { pos: elevated(v.tgt, v.d, v.az, v.el), tgt: v.tgt, fov: v.fov } : null; }
export function setPose(pos, tgt, fov) { freeOrbit(); S.tween = null; camera.position.copy(pos); controls.target.copy(tgt); if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); } controls.update(); wake(); }
export function autoRotate(on) { S.autoRotate = !!on; controls.autoRotate = !!on; controls.autoRotateSpeed = .55; wake(); }
export function lockCamera(on) { S.locked = !!on; controls.enableZoom = controls.enableRotate = !S.locked; }
export function setLimits(min, max) { S.lim.min = min; S.lim.max = max; }
const anchorPos = (n, fb) => { const o = node('anchor.' + n); return o ? o.getWorldPosition(new THREE.Vector3()) : fb.clone(); };
// named camera views. az: 0 = from the south looking north, 90 = from the east.
// lens per view: wide establishing shots ~32°, close-ups 26–28° (≈ 45–50 mm full-frame), DoF only on close-ups (high tier)
const LENS = { overview: 32, wide: 34, array: 30, arrayClose: 30, arrayTop: 30, sky: 36, inverter: 27, dcdb: 27, mc4: 26, mc4S2: 26, tank: 30, hero: 30 };
export function view(name, ms = 1200) {
  const v = poseOf(name); if (!v) return;
  setLimits(Math.min(v.d * .35, v.d), Math.max(v.d * 1.8, 6));
  flyTo(elevated(v.tgt, v.d, v.az, v.el), v.tgt, ms, v.fov, 0);
}
function poseOf(name) {
  let tgt, d, az, el;
  switch (name) {
    case 'overview': tgt = anchorPos('overview', HOME.tgt); d = HOME.d; az = HOME.az; el = HOME.el; break;
    case 'wide': tgt = anchorPos('overview', HOME.tgt); d = 31; az = -32; el = 26; break;
    case 'array': tgt = anchorPos('array', new THREE.Vector3(0, .9, 0)); d = 12.5; az = 18; el = 26; break;
    case 'arrayClose': tgt = anchorPos('array', new THREE.Vector3(0, .9, 0)); d = 9.5; az = 4; el = 40; break;
    case 'arrayTop': tgt = anchorPos('array', new THREE.Vector3(0, .9, 0)); d = 10.5; az = 0; el = 52; break;
    case 'sky': tgt = new THREE.Vector3(0, 5, -2); d = 30; az = 25; el = 9; break;
    case 'inverter': tgt = anchorPos('inverter', new THREE.Vector3(-7.25, 1.5, -2.9)); d = 2.6; az = 8; el = 8; break;
    case 'dcdb': tgt = anchorPos('dcdb', new THREE.Vector3(-6.3, 1.4, -2.9)); d = 2.6; az = 14; el = 10; break;
    case 'mc4': tgt = nodeWorld('bos.mc4.S1.pos', [-5.1, .16, .55]); d = 1.5; az = -58; el = 20; break;          // from the west, under the front edge
    case 'mc4S2': tgt = nodeWorld('bos.mc4.S2.pos', [-5.1, .16, .8]); d = 1.5; az = tgt.x > 0 ? 58 : -58; el = 20; break;
    case 'tank': { const tk = node('site.tank'); tgt = tk ? new THREE.Box3().setFromObject(tk).getCenter(new THREE.Vector3()) : anchorPos('tank', new THREE.Vector3(TANK_AT.x, 2.6, TANK_AT.z)); d = 9; az = 30; el = 18; break; }
    case 'hero': tgt = HERO_VIEW.tgt.clone(); d = HERO_VIEW.d; az = HERO_VIEW.az; el = HERO_VIEW.el; return { tgt, d, az, el, fov: LENS.hero };   // the open stack, framed as designed
    default: return null;
  }
  const fov = LENS[name] || 32; d *= Math.tan(16 * D2R) / Math.tan(fov / 2 * D2R);        // same framing with the longer lens
  return { tgt, d, az, el, fov };
}
export function lookAtBox(box, ms = 1000, az = 15, el = 28, k = 1.3) {
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()), r = s.length() / 2;
  const fov = r < 1.5 ? 27 : 30, d = Math.max(.6, r / Math.sin(fov / 2 * D2R) * k * .95);
  setLimits(d * .4, d * 1.8);
  flyTo(elevated(c, d, az, el), c, ms, fov, 0);                       // no depth-of-field blur: the part and its surroundings stay sharp
}
export function cellBox(m, c, pad = .35) {
  const md = MODS[m]; if (!md) return new THREE.Box3();
  const f = md.frame, r = Math.floor(c / 6), col = c % 6;
  const p = f.O.clone().addScaledVector(f.U, (col + .5) / 6).addScaledVector(f.V, (r + .5) / 24).applyMatrix4(md.cells.matrixWorld);
  return new THREE.Box3().setFromCenterAndSize(p, new THREE.Vector3(pad, pad, pad));
}
export function moduleWorld(m) { const md = MODS[m]; if (!md) return new THREE.Vector3(); return new THREE.Box3().setFromObject(md.group).getCenter(new THREE.Vector3()); }
export function moduleBox(list) { const b = new THREE.Box3(); list.forEach(m => MODS[m] && b.union(new THREE.Box3().setFromObject(MODS[m].group))); return b; }
export function nodeWorld(name, fb = [0, 0, 0]) { const o = node(name); if (!o) return new THREE.Vector3(...fb); const b = new THREE.Box3().setFromObject(o); return b.isEmpty() ? o.getWorldPosition(new THREE.Vector3()) : b.getCenter(new THREE.Vector3()); }

// A label's dot sits ON the part: a point of its visible surface, kept in the part's own space, so it stays on that spot while the camera
// or the part moves. A new spot is chosen only when the old one turns away from the viewer or its part is hidden.
const _sr = new THREE.Raycaster(), _sv = new THREE.Vector3(), _sn = new THREE.Vector3(), _sm = new THREE.Matrix3();
const shown = o => { for (let p = o; p; p = p.parent) if (p.visible === false) return false; return true; };
const solid = o => o.isMesh && o.geometry && o.geometry.attributes.position && shown(o) && !(o.material && !Array.isArray(o.material) && (o.material.visible === false || o.material.opacity === 0));
// Turned to where its part cannot be seen, a label is behind the model: the function's .hidden says so (Labels hides pill, line and dot).
const BLOCKERS = ['site.roof', 'site.stair', 'site.tank', 'array.M01', 'array.M02', 'array.M03', 'array.M04', 'array.M05', 'array.M06', 'array.M07', 'array.M08'];
export function stickTo(objs, seed) {
  let a = null, at = -1e9;
  const world = () => a.o.localToWorld(_sv.copy(a.p));
  const facing = () => { const p = world(); _sn.copy(a.n).applyNormalMatrix(_sm.getNormalMatrix(a.o.matrixWorld)); return _sn.dot(_n.copy(camera.position).sub(p)) > 0; };
  // is something solid of the rooftop (panels, stair room, tank, roof walls) between the viewer and this point? The label's own part does not count.
  let own = [], hid = false, seen = 0, ct = -1e9; const eye = new THREE.Vector3();
  const covered = p => {
    const P = []; for (const n of BLOCKERS) { const m = node(n); if (m && shown(m)) P.push(m); }
    _sr.set(camera.position, p.clone().sub(camera.position).normalize()); _sr.far = Math.max(.1, p.distanceTo(camera.position) - .05);
    return _sr.intersectObjects(P, true).some(h => h.object.isMesh && !own.includes(h.object) && shown(h.object));
  };
  const find = s => {
    const M = []; objs().filter(Boolean).forEach(r => r.traverse(o => { if (solid(o) && !o.userData.noPick) M.push(o); })); own = M; if (!M.length) return null;
    const b = new THREE.Box3(); M.forEach(o => b.expandByObject(o)); const q = s || b.getCenter(new THREE.Vector3());
    let panel = false; for (let p = M[0]; p; p = p.parent) if (/array.?M0/.test(p.name)) panel = true;
    for (const t of [b.clampPoint(q, new THREE.Vector3()), b.getCenter(new THREE.Vector3())]) {      // the surface the viewer sees at that place
      _sr.set(camera.position, t.sub(camera.position).normalize()); _sr.far = 400;
      const h = _sr.intersectObjects(M, false)[0]; if (h && h.face && (panel || !covered(h.point))) return { o: h.object, p: h.object.worldToLocal(h.point.clone()), n: h.face.normal.clone() };
    }
    let best = null, bd = 1e9; const spots = [], v = new THREE.Vector3(), n = new THREE.Vector3(), cam = new THREE.Vector3(), per = Math.max(60, Math.floor(1200 / M.length));   // thin parts: the nearest point that faces the viewer
    for (const o of M) {
      const P = o.geometry.attributes.position, N = o.geometry.attributes.normal, st = Math.max(1, Math.floor(P.count / per)), l = o.worldToLocal(q.clone()), k = o.getWorldScale(n).x; o.worldToLocal(cam.copy(camera.position));
      let i0 = -1, d0 = 1e9;
      for (let i = 0; i < P.count; i += st) { v.fromBufferAttribute(P, i); const d = v.distanceTo(l) * k; if (d >= d0) continue; if (N) { n.fromBufferAttribute(N, i); if (n.x * (cam.x - v.x) + n.y * (cam.y - v.y) + n.z * (cam.z - v.z) <= 0) continue; } d0 = d; i0 = i; }
      if (i0 < 0) continue; const c = { d: d0, o, p: new THREE.Vector3().fromBufferAttribute(P, i0), n: N ? new THREE.Vector3().fromBufferAttribute(N, i0) : new THREE.Vector3(0, 1, 0) };
      if (d0 < bd) { bd = d0; best = c; } spots.push(c);
      if (!panel) for (let j = 1; j < 8; j++) { const i = Math.floor(P.count * j / 8); if (N) { v.fromBufferAttribute(P, i); n.fromBufferAttribute(N, i); if (n.x * (cam.x - v.x) + n.y * (cam.y - v.y) + n.z * (cam.z - v.z) <= 0) continue; } const p = new THREE.Vector3().fromBufferAttribute(P, i); spots.push({ d: p.distanceTo(l) * k, o, p, n: N ? n.clone() : new THREE.Vector3(0, 1, 0) }); }
    }
    if (best && !panel) { spots.sort((x, y) => x.d - y.d); for (const c of spots.slice(0, 10)) if (!covered(c.o.localToWorld(c.p.clone()))) return c; }
    return best;
  };
  const pos = () => {
    const ok = a && a.o.parent && shown(a.o), now = performance.now(); let turned = !ok || !facing();
    if (eye.distanceToSquared(camera.position) > 1e-6) { eye.copy(camera.position); wake(900); }        // keep drawing until the answer for this view has settled
    if (!turned && now - ct > 140) {                                      // two equal answers in a row, so a label never flickers at an edge
      ct = now; const c = covered(world().clone()); seen = c === hid ? 0 : seen + 1; if (seen >= 2) { hid = c; seen = 0; }
    }
    if ((turned || hid) && now - at > 500 && !(ok && S.tween)) {          // another spot of the part that can be seen from here, if there is one
      at = now; const f = find(seed && seed());
      if (f) { const was = a; a = f; if (!facing()) a.n.negate(); const c = covered(world().clone()); if (c && ok && !turned) a = was; hid = c; seen = 0; } else if (!ok) a = null;
    }
    pos.hidden = !!a && hid; return a ? world().clone() : seed ? seed() : null;
  };
  pos.hidden = false; return pos;
}
export const project = (v, off = 0) => {
  const p = (v.isVector3 ? v.clone() : new THREE.Vector3(...v)).project(camera), w = innerWidth, h = innerHeight;
  return { x: (p.x * .5 + .5) * w, y: (-p.y * .5 + .5) * h + off, vis: p.z > -1 && p.z < 1 && Math.abs(p.x) <= 1.05 && Math.abs(p.y) <= 1.05 };
};
export const distanceTo = v => camera.position.distanceTo(v.isVector3 ? v : new THREE.Vector3(...v));

// ---- keep the subject in the FREE area: the banner and the content card must never cover it (template logic) ---------------------
const cur = { t: 0, b: 0, l: 0, r: 0 };
const RECT = { banner: null, panel: null, side: null };
export const panelRect = () => RECT.panel;
function watchOverlays() {
  const read = () => {
    const bn = $('#banner'), pn = $('#panel');
    RECT.banner = bn && !bn.hidden ? bn.getBoundingClientRect() : null;
    RECT.panel = pn && !pn.hidden ? pn.getBoundingClientRect() : null;
    const sd = $('#side'); RECT.side = sd && !sd.hidden && sd.getClientRects().length && sd.childElementCount ? sd.getBoundingClientRect() : null;   // fixed element: offsetParent is always null
    wake();
  };
  const ro = new ResizeObserver(read), mo = new MutationObserver(read);
  ['#banner', '#panel', '#side'].forEach(s => { if (!$(s)) return; ro.observe($(s)); mo.observe($(s), { attributes: true, attributeFilter: ['hidden', 'class', 'style'], childList: s === '#side' }); $(s).addEventListener('animationend', read); });
  addEventListener('resize', read); read();
}
export const cardKind = r => {
  if (!r) return null;
  const W = innerWidth, H = innerHeight;
  if (r.width > W * .8) return r.bottom > H * .7 && r.top > H * .15 ? 'bottom' : 'top';
  if (r.left < 60 && r.right < W * .62) return 'left';
  return null;
};
function reserveTarget(bn = RECT.banner, r = RECT.panel) {
  const W = innerWidth, o = { t: 0, b: 0, l: 0, r: 0 }, kind = cardKind(r);
  if (bn && !(bn.left > W * .5 && bn.width < W * .5)) o.t = Math.max(o.t, bn.bottom + 6);
  if (kind === 'bottom') o.b = innerHeight - r.top + 6;
  else if (kind === 'top') o.t = Math.max(o.t, r.bottom + 6);
  else if (kind === 'left' && W > 560) o.l = r.right + 12;
  if (S.mode === 'hero' && S.gutter) o.r = S.gutter();                    // the label column of the studio stage
  const sd = RECT.side;                                                    // the lesson's readings column on the right
  if (sd && W > 760 && sd.left > W * .5) o.r = Math.max(o.r, W - sd.left + 12);
  return o;
}
function applyReserve(dt = 1 / 60) {
  const W = innerWidth, H = innerHeight, tg = reserveTarget(), a = S.snapReserve ? 1 : 1 - Math.exp(-dt / .085);   // = the old 0.18 per frame at 60 fps
  S.snapReserve = false;
  for (const k in cur) { if (cur[k] !== tg[k]) wake(100); cur[k] += (tg[k] - cur[k]) * a; if (Math.abs(tg[k] - cur[k]) < .5) cur[k] = tg[k]; }
  if (cur.t < .5 && cur.b < .5 && cur.l < .5 && cur.r < .5) { if (camera.view && camera.view.enabled) camera.clearViewOffset(); return; }
  const freeW = Math.max(120, W - cur.l - cur.r), freeH = Math.max(120, H - cur.t - cur.b), k = Math.max(.35, Math.min(1, freeW / W / .75, freeH / H));
  const cx = cur.l + freeW / 2, cy = cur.t + freeH / 2, fw = W * k, fh = H * k;
  camera.setViewOffset(fw, fh, fw / 2 - cx, fh / 2 - cy, W, H);
}
function resize() { wake(); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); resizePost(); }

// ---- theme ------------------------------------------------------------------------------------------------------------------------
export function setTheme(dark) {
  S.dark = dark; if (!grid) return; heroTheme();
  const c = new THREE.Color(dark ? 0x2f4fa8 : 0xd8cc98), col = grid.geometry.attributes.color;
  for (let i = 0; i < col.count; i++) col.setXYZ(i, c.r, c.g, c.b);
  col.needsUpdate = true; grid.material.opacity = dark ? .42 : .55;
  wake();
}

// ---- frame loop --------------------------------------------------------------------------------------------------------------------
export const onFrame = { fn: null, fns: new Set() };
let lastTick = 0;
function tick() {
  const T = clock.getElapsedTime(), tw = S.tween, now = performance.now();
  const dt = Math.min(S.dtMax || .05, lastTick ? Math.max(0, now - lastTick) / 1000 : 1 / 60); lastTick = now;   // seconds since the last frame (a long stall never makes a jump)
  if (DPR.pending) { DPR.cur = DPR.pending; DPR.pending = 0; renderer.setPixelRatio(DPR.cur); renderer.setSize(innerWidth, innerHeight, false); resizePost(); }   // resize, then draw in the same frame: never a blank one
  if (tw) {
    const raw = Math.min(1, (now - tw.s) / tw.ms);
    if (tw.path) {                                                  // smootherstep along the splines
      const k = raw * raw * raw * (raw * (raw * 6 - 15) + 10), F = tw.path.F, fi = k * (F.length - 1), i0 = Math.min(F.length - 2, Math.floor(fi));
      camera.position.copy(tw.path.pc.getPoint(k)); controls.target.copy(tw.path.tc.getPoint(k));
      const f = F[i0] + (F[i0 + 1] - F[i0]) * (fi - i0); if (Math.abs(camera.fov - f) > 1e-3) { camera.fov = f; camera.updateProjectionMatrix(); }
    } else {
      const k = raw * raw * (3 - 2 * raw);
      camera.position.lerpVectors(tw.p0, tw.p1, k); controls.target.lerpVectors(tw.t0, tw.t1, k);
      if (tw.f1 !== tw.f0) { camera.fov = tw.f0 + (tw.f1 - tw.f0) * k; camera.updateProjectionMatrix(); }
    }
    if (raw >= 1) { S.tween = null; if (tw.dof) setDof(tw.dof); if (tw.done) tw.done(); }
  }
  controls.minDistance = tw ? 0 : S.lim.min; controls.maxDistance = tw ? 1e4 : S.lim.max;
  let anim = false;
  if (S.mode === 'hero') { if (tickHero(dt)) anim = true; if (tickSway(dt)) anim = true; }
  const busy = tw || anim || now < awakeUntil || S.pulse || S.autoRotate;
  if (!busy) { DPR.last = 0; return; }
  if (S.pulse) MODS.forEach(m => { m.mat.userData.ov.uTime.value = T; });
  applyReserve(dt); controls.update();
  if (POST.passes.dof && POST.passes.dof.enabled) POST.passes.dof.uniforms.focus.value = camera.position.distanceTo(controls.target);
  renderPost(now, T);
  if (S.cut && --S.cut === 0) cutDone();
  onFrame.fn && onFrame.fn(); onFrame.fns.forEach(f => f());
  if (S.snapLabels) S.snapLabels--;
  adapt(now);
}
function adapt(now) {
  if (DPR.last) { DPR.sum += now - DPR.last; DPR.n++; }
  DPR.last = now;
  if (DPR.n < 60) return;
  const avg = DPR.sum / DPR.n; DPR.n = DPR.sum = 0;
  if (avg > 45 && DPR.cur > 1 && POST.tier === 'low') DPR.pending = Math.max(1, DPR.cur - .25);          // applied at the start of the next frame
}
export const screenTexture = () => S.screen;
