// Environment (V2): image-based lighting + sky, baked indirect lightmaps, backdrop plates, horizon haze.
//  - HDRI: assets/hdri/<name>_rgbe.png (Radiance RGBE in a PNG: RGB = mantissa, A = exponent + 128) + <name>.json. Decoded on the GPU
//    (no canvas premultiply loss) into a half-float equirect, rotated so the HDRI's sun sits at the live sun azimuth, then PMREM.
//    Nearest preset (morning / noon / golden) by sun position. Missing -> a physical Preetham sky (three/addons Sky) as stand-in.
//  - Lightmaps: assets/lightmaps/index.json {preset: {node: file}}; UV1; the two nearest presets are cross-faded in the shader.
//  - Plates: assets/plates/index.json (or stand-in skyline) on a cylinder r = 120 m, seams and top faded; exp2 haze + horizon band.
// Everything degrades gracefully: a missing file only means the stand-in (or nothing) is used.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

const D2R = Math.PI / 180;
export const PRESETS = { morning: { az: 100, el: 25 }, noon: { az: 180, el: 65 }, golden: { az: 255, el: 12 } };
export const ENV = { hdri: {}, lm: null, lmMats: [], plates: null, haze: null, sky: null, key: '', bg: null, ready: false };
let R, SC, pmrem;
const sunDir = (az, el) => new THREE.Vector3(Math.cos(el * D2R) * Math.sin(az * D2R), Math.sin(el * D2R), -Math.cos(el * D2R) * Math.cos(az * D2R));
// assets/env/assets.json (A4) says which optional inputs exist: {"hdri":true,"plates":true,"lightmaps":true,"intro":true}.
// Nothing that is not listed is ever requested, so a missing input never shows a 404 in the console.
let FLAGS = null;
async function flags() {
  if (FLAGS) return FLAGS;
  try { const r = await fetch('assets/env/assets.json', { cache: 'no-cache' }); FLAGS = r.ok ? await r.json() : {}; } catch (e) { FLAGS = {}; }
  return FLAGS;
}
export async function optionalJSON(flag, path) { const f = await flags(); return f[flag] ? getJSON(path) : null; }
const getJSON = async p => { try { const r = await fetch(p, { cache: 'no-cache' }); if (!r.ok) return null; return await r.json(); } catch (e) { return null; } };
const quiet = async p => { try { const r = await fetch(p, { method: 'HEAD', cache: 'no-cache' }); return r.ok; } catch (e) { return false; } };

export async function initEnv(renderer, scene) {
  R = renderer; SC = scene; pmrem = new THREE.PMREMGenerator(R);
  await Promise.all([loadHDRIs(), loadLightmapIndex(), buildPlates()]);
  ENV.ready = true;
}

// ---- HDRI -------------------------------------------------------------------------------------------------------------------------
async function loadHDRIs() {
  const idx = await optionalJSON('hdri', 'assets/hdri/index.json');
  const names = {};
  if (idx && !Array.isArray(idx)) for (const p in PRESETS) { const v = idx[p] || (idx.presets && idx.presets[p]); if (v) names[p] = typeof v === 'string' ? v : v.name; }
  if (Array.isArray(idx)) idx.forEach(e => { if (e && e.preset) names[e.preset] = e.name || e.file; });
  if (!idx) return;                                                   // no index -> stand-in sky (one probe only: no 404 noise)
  await Promise.all(Object.entries(names).map(async ([preset, name]) => {
    name = String(name).replace(/(_rgbe)?\.png$/, '').replace(/\.json$/, '');
    const meta = (await getJSON('assets/hdri/' + name + '.json')) || {};
    const hi = (await import('./post.js')).POST.tier === 'high', files = meta.files || {};
    const png = 'assets/hdri/' + ((hi ? files['2k'] : files['1k']) || files['1k'] || files['2k'] || name + '_rgbe.png');
    try {
      const res = await fetch(png); if (!res.ok) return; const blob = await res.blob();
      const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const tex = new THREE.Texture(bmp); tex.flipY = true; tex.premultiplyAlpha = false; tex.colorSpace = THREE.NoColorSpace;
      tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
      const exposure = +(meta.exposure ?? meta.intensity ?? meta.scale ?? meta.multiplier ?? 1) || 1;
      let sunU = meta.sunU ?? meta.sun_u ?? (meta.sunAzimuthU != null ? meta.sunAzimuthU : null);
      if (sunU == null) sunU = findSunU(bmp);
      ENV.hdri[preset] = { name, tex, w: bmp.width, h: bmp.height, exposure, sunU, meta };
    } catch (e) { console.warn('[env] HDRI ' + name + ' failed', e); }
  }));
}
// brightest column of the RGBE image (where the sun is) -> u (0..1)
function findSunU(bmp) {
  const w = 256, h = 128, c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data; let best = -1, bu = .5;
  for (let j = 0; j < h / 2; j++) for (let i = 0; i < w; i++) { const k = (j * w + i) * 4, e = d[k + 3]; if (!e) continue; const L = (d[k] + d[k + 1] + d[k + 2]) * Math.pow(2, e - 136); if (L > best) { best = L; bu = (i + .5) / w; } }
  return bu;
}
// GPU decode RGBE -> half float equirect, rotated so that u = sunU lands at the given azimuth
const decodeMat = new THREE.ShaderMaterial({
  uniforms: { tRGBE: { value: null }, uShift: { value: 0 }, uExposure: { value: 1 }, uClip: { value: 24 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D tRGBE; uniform float uShift, uExposure, uClip; varying vec2 vUv;
    void main(){ vec4 t = texture2D(tRGBE, vec2(fract(vUv.x + uShift), vUv.y)); float e = t.a * 255.0;
      vec3 c = e > 0.5 ? t.rgb * 255.0 * exp2(e - 136.0) : vec3(0.0); c *= uExposure;
      // the sun itself is the live directional light (with shadows): clip the HDRI's sun peak so it is not counted twice
      float m = max(c.r, max(c.g, c.b)); c *= m > uClip ? uClip / m : 1.0; gl_FragColor = vec4(c, 1.0); }`,
  depthTest: false, depthWrite: false
});
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), decodeMat), qScene = new THREE.Scene(), qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
qScene.add(quad); quad.frustumCulled = false;
function decode(h, sunAz) {
  // three's equirect: u = 0.5 + atan(dir.z, dir.x) / 2pi. A world azimuth az (from north, clockwise; +X east, -Z north) -> u:
  const d = sunDir(sunAz, 0), u = .5 + Math.atan2(d.z, d.x) / (2 * Math.PI);
  const rt = new THREE.WebGLRenderTarget(h.w, h.h, { type: THREE.HalfFloatType, depthBuffer: false });
  decodeMat.uniforms.tRGBE.value = h.tex; decodeMat.uniforms.uShift.value = h.sunU - u; decodeMat.uniforms.uExposure.value = h.exposure;
  const prev = R.getRenderTarget(); R.setRenderTarget(rt); R.render(qScene, qCam); R.setRenderTarget(prev);
  rt.texture.mapping = THREE.EquirectangularReflectionMapping; rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
  return rt;
}
// stand-in sky (Preetham) rendered into a cube -> PMREM
let skyScene = null, sky = null;
export let SKY_SCALE = +(new URLSearchParams(location.search).get('sky') || .22);
function skyEnv(az, el) {
  if (!skyScene) {
    skyScene = new THREE.Scene(); sky = new Sky(); sky.scale.setScalar(1000); skyScene.add(sky);
    // Preetham's sky is in "exposure 0.5" units: scale it to the same radiometric range as the sun light (intensity ~3)
    sky.material.uniforms.skyScale = { value: SKY_SCALE };
    sky.material.fragmentShader = sky.material.fragmentShader.replace('uniform vec3 up;', 'uniform vec3 up;\nuniform float skyScale;').replace('gl_FragColor = vec4( retColor, 1.0 );', 'gl_FragColor = vec4( retColor * skyScale, 1.0 );')
      .replace('L0 += ( vSunE * 19000.0 * Fex ) * sundisk;', 'L0 += vec3(0.0) * sundisk;');               // no sun disc: the live directional light is the sun
    const g = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x6b6458 })); g.position.y = -20; skyScene.add(g); }
  const u = sky.material.uniforms; u.turbidity.value = 4.5; u.rayleigh.value = 1.6; u.mieCoefficient.value = .006; u.mieDirectionalG.value = .82;
  u.sunPosition.value.copy(sunDir(az, Math.max(el, -2)));
  return pmrem.fromScene(skyScene, 0, .1, 1500);
}
// pick the env for the live sun; rebuilds only when the preset / sun moved enough
const nearest = (az, el) => Object.keys(PRESETS).map(p => [p, sunDir(PRESETS[p].az, PRESETS[p].el).angleTo(sunDir(az, el))]).sort((a, b) => a[1] - b[1]);
let curEnv = null, curBg = null;
export function updateEnv(az, el, siteMode) {
  if (!R) return;
  const near = nearest(az, el), haveHdri = Object.keys(ENV.hdri).length > 0;
  const preset = haveHdri ? (near.find(([p]) => ENV.hdri[p]) || [])[0] : null;
  const key = (preset || 'sky') + ':' + Math.round(az / 8) + ':' + Math.round(el / 4) + ':' + siteMode;
  if (key !== ENV.key) {
    ENV.key = key;
    if (curEnv) curEnv.dispose(); if (curBg) curBg.dispose(); curBg = null;
    if (preset) {
      const rt = decode(ENV.hdri[preset], az); curEnv = pmrem.fromEquirectangular(rt.texture); curBg = rt;
      SC.environment = curEnv.texture; ENV.bgTex = rt.texture;
    } else { curEnv = skyEnv(az, el); SC.environment = curEnv.texture; ENV.bgTex = curEnv.texture; }
    ENV.preset = preset;
    // aerial haze colour follows the sky: warm-dusty at golden hour, neutral blue-grey at noon
    const hz = new THREE.Color(0xdcbf98).lerp(new THREE.Color(0xbfcad4), Math.max(0, Math.min(1, (el - 4) / 30)));   // amber dust low, blue-grey high
    if (SC.fog) SC.fog.color.copy(hz);
    if (ENV.haze) ENV.haze.material.uniforms.color.value.copy(hz);
    if (ENV.plates) ENV.plates.children.forEach(m => { if (m.userData.plate) m.material.uniforms.fogColor.value.copy(hz); });
  }
  // site mode: the sky itself is the background (photoreal); the hero stage keeps the navy design background
  if (siteMode && ENV.bgTex) { SC.background = ENV.bgTex; SC.backgroundBlurriness = ENV.preset ? 0 : .02; SC.backgroundIntensity = 1; }
  // lightmap + plate cross-fade between the two nearest presets
  if (ENV.lm) setLightmapMix(az, el);
  setPlateMix(near);
}
export const hasHdri = () => Object.keys(ENV.hdri).length > 0;

// ---- lightmaps ----------------------------------------------------------------------------------------------------------------------
async function loadLightmapIndex() { ENV.lmIndex = await optionalJSON('lightmaps', 'assets/lightmaps/index.json'); }
// find(name) -> object3D (scene.js node lookup). Assign per-mesh cloned materials with two lightmaps + mix.
export async function applyLightmaps(find) {
  const idx = ENV.lmIndex; if (!idx) return false;
  const presets = Object.keys(idx).filter(p => PRESETS[p]); if (!presets.length) return false;
  // A3's encoding (assets/lightmaps/meta.json): webp sRGB of L/scale, L = Cycles diffuse INDIRECT (no direct, no albedo), outgoing = albedo·L
  const meta = (await getJSON('assets/lightmaps/meta.json')) || {};
  ENV.lmScale = +(meta.scale ?? 2); ENV.lmSun = +(meta.sun_strength_blender ?? 4.6);
  const loader = new THREE.TextureLoader(), cache = {};
  const tex = f => cache[f] || (cache[f] = new Promise(res => loader.load('assets/lightmaps/' + f, t => { t.flipY = false; t.channel = 1; t.colorSpace = THREE.SRGBColorSpace; res(t); }, undefined, () => res(null))));
  const scale = +(new URLSearchParams(location.search).get('lm') || .6);      // ×0.6: the sky IBL already adds the open-sky term (?lm= to tune)
  const nodes = new Set(); presets.forEach(p => Object.keys(idx[p]).forEach(n => nodes.add(n)));
  ENV.lm = { presets, scale, mats: [] };
  for (const n of nodes) {
    const o = find(n); if (!o) continue;
    const maps = {}; for (const p of presets) if (idx[p][n]) maps[p] = await tex(idx[p][n]);
    if (!Object.values(maps).some(Boolean)) continue;
    o.traverse(m => {
      if (!m.isMesh || !m.geometry.attributes.uv1 || !m.material || !m.material.isMeshStandardMaterial) return;
      const mat = m.material.clone(); m.material = mat;
      const first = Object.values(maps).find(Boolean);
      // three: diffuse = irradiance · albedo/π, so irradiance = π · scale · decoded texel (sun-strength ratio applied live, see setLightmapSun);
      // the sky IBL stays at full strength: in Cycles the sky is DIRECT light, the lightmap holds only the bounce
      mat.lightMap = first; mat.lightMapIntensity = scale * Math.PI * ENV.lmScale; mat.userData.lmBase = mat.lightMapIntensity;
      mat.userData.lm = { maps, A: { value: first }, B: { value: first }, mix: { value: 0 } };
      mat.onBeforeCompile = sh => {
        sh.uniforms.lightMap2 = mat.userData.lm.B; sh.uniforms.lmMix = mat.userData.lm.mix; sh.uniforms.lightMap = mat.userData.lm.A;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D lightMap2; uniform float lmMix;')
          .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace('vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );',
            'vec4 lightMapTexel = mix( texture2D( lightMap, vLightMapUv ), texture2D( lightMap2, vLightMapUv ), lmMix );'));
      };
      mat.customProgramCacheKey = () => 'pv-lm2';
      ENV.lm.mats.push(mat);
    });
  }
  return ENV.lm.mats.length > 0;
}
export function setLightmapSun(sunIntensity) {
  if (!ENV.lm) return; const k = Math.max(0, sunIntensity) / ENV.lmSun;
  ENV.lm.mats.forEach(m => { m.lightMapIntensity = m.userData.lmBase * k; });
}
function setLightmapMix(az, el) {
  const near = nearest(az, el).filter(([p]) => ENV.lm.presets.includes(p));
  if (!near.length) return;
  const [a, da] = near[0], [b, db] = near[1] || near[0];
  const mix = a === b ? 0 : da / Math.max(1e-4, da + db);
  ENV.lm.mats.forEach(m => { const L = m.userData.lm, A = L.maps[a] || L.A.value, B = L.maps[b] || A; L.A.value = A; L.B.value = B; L.mix.value = mix; m.lightMap = A; });
}

// ---- plates + haze ------------------------------------------------------------------------------------------------------------------
const PLATE_R = 120;
async function buildPlates() {
  const g = new THREE.Group(); g.name = 'env.plates';
  const idx = await optionalJSON('plates', 'assets/plates/index.json');
  let list = [];
  if (idx) { const arr = Array.isArray(idx) ? idx : (idx.plates || []); list = arr.map(e => typeof e === 'string' ? { file: e } : e).filter(e => e.file); }
  const N = list.length || 4;
  const imgs = list.length ? await Promise.all(list.map(e => new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = 'assets/plates/' + e.file; }))) : [];
  for (let k = 0; k < N; k++) {
    const e = list[k] || {}, im = imgs[k];
    // index entry: az = CENTRE azimuth (deg), span (deg); bottom / vspan in radians when |x| < 2, else degrees; flipX; preset
    const ang = v => v == null ? null : Math.abs(v) < 2 ? v * 180 / Math.PI : v;
    const span = (e.span ?? 360 / N) + 8, az0 = (e.az ?? (k * 360 / N)) - span / 2;   // 4° overlap each side for the seam fade
    let tex, aspect;
    if (im) { tex = new THREE.Texture(im); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true; aspect = im.width / im.height; }
    else { const c = skylineCanvas(k); tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; aspect = c.width / c.height; }
    const vSpan = ang(e.vspan) ?? (span - 8) / aspect, bottom = ang(e.bottom) ?? -7;
    const m = arcMesh(az0, span, bottom, vSpan, tex, !!e.flipX); m.userData.preset = e.preset || null; g.add(m);
  }
  // horizon haze band (in front of the plates) + exp2 fog for depth
  g.add(hazeBand());
  ENV.plates = g; g.visible = false; SC.add(g);
}
function arcMesh(az0, span, el0, vSpan, tex, flipX = false) {
  const seg = 48, pos = [], uv = [], idx = [];
  const y0 = Math.tan(el0 * D2R) * PLATE_R, y1 = Math.tan(Math.min(70, el0 + vSpan) * D2R) * PLATE_R;
  for (let j = 0; j <= 1; j++) for (let i = 0; i <= seg; i++) {
    const a = (az0 + span * i / seg) * D2R, d = sunDir((az0 + span * i / seg), 0);
    pos.push(d.x * PLATE_R, j ? y1 : y0, d.z * PLATE_R); uv.push(i / seg, j); void a;
  }
  for (let i = 0; i < seg; i++) { const a = i, b = i + seg + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, fogColor: { value: new THREE.Color(0xbfcad4) }, haze: { value: .26 }, flipX: { value: flipX ? 1 : 0 }, weight: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform vec3 fogColor; uniform float haze, flipX, weight; varying vec2 vUv;
      void main(){ vec4 c = texture2D(map, vec2(flipX > 0.5 ? 1.0 - vUv.x : vUv.x, vUv.y));
        float side = smoothstep(0.0, 0.045, vUv.x) * smoothstep(1.0, 0.955, vUv.x);      // seams
        float top = 1.0 - smoothstep(0.55, 0.95, vUv.y);                                 // the plate's own sky fades into the HDRI sky
        vec3 col = mix(c.rgb, fogColor, haze * (1.0 - vUv.y * 0.6));                     // aerial perspective
        gl_FragColor = vec4(col, c.a * side * top * weight);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false
  });
  const m = new THREE.Mesh(geo, mat); m.renderOrder = -2; m.frustumCulled = false; m.userData.plate = true; return m;
}
function hazeBand() {
  const seg = 96, pos = [], uv = [], idx = [], r = PLATE_R * .92;
  const ys = [-.1, 0, .06, .16].map(t => Math.tan(t * 90 * D2R / 9) * r);              // -1°, 0°, ~0.6°.. as a soft band
  const rows = [[-14, 1], [0, .85], [6, .35], [16, 0]];
  rows.forEach(([el, a], j) => { for (let i = 0; i <= seg; i++) { const d = sunDir(i / seg * 360, 0); pos.push(d.x * r, Math.tan(el * D2R) * r, d.z * r); uv.push(i / seg, a); } });
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  void ys;
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(0xc3ccd4) }, strength: { value: .35 } },
    vertexShader: 'varying float vA; void main(){ vA = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 color; uniform float strength; varying float vA; void main(){ gl_FragColor = vec4(color, vA * strength);\n#include <colorspace_fragment>\n}',
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false
  });
  const m = new THREE.Mesh(geo, mat); m.renderOrder = -1; m.frustumCulled = false; ENV.haze = m; return m;
}
// stand-in plate: a hazy distant Gujarat skyline (low concrete blocks, water tanks, a few towers), transparent sky
function skylineCanvas(seed) {
  const W = 2048, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  let s = 1234 + seed * 777; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const layers = [[.30, '#9aa5ad', 60, 160], [.18, '#8a949b', 40, 110], [.08, '#79838a', 26, 80]];      // far -> near
  layers.forEach(([base, col, wMin, hMax], li) => {
    let px = 0; x.fillStyle = col;
    while (px < W) {
      const w = wMin + rnd() * wMin * 2.2, h = H * base + rnd() * hMax * (li === 0 && rnd() < .08 ? 2.6 : 1);
      x.fillRect(px, H - h, w, h);
      if (rnd() < .5) x.fillRect(px + w * (.2 + rnd() * .5), H - h - 12, 14, 12);                 // rooftop water tank
      if (rnd() < .3) { x.fillRect(px + 4, H - h - 4, w - 8, 4); }                                     // parapet lip
      // windows (barely visible at this distance)
      x.globalAlpha = .18; for (let yy = H - h + 10; yy < H - 8; yy += 14) for (let xx = px + 6; xx < px + w - 6; xx += 12) if (rnd() < .7) x.fillRect(xx, yy, 5, 6);
      x.globalAlpha = 1; x.fillStyle = col; px += w + rnd() * 6;
    }
  });
  return c;
}
function setPlateMix(near) {
  if (!ENV.plates) return;
  const plates = ENV.plates.children.filter(m => m.userData.plate), have = new Set(plates.map(m => m.userData.preset).filter(Boolean));
  if (have.size < 2) { plates.forEach(m => { m.material.uniforms.weight.value = 1; }); return; }     // one set (or no presets): always shown
  const n = near.filter(([p]) => have.has(p)), [a, da] = n[0], [b, db] = n[1] || n[0], w = a === b ? 0 : da / Math.max(1e-4, da + db);
  plates.forEach(m => { const p = m.userData.preset; m.material.uniforms.weight.value = !p ? 1 : p === a ? 1 - w : p === b ? w : 0; });
}
export function showSurround(on) { if (ENV.plates) ENV.plates.visible = on; }
