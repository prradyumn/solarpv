# Swiftee Solar PV Lab — working prototype

Browser-based 3D installation, generation and troubleshooting simulator for ITI trainers and trainees,
built from *Swiftee-Solar-PV-Lab-Project-Brief.html* (v1.0). Gujarati + English, offline-capable,
touch/smartboard friendly.

> Educational simulator — representative training values, **not** a digital twin, certified design
> tool or substitute for supervised practical training. Safety language, physics assumptions and the
> Gujarati glossary are drafts that a qualified solar trainer / Gujarati-speaking SME must approve.

## Run it

```bash
npm install
npm run dev        # development server (http://localhost:5173)
npm test           # simulation-engine unit tests (brief reference cases)
npm run build      # production build → dist/
npm run serve      # serve dist/ offline → http://localhost:8080
```

`dist/index.html` also opens by double-click (file://): the build is a classic deferred script with fonts
inlined, and the GLB models ship as `models/<name>.glb.js` scripts (base64), because browsers block module
scripts and `fetch()` on file://.

URL options: `?mode=demo` (4-minute stall route, opens in Gujarati, guarded navigation, one-tap
restart, automatic restart after 75 s without a touch with a 15 s warning, HUD scaled 1.22× on a 1920×1080 or larger display) · `?lang=gu|en` · `?trainer=1` (trainer role: all scenes unlocked, fault identity visible) ·
`?dev=1` (DEV skip button, `window.__lab` debug handle). Theme (dark default / light) is kept in localStorage
`pvlab-theme`; the first-launch tour is remembered in `pvlab-tour`.

## What is implemented

| Brief section | Status |
|---|---|
| One persistent 3D environment: rooftop site, training bench, inspection pedestal, training room cutaway | ✅ procedural placeholder geometry, named per asset IDs |
| Shared state across views & language switch; explicit reset only | ✅ `src/app.js` |
| Guided installation as step 1 (`s00`): 9 steps in ITI order (DGT Solar Technician CTS 2.0 practicals 123–148; Rooftop Solar PV 60 h practicals 15–20). The steps are PPE, base marking with ballast, structure and tilt (23°), mounting 4 × 250 W panels, structure earthing and LA (before any wiring), MC4 strings to AJB, board (DCDB → inverter → ACDB with its AC earth → net meter), four pre-commissioning tests (Voc and polarity of each string, earth resistance, insulation resistance), and switch-on in order (wrong-order taps explain why). Demo mode uses a 3-tap version (`d0`) | ✅ `src/build.js`, `src/scene/build3d.js` |
| 15-scene storyboard with tasks/acceptance conditions and CFUs 00–12 + practicals. Distractors are plausible trainee mistakes; CFU 12 is a safety-critical isolation question in the fault scene | ✅ `src/story.js`, `src/cfu.js` |
| Safety inspection (5 hazards + PPE), critical CFU remediation | ✅ |
| Component inspection, cell→module→string→array, exploded module, stylised cell cross-section | ✅ |
| Irradiance / temperature experiment with prediction first, on a live I–V curve of the array (Isc, Voc, MPP, V × I rectangle, STC reference). The conclusion appears only after both causes have been tried | ✅ `ivCurve` widget |
| Tilt / azimuth / sun path, compass, two goals: best power now (point at the sun) and best energy over the whole day (south, tilt ≈ latitude) | ✅ `orientGoals` widget, `dayEnergyKWh` |
| Virtual wiring (bench 2 modules, roof 4 modules), topology validation, blocked shorts | ✅ |
| Dynamic shadows → per-cell shade (ray tests against occluders), substring/bypass mismatch model, X-ray | ✅ |
| Thermal camera with authored hotspot | ✅ (illustrative, labelled) |
| Energy route in six stages (array → DCDB → inverter → ACDB → room loads → net meter and grid), waveforms, 96 % conversion; room loads run from the grid and brighten with solar | ✅ |
| Troubleshooting mission + final assessment: 8 seeded faults, 8 tools, evidence-gated diagnosis, remedies, before/after | ✅ `src/mission.js` |
| Rubric report (6 competencies, weights per brief), safety flag, print/PDF | ✅ |
| Swiftee assistant: offline bilingual scripts, intents from the brief, readings from simulation only | ✅ `src/swiftee.js` |
| Action/state API (`window.SolarLab`) | ✅ see below |
| Trainer controls: usage mode, fault loader, seed (URL options; no on-screen settings, per the brief's clean UI) | ✅ |
| Accessibility: keyboard, list alternatives to every 3D pick, captions, voice (Web Speech), reduced motion, contrast/focus | ✅ |
| GLB/glTF art assets, Draco/KTX2 pipeline | ⏳ 3D artist deliverable — swap in per asset ID |
| Gujarati recorded narration | ⏳ uses browser TTS (`gu-IN`) where available; captions always on |

## Simulation model (`src/sim/engine.js`)

* PVWatts-style point model: `P = Prated × G/1000 × [1 + γ(Tc − 25)]`, low-light quadratic below 125 W/m², γ = −0.004/°C.
* Direct-beam incidence: `G_eff = G_beam × max(0, cos θ)`; illustrative equinox sun path for Gujarat (06:00–18:00, 67° noon
  peak = 90° − 23° latitude), so the reference geometry (23° tilt, due south) gives exactly 1,000 W/m² at noon.
* Whole-day energy of a fixed position: clear-sky beam ∝ sin(elevation), performance ratio 0.8, about 5.2 kWh/day for
  1 kW. Best fixed position is south at 29°; 23° gives 99.5 % of it.
* Illustrative I–V curve through Isc (8.9 A), MPP (30 V, 8.33 A) and Voc (37.5 V) per module; irradiance scales the
  current, temperature the voltage.
* Each module = 3 substrings of 20 cells. Substring current is limited by its most-shaded cell; strings are solved
  step-wise with bypass diodes, parallel strings share one MPPT bus. This is the *bounded* mismatch model the brief asks
  for in the MVP — not a full I–V solver.
* Temperature acts on voltage, irradiance on current (so V × I = P stays consistent).
* Inverter: fixed 96 %; **illustrative** MPPT window 45–100 V (so 4-in-parallel / 4-in-series are teachable failures).
* `npm test` checks every row of the brief's reference test-case table plus series/parallel, topology rules,
  shading geometry and fault signatures.

## Integration contract

```js
SolarLab.loadScenario('partial-shade')   // intro, safety, components, hierarchy, module-inspection, irradiance,
                                         // orientation, series-parallel, array, partial-shade, temperature,
                                         // energy-route, troubleshooting, assessment
SolarLab.selectComponent('inverter')
SolarLab.setIrradiance(450); SolarLab.setCellTemperature(45)
SolarLab.setPanelTilt(35); SolarLab.setPanelAzimuth(160); SolarLab.setTimeOfDay(14.5)
SolarLab.showExplodedView(); SolarLab.showThermalView(true)
SolarLab.startAssessment('final' | '<faultId>')
SolarLab.resetScenario()
SolarLab.getSimulationState()            // lesson, language, topology, environment, measurements, attempts…
```

Inputs are clamped to valid ranges; the stall route ignores scenario changes; learners never see active fault
identities until they have diagnosed them. To use an online LLM, set
`window.SwifteeAdapter = async ({ text, state, lang }) => replyOrNull` — it receives `getSimulationState()`, must act only
through the API above, and the offline scripts remain the fallback.

## Narration

Each on-screen instruction (15 scenes, every install step, 8 stall-demo steps) has a recorded clip in English
(Narakeet voice "sheela", Indian accent) and Gujarati ("sandy", polyglot): `public/audio/<lang>/<id>.ogg` (Ogg Opus 64 kbps) plus
`.m4a` (AAC 64 kbps) for Safari, iPhone and iPad; 45 lines × 2 languages. The player picks the format per browser and
falls back to the other if a file fails. Safari/iOS allow sound only after a tap, so the first tap unlocks audio. `src/narration.js` plays the clip when the instruction appears; the speaker button in the top bar turns
narration off or on (remembered in localStorage `pvlab-narration`). After changing instruction wording, regenerate only
the changed clips:

```bash
NARAKEET_API_KEY=… node scripts/narration.mjs      # needs ffmpeg; --dry prints the spoken text, --force remakes all
```

`src/narration.json` records the text each clip was made from. The key is read from the environment and never stored.

## 3D models

Source GLBs live in `models-src/`; `npm run models` (also run before `dev` and `build`) packs them into
`public/models/*.glb.js`. `src/scene/assets.js` lists the files (`MODEL_FILES`) and `src/scene/dress.js` places them;
its header comment has the full map. The procedural geometry stays underneath as the fallback and as the
pick/anchor objects, so a missing model never breaks a lesson.

| Model | Where |
|---|---|
| string-inverter | ELE-01 PCU / inverter (live display on its Screen, LED driven by state) |
| breaker-panel | ELE-04 ACDB (MCB, AC SPD) |
| electric-meter | ELE-08 net meter (kWh display on the dial, disc turns with AC power) |
| junction-box | ELE-07 array junction box (AJB) on the rack |
| disconnect-switch | AC isolator on the stairwell wall beside the board |
| electrical-assets, additional-hardware | DC enclosure interior, parts tray, inspection hardware |
| export-bench, panels-and-mounts | bench instruments, mini panels, rack feet |
| vented-safety-helmet, steel-toe-work-boots | PPE shelf (SAFE-01..03) |
| din-rail-breakers, fuse-box, conduit-and-fittings | training-room wall |

## UI (3D-SIM playbook)

Loader with progress and stall/error retry → start screen → first-launch tour → lesson (task card left,
live data or install steps right, dock Prev · stepper · Next) → score → "What you learned". CFU: hint and second try,
answer revealed after the second wrong try, first-try scoring. Scene background is dark navy `#030c29` with a 3D grid floor (light theme switches both); no sky or ground. Small labels show only in scenes that need them. SwiftPAL bridge and xAPI events in
`src/platform/xapi.js` — **TODO:** replace the placeholder `skill_code` / `lo_code` with the official codes.

## Installation detailing (`src/scene/craft.js`)

Cables and conduits are swept along straight runs with real bend radii (no sag, no kinks) and dressed the way an
installer would: string leads along the rail and leg with cable ties into the AJB glands; DC in its own conduit on
roof support blocks with saddles and couplers; DC and AC in separate trunking on the board; AC out to a weatherproof
roof entry. DC structure, AC and LA earths each run to their own earth pit (clipped on the roof, over the parapet,
saddled down the facade). Mounting: precast ballast, base plates with anchor nuts, gussets, hinge cheeks, strut rails
with end caps, mid/end clamps. Small fixings are merged per material, so they cost few draw calls.

## Replacing placeholder art

All geometry is created in `src/scene/world.js` and `src/scene/module.js` with node names that follow the brief's IDs
(`ENV-05.waterTank`, `rack.tiltPivot`, `M1.posAnchor`, `PV-15.cellCrossSection`, …). Swap each procedural group for the
matching GLB node; keep pivots/anchors and the logical cell order (row-major, 6 columns, substrings = column pairs).
Shading uses the analytic occluders in `src/scene/shading.js`; update `src/scene/layout.js` if real dimensions differ.

## Assumptions needing approval

1 kW array (4 × 250 W, 2S2P), generic panel/inverter, fixed 96 % efficiency, 45–100 V input window, simplified sun path,
20 % diffuse share for beam-shaded cells, authored hotspot/thermal image, fault remedies and their wording, all safety
text, the draft Gujarati translations, and runtime targets. Guided install: illustrative module Voc 37.5 V (string ≈ 75 V) and Isc 8.9 A, 23° tilt for Gujarat, switch-on order ACDB MCB → DC isolator → inverter, shutdown AC then DC with a 5-minute wait, earth resistance below 5 Ω, insulation resistance above 1 MΩ, performance ratio 0.8, 2S2P at 60 V as a training arrangement, the Gujarati wording (પાવર where the brief uses વિદ્યુત શક્તિ), and the step wording all need SME sign-off.
