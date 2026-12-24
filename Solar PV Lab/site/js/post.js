// Post-processing chain (V2): Render (linear HDR) -> GTAO -> bloom (high threshold, glints only) -> Output (ACES + sRGB)
//   -> LUT grade (assets/env/lut_natural.png, 32^3 strip, display-referred) -> SMAA -> DoF (close-ups, high) -> vignette + fine grain.
// Tiers:  high = everything · medium = half-res AO + LUT + SMAA + vignette/grain · low = LUT only (MSAA render target).
// Auto: high on fine-pointer devices, medium on touch; one tier down when frames average > 28 ms over 90 frames. ?q=high|medium|low.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';

// The studio stage ("Inside a module") is a stack of very thin sheets: post-AA alone lets their edges crawl when the camera moves.
// This pass renders the scene into its own multisampled HDR target and hands the resolved image to the chain (hero profile only).
class MSAAScenePass extends Pass {
  constructor(scene, camera, samples, scale = 1) {
    super(); this.scene = scene; this.camera = camera; this.needsSwap = false; this.scale = scale;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples });
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null }, opacity: { value: 1 } },
      vertexShader: CopyShader.vertexShader, fragmentShader: CopyShader.fragmentShader, depthTest: false, depthWrite: false }));
  }
  setSize(w, h) { this.rt.setSize(Math.round(w * this.scale), Math.round(h * this.scale)); }      // scale 2: every pixel is the mean of 2x2 rendered ones
  render(renderer, writeBuffer, readBuffer) {
    renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(this.scene, this.camera);
    this.quad.material.uniforms.tDiffuse.value = this.rt.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer); this.quad.render(renderer);
  }
  dispose() { this.rt.dispose(); this.quad.dispose(); }
}

const TIERS = ['low', 'medium', 'high'];
export const POST = { tier: 'high', forced: false, composer: null, passes: {}, ft: { n: 0, sum: 0, last: 0 }, dof: null, lutOK: false, enabled: true };

const LUT_SHADER = {
  uniforms: { tDiffuse: { value: null }, tLut: { value: null }, amount: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform sampler2D tLut; uniform float amount; varying vec2 vUv;
    vec3 lut(vec3 c){ c = clamp(c, 0.0, 1.0); float N = 32.0; float b = c.b * (N - 1.0); float b0 = floor(b), b1 = min(b0 + 1.0, N - 1.0);
      vec2 rg = vec2(c.r * (N - 1.0) + 0.5, c.g * (N - 1.0) + 0.5);
      vec3 a = texture2D(tLut, vec2((b0 * N + rg.x) / (N * N), rg.y / N)).rgb, d = texture2D(tLut, vec2((b1 * N + rg.x) / (N * N), rg.y / N)).rgb;
      return mix(a, d, b - b0); }
    void main(){ vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = vec4(mix(c.rgb, lut(c.rgb), amount), c.a); }`
};
const FINISH_SHADER = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, vig: { value: .22 }, grain: { value: .028 }, res: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, vig, grain; uniform vec2 res; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      vec2 q = vUv - 0.5; q.x *= res.x / res.y; float v = smoothstep(0.95, 0.25, length(q)); c.rgb *= mix(1.0 - vig, 1.0, v);
      float n = h(vUv * res + fract(uTime) * 91.7) - 0.5; float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb += n * grain * (1.0 - l * 0.6);                                   // fine luminance grain, less in highlights
      c.rgb += (h(gl_FragCoord.xy) + h(gl_FragCoord.xy + 17.31) - 1.0) / 255.0;  // fixed 1-LSB dither: dark gradients never band, nothing moves
      gl_FragColor = c; }`
};

let R = null, SC = null, CAM = null;
export function initPost(renderer, scene, camera) {
  R = renderer; SC = scene; CAM = camera;
  const q = new URLSearchParams(location.search).get('q');
  if (TIERS.includes(q)) { POST.tier = q; POST.forced = true; }
  else POST.tier = matchMedia('(pointer: coarse)').matches ? 'medium' : 'high';
  // the LUT strip (missing -> the pass is simply skipped)
  const img = new Image();
  img.onload = () => {
    const t = new THREE.Texture(img); t.flipY = false; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
    POST.lut = t; POST.lutOK = true; build();
  };
  img.onerror = () => { POST.lutOK = false; };
  img.src = 'assets/env/lut_natural.png';
  build();
}
export const setTier = (t, forced = false) => { if (!TIERS.includes(t) || (POST.tier === t && POST.composer)) return; POST.tier = t; if (forced) POST.forced = true; build(); };
export const tier = () => POST.tier;

function build() {
  if (!R) return;
  if (POST.composer) { POST.composer.renderTarget1.dispose(); POST.composer.renderTarget2.dispose(); Object.values(POST.passes).forEach(p => p && p.dispose && p.dispose()); }
  const w = innerWidth, h = innerHeight, pr = R.getPixelRatio(), t = POST.tier;
  const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: t === 'low' ? 2 : 0 });
  const C = POST.composer = new EffectComposer(R, rt);
  C.setPixelRatio(pr); C.setSize(w, h);
  const P = POST.passes = {};
  P.render = new RenderPass(SC, CAM); C.addPass(P.render);
  // hero profile (low: the chain target is already 2x MSAA). Dense screens: 4x MSAA. Where a CSS pixel is one device pixel the
  // stage is also drawn at twice the size and averaged down, so hairline edges and glints stay continuous lines instead of dots
  if (t !== 'low') { const ss = pr < 1.5 && t === 'high' ? 2 : 1; P.msaa = new MSAAScenePass(SC, CAM, ss > 1 ? 2 : 4, ss); P.msaa.enabled = false; C.addPass(P.msaa); }
  if (t !== 'low') {
    P.ao = new GTAOPass(SC, CAM, w, h);
    if (t === 'medium') { const ss = P.ao.setSize.bind(P.ao); P.ao.setSize = (a, b) => ss(Math.max(2, a >> 1), Math.max(2, b >> 1)); P.ao.setSize(w * pr, h * pr); }
    P.ao.updateGtaoMaterial({ radius: .45, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: t === 'high' ? 16 : 8, distanceFallOff: 1, screenSpaceRadius: false });
    P.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: t === 'high' ? 8 : 4, rings: 2, samples: t === 'high' ? 16 : 8 });
    P.ao.blendIntensity = .6;                                   // contact shadows only: roof / stair / tank carry baked AO
    C.addPass(P.ao);
  }
  if (t === 'high') { P.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), .28, .55, 1.15); C.addPass(P.bloom); }
  P.output = new OutputPass(); C.addPass(P.output);
  if (POST.lutOK) { P.lut = new ShaderPass(LUT_SHADER); P.lut.uniforms.tLut.value = POST.lut; C.addPass(P.lut); }
  if (t !== 'low') { P.smaa = new SMAAPass(w * pr, h * pr); C.addPass(P.smaa); }
  if (t === 'high') { P.dof = new BokehPass(SC, CAM, { focus: 5, aperture: .0035, maxblur: .006 }); P.dof.enabled = false; C.addPass(P.dof); }
  if (t !== 'low') { P.finish = new ShaderPass(FINISH_SHADER); P.finish.uniforms.res.value.set(w, h); C.addPass(P.finish); }
  applyMode();
  POST.ft = { n: 0, sum: 0, last: 0 };
}
// thermal camera view: no grade / AO / bloom / DoF on the false colours
let thermal = false, dofFocus = 0, profile = 'site', lightStage = false;
export function postThermal(on) { thermal = !!on; applyMode(); }
export function setDof(focus) { dofFocus = focus || 0; applyMode(); }
// 'site' = the rooftop (full chain) · 'hero' = the studio stage: multisampled scene, no screen-space AO (it halos between the sheets),
// no depth of field (it pops on and off and smears thin edges), no moving grain (it flickers on a dark stage), softer bloom
export function postProfile(p, light = false) { profile = p === 'hero' ? 'hero' : 'site'; lightStage = light && profile === 'hero'; applyMode(); }   // light stage: no dark corners
function applyMode() {
  const P = POST.passes, hero = profile === 'hero';
  if (P.msaa) { P.msaa.enabled = hero; P.render.enabled = !hero; }
  if (P.ao) P.ao.enabled = !thermal && !hero;
  if (P.bloom) { P.bloom.enabled = !thermal; P.bloom.strength = hero ? .16 : .28; P.bloom.threshold = hero ? 1.05 : 1.15; }
  if (P.lut) P.lut.enabled = !thermal;
  if (P.dof) { P.dof.enabled = !thermal && !hero && dofFocus > 0; if (dofFocus > 0) P.dof.uniforms.focus.value = dofFocus; }
  if (P.finish) { P.finish.uniforms.grain.value = hero ? 0 : .028; P.finish.uniforms.vig.value = lightStage ? 0 : .22; }
  if (P.smaa) P.smaa.enabled = !hero;                        // the stage is multisampled; morphological AA on top makes thin lines shimmer
}
export function resizePost() {
  if (!POST.composer) return;
  const w = innerWidth, h = innerHeight; POST.composer.setPixelRatio(R.getPixelRatio()); POST.composer.setSize(w, h);
  if (POST.passes.finish) POST.passes.finish.uniforms.res.value.set(w, h);
}
// render one frame through the chain; frame-time watchdog drops a tier when the GPU cannot keep up
export function renderPost(now, T) {
  if (!POST.composer || !POST.enabled) { R.render(SC, CAM); return; }
  if (POST.passes.finish) POST.passes.finish.uniforms.uTime.value = T;
  POST.composer.render();
  const f = POST.ft;
  if (f.last && now - f.last < 250) { f.sum += now - f.last; f.n++; }
  f.last = now;
  if (f.n >= 90) {
    const avg = f.sum / f.n; f.n = f.sum = 0;
    if (avg > 28 && !POST.forced) { const i = TIERS.indexOf(POST.tier); if (i > 0) { console.info('[post] ' + avg.toFixed(1) + ' ms/frame -> tier ' + TIERS[i - 1]); setTier(TIERS[i - 1]); } }
  }
}
export const resetFrameClock = () => { POST.ft.last = 0; };
