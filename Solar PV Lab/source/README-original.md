# Solar PV Lab — Installation & Troubleshooting (HTML + CSS + JS) — en · gu (+ hi · mr · tl · od · te fall back to English)

A browser 3D simulation for ITI students: a grid-tied rooftop PV plant on an ITI roof in Ahmedabad (23.03 N, 72.58 E).
UI / CSS / preloader / i18n / tour / cards / labels / MCQ flow / score + summary / xAPI + SwiftPAL bridge = the ConveGenius
"Types of Plants" lesson. 3D models = A3 (`assets/models/`), physics = A2 (`engine/physics/`, validated against pvlib),
text = A1 (`docs/strings-content.json`, merged into `assets/text/strings.json`).

Run: `python3 -m http.server 8000` (or `npx serve -l 8000`) -> http://localhost:8000 (a server is needed, `file://` does not work).
No build step, no internet needed (three.js r160 trimmed build, Draco decoder and fonts are vendored).

URL options
- `?dev=1` — red DEV Skip button (skips the tour / jumps to the next section), Next never shows the "not done yet" hint
- `?stub=1` — use the in-code stand-in rooftop + hero module (`js/stub.js`, same node names) instead of the GLBs
- `?lang=en|gu|hi|mr|tl|od|te` — launch language (other languages fall back to English for lesson text)
- `?fault=soiling|crack|fuse|mc4` — fix the hidden fault of the mission / troubleshoot (default: random)
- `?physics=shim` — use the old physics stand-in (`engine/sim/physics-shim.js`) instead of A2's engine (testing only)
- `?theme=light|dark`, `?medium=` (xAPI), `?context_id=`, `?journey_id=`

## Flow
Loading -> Start -> tour (first launch) -> **S1 Mission** (camera flies over the roof; the card says the plant should give {exp} kWh
today but is on track for {now} kWh — the hidden fault is already active) -> **S2 Inside a module** (exploded module, 7 layer labels,
tap -> zoom + card; then the bypass-diode MCQ) -> **S3 Sun, tilt & direction** (real sun from `solarPosition`, 3 date presets, time
slider, tilt + direction dials, live POA / DC / AC / today's kWh, "set the best yearly setting" task with feedback from a 12-month
energy model, MCQ) -> **S4 Shading lab** (drag a leaf / bird dropping / paper onto the glass, morning water-tank shadow, live I-V + P-V
chart for one module or the whole array, Isc / Voc / Pmax, three bypass-diode LEDs, predict task with the engine's real % loss, paper
task, MCQ) -> **S5 Troubleshoot** (hidden fault; tools: inverter screen, clamp meter S1 / S2, thermal camera, close look; evidence
list; cause + action; right -> fix animation and power back; wrong -> hint to an unused tool; safety block) -> **S6 Quiz** (5 MCQ)
-> score -> "What you learned". Stepper: module · sun · shade · fix · quiz.

## Where things are
- `js/router.js` chrome, flow, sections, dock / stepper, quiz, score, summary. `js/screens.js` S1–S5. `js/choose.js` MCQ logic.
- `js/scene.js` renderer (ACES tone mapping, PCF soft shadows fitted to the roof, sky environment for reflections), GLB loading
  (falls back to the stub), node lookup (`norm()`: GLTFLoader strips dots from node names), sun light from the sun position,
  array tilt (`array.table` rotation.x) / azimuth (`array.base` rotation.y = 180° − azimuth), cell overlay shader (dust, crack,
  highlight, thermal false colour) on each `array.Mxx.cells` (cell UV contract), hero explode, props on the glass, camera views.
- `js/lab.js` glue: one `PVSystem`, sun + shade + overlays + inverter screen, refreshed on the next frame after any change.
- `js/shading.js` per-cell beam shade by ray casting (2 x 2 rays per cell, BVH of the occluders) + footprint of props on the glass.
- `js/chart.js` I-V / P-V canvas, `js/inverterScreen.js` the inverter LCD (texture on `bos.inverter.display` and in the S5 card),
  `js/ui.js` segmented buttons / slider / dials, `js/props.js` drag and drop of shade objects, `js/labels.js` labels + leader lines.
- `engine/sim/physics.js` the one import of the physics (A2 engine); `engine/sim/system.js` 2 strings x 4 modules -> inverter,
  faults (soiling S1 −25 %; crack: one M06 cell damage 1; fuse: S2 open; mc4: +0.8 Ω on S1 + hot connector), meters, cell and
  connector temperatures, today's energy.
- `assets/text/strings.json` all text; `docs/app-keys.md` the keys the app uses. Voice clips: `assets/audio/manifest.json`, key =
  string key (`say(key, t(key))`); a missing clip falls back to the browser's text-to-speech or silence. Only clips whose key is a
  key of strings.json are preloaded (the template's plant clips are ignored).
- xAPI: `js/xapi.js` (`skill_code` ITI_SOLAR_PV_DEMO, `lo_code` ITI_SOLAR_PV, `medium` = the current language unless `?medium=`).

## Testing
`python3 -m http.server 8000`, then Playwright (Chromium, `--use-angle=swiftshader`) on `?dev=1` at 1280x720 and 1920x1080.
Screenshots of every scene: `docs/app-shots/` (contact sheet `docs/app-shots/contact.jpg`). Physics tests: `node tests/physics.test.mjs`.
`assets/asset-sizes.json` (path -> bytes) drives the preloader: list `assets/models/site.glb` and `module_hero.glb` there so they load behind the progress bar (otherwise they load right after it).

## V2 photoreal pass (A4)
- `vendor/three/core` is now the FULL three.js r160.1 build (same version as before; the trimmed one lacked ShaderMaterial /
  render targets needed by post-processing) + r160 addons: postprocessing (EffectComposer, GTAO, UnrealBloom, SMAA, Bokeh, Output),
  objects/Sky, environments/RoomEnvironment.
- `js/post.js` post chain + quality tiers (`?q=high|medium|low`, auto by device and frame time); LUT `assets/env/lut_natural.png`
  (regenerate with `python3 -I assets/env/make_lut.py`).
- `js/env.js` sky / HDRI image-based light (RGBE PNG decoded on the GPU, sun peak clipped because the live sun is a light), lightmap
  cross-fade (UV1, two nearest presets by sun position), backdrop plates on a 120 m cylinder + horizon haze, stand-ins when inputs are
  missing. Optional inputs are switched on in `assets/env/assets.json` ({"hdri","plates","lightmaps","intro"}: true) so a missing
  file is never requested (no 404 in the console).
- Panels: cells carry the cover-glass optics (clearcoat ior 1.52 + faint AR thin-film), procedural dust thicker at the low edge,
  laminate renders back faces into the shadow map (no acne), near plane .25 m (no cell/laminate z-fighting).
- S2 hero: dark studio (black glossy floor, key softbox top-left, cool rim), transmissive glass, faint EVA, slow turntable until the
  first tap. S3: compass letters painted on the roof. Camera: per-view lens (26–36°), DoF on close-ups (high), spline flythrough.
- Intro film: `assets/video/intro.mp4` + `intro_end_pose.json` ({position, target, fov|lens_mm}, three.js Y-up metres) + optional
  `intro_poster.jpg`; plays muted at the first S1, Skip, dissolves to the live camera at that pose.
- `?dev=1`: `window.__bench('high'|'medium'|'low', n)` returns ms per frame of the post chain (with gl.finish) for relative cost.

## The studio stage ("Inside a module", S2): what keeps it steady

The stage is a stack of very thin sheets on a dark set, the hardest case for flicker. Rules it now follows (js/scene.js `hero` section, js/post.js `postProfile('hero')`, js/labels.js `updateColumn`):

- No coplanar faces. The GLB has the cell front, cell back and ribbons on one plane with double-sided materials; they are made single-sided and set a hair apart at load.
- Glass and EVA are "sheet" materials: a see-through body with the mirror reflection added on top (premultiplied alpha), no depth write, drawn bottom-up. No transmission pass.
- Stage post profile: the scene is multisampled (4x; on ordinary-density screens also drawn at twice the size and averaged down), no screen-space AO, no depth of field, no SMAA, no moving grain (a fixed 1-LSB dither instead). Output of every stage material is bounded so a sub-pixel glint cannot twinkle.
- Everything that moves is time based and eased: the stack opening (top sheets lead), focus (the chosen part stays lit, the rest dims, the sheets above it lift), the idle sway, the camera view reserve, the labels.
- Labels sit in one left-aligned column in a gutter kept free at the right edge; they are laid out from a steady view, re-laid only when the layout really changes, and their sizes are measured once, not per frame.
- A change of stage (rooftop <-> studio) is a cut through black that fades in after the new stage has been drawn; all studio shaders are compiled behind the loading screen.
- Tests: `?dev=1` exposes `__sc` / `__post`; `__sc.heroSettle()` jumps to the end of every running stage animation.
