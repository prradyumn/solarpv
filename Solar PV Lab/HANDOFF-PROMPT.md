# Handoff prompt: Solar PV Lab

Paste everything below the line into your coding agent (Claude Code, Copilot, Cursor) in VS Code, with this folder open as the workspace.

---

You are taking over **Solar PV Lab**, a finished, working 3D training simulation. Read this whole brief before you change anything. The brief comes first, then the code: `README.md` at the root, then `source/contracts/*.md`, then `source/README-original.md`.

## What it is

- **Product:** a browser-based 3D simulation for ITI (Industrial Training Institute) trainees in India. It is one of six industry simulations ConveGenius is building for the Vibrant Gujarat Summit. The other five are Semiconductor Manufacturing, Industrial Automation & Robotics, EV Technology, Green Hydrogen and CNC. They will reuse this project's structure, contracts and design system.
- **Owner:** Prady (Pradyumna Awasthi), ConveGenius. He thinks like a creative director. He wants it photoreal, very clean, smooth and professional. He reacts to screenshots, so show him frames before big changes.
- **Setting:** a real ITI rooftop in Ahmedabad (lat 23.03, lon 72.58) with 8 × 540 Wp half-cut modules in 2 strings. It also has the inverter, DCDB (DC distribution box), ACDB (AC distribution box), meter, earthing, water tank, stair room, neighbouring buildings and skyline plates.
- **Lesson flow** (`site/js/flow.js`, steps `STEPS`; changed by the client review of 24 Dec 2026; `source/reference/reference-flow.md` is the older order). **16 steps in 7 phases, in this order:** s01 film, s02 PPE + roof dangers, s03 parts, s04 levels, s05 inside a module, s06 sun and heat, s07 tilt, s08 series / parallel, s09 8-panel array, s00 install, s00t test and switch on, s10 shadow, s11 heat and hot spot, s12 inverter, s13 find the fault, s14 assessment. Ids are names, not positions. Details per step:
  - **Install** s00: guided build by tapping 3D slots (ballast, structure, tilt, 8 modules, earthing, LA, strings, AJB, DCDB, inverter, ACDB, meter, measurements, switch-on in the right order).
  - **Explore** s01–s05: mission, 5 roof hazards, 9 system components, cell → module → string → array, inside the module (layers, cell cross-section).
  - **Experiment** s06–s07, s10–s11: sunlight and heat on the live I–V curve, tilt/direction goals (now and whole day), the water-tank shadow with X-ray of bypass diodes and site B, temperature and the thermal camera.
  - **Configure** s08–s09: two-module bench (series vs parallel, real meter), then wire the 8-module roof array (4S2P) terminal by terminal.
  - **Diagnose** s12–s13: follow the energy from array to grid (DC/AC waveforms), then a fault mission with evidence-gated diagnosis and a remedy.
  - **Assess** s14: a new mission with fewer hints.
  - Each step has tasks and a check for understanding (`js/cfu.js`); Next is never locked (24 Dec 2026). End: score with 3 stars, "What you learned" (7 tiles), trainer report (6 weighted competencies).
  - Modes: `?mode=demo` = 8-step stall demo d0–d7 in Gujarati, auto-restart after 75 s idle; `?trainer=1` unlocks every step (`&fault=dust` etc. fixes the mission fault; `&seed=` fixes the random one). Swiftee drawer (chat icon) answers offline with live engine numbers; `window.SolarLab` is the LMS/adapter API.
  - The old S1–S6 screens (`js/screens.js`) are kept in the code but no longer used.
- **Languages:** en, hi, gu, mr, te, ta and od. All text is in `site/assets/text/strings.json`. English and Gujarati have voice clips (`site/assets/audio/`); other languages and Swiftee's free replies use browser text-to-speech.
- **Tracking:** xAPI statements (`site/js/xapi.js`) and a SwiftPAL bridge, inherited from the ConveGenius "Types of Plants" template whose design system this uses. That design system is navy #030c29, cyan #0dd3ef, yellow pill buttons, Poppins plus Noto fonts, a top banner and a content card.

## Tech stack (keep it)

- Plain HTML, CSS and ES modules. **No build step and no framework.** `index.html` has an import map that maps `three` to `./vendor/three/core/three.module.min.js` (three.js r160).
- `site/` is self-contained (own `package.json` and lock file). Must be served over HTTP: `npm start` or `python3 -m http.server`.
- Physics lives in `site/engine/physics/`, a JS port of pvlib:
  - NREL SPA sun position, Ineichen clear sky, Hay-Davies POA with IAM, Faiman cell temperature
  - De Soto single-diode model with Bishop reverse bias and bypass diodes (24 ∥ 24 per section)
  - Validated against 1304 pvlib golden cases. Run `npm run test:physics`; all must pass after any engine change.
- **3D:** `site/js/scene.js` (scene, camera, modes `site`/`hero`, frame loop) and `site/js/env.js`. The environment is RGBE-PNG HDRIs rotated to the live sun, crossfaded lightmaps on UV1 for morning, noon and golden hour, and backdrop plates on a 120 m cylinder.
- **Post-processing:** `site/js/post.js` runs GTAO, bloom, ACES, a LUT, SMAA, depth of field, vignette and grain.
  - Quality tiers are high, medium and low, chosen automatically or forced with `?q=`. A watchdog drops one tier if frames average over 28 ms.
  - The `hero` profile is used only for S2.
- **Models:** `site/assets/models/site.glb` and `module_hero.glb`, plain GLB, identical to `source/models/`. (Until 24 Dec 2026 they were base64 inside JSON for a host that served no `.glb`; those files are in `versions/2026-12-24_before-feedback/assets/models/`.)
  - The loader also accepts plain `.glb`. To switch, put the `.glb` files from `source/models/` in `site/assets/models/` and change the paths in `site/js/preload.js` (`MODELS`) and `site/js/scene.js` (`tryLoad` calls, around line 88).
  - Draco decoder: `site/vendor/draco/`.
- **Source assets:** the headless Blender scripts are in `source/blender/` (bpy 5.0.1 in Python 3.11; Cycles CPU bake; AgX view transform). `source/blender/README.md` has the commands.

## Contracts (do not break)

- `source/contracts/scene-manifest.md` lists the node names the code looks up. Examples: `site.roof`, `array.M01`…`M08`, `array.M0x.cells`, `bos.*`, `anchor.*`, `hero.glass`, `hero.eva_front`, `hero.cells`, `hero.jbox`, `hero.mc4.pos`. Note that GLTFLoader strips dots from names; `norm()` in `scene.js` handles that.
- **Cell UV contract:** a 6 × 24 grid with v = 0 at the bottom. Per-cell overlays (dust, highlight, crack, thermal) are a 6 × 24 RGBA DataTexture; see `setOverlay()`.
- `source/contracts/engine-api.md` describes the engine API.

## S2 studio stage: rules that remove the flicker (keep them)

This scene was rebuilt to remove glitching and flicker. Any change must keep all of the following:

- **No coplanar faces.** The cell front, cell back and ribbons share one plane in the GLB. At load they are made single-sided and set a hair apart (`heroCells()`).
- **Glass and EVA are "sheet" materials** (`sheetMaterial()`): see-through body with the reflection added on top, premultiplied blending, `depthWrite: false`, drawn in a fixed order bottom-up.
  - No `transmission`.
  - Films are drawn thicker when the stack is open.
- **Stage post profile** (`postProfile('hero')`):
  - The scene is multisampled through `MSAAScenePass`. On screens below 1.5× pixel ratio at the high tier it is also rendered at 2× and averaged down.
  - No GTAO, no depth of field, no SMAA and no animated grain; a fixed 1-LSB dither is used instead.
  - The output of every stage material is clamped (`boundHDR`) so sub-pixel glints cannot twinkle.
- **All motion is time-based and eased.** This covers the explode (top sheets lead), focus (the chosen part stays lit, the rest dims to 0.3, sheets above it lift), the idle sway, the view reserve and the label column. `tick()` computes `dt`. Never add per-frame lerps.
- **Labels** (`labels.js` `updateColumn`): one left-aligned column in a gutter on the right.
  - They are laid out from a steady reference view (`projectRef`).
  - They re-lay only when the layout really changes, then glide to the new spot.
  - Pill sizes are measured once, not every frame.
- **Mode changes** cut through black (`cutIn`). The studio shaders are compiled behind the loading screen (`warmHero`). The key light's shadow map is redrawn only when a part moves.
- **Camera:** sheet labels never move the camera; only the junction box and cables get a close-up (`heroPose`).
- **Test hook:** `__sc.heroSettle()` jumps every running stage animation to its end.

## Current state and open items

- **Reference flow done (22 Dec 2026).** Every step was walked with real taps in headless Chrome (`?dev=1&seed=11`), s00 to the trainer report, with 0 console errors; demo, trainer and a mid-step language switch to Gujarati were tested too. `npm run test:physics`: 1304/1304 pass. All numbers on screen come from the engine (array MPP 4,320 W; 4S2P 166 V × 26 A; bench series 83.2 V × 13 A).
- **Water tank moved** east of the array (`js/scene.js` `TANK_AT`, done at load; the GLB still has it in the old place). In the GLB it stood north of the panels, where its shadow can never reach them at 23° N, so the "tank shadow" step and fault were not physically possible. Now on 21 March the tank alone shades the array: 08:15 → 260 cells, 35% loss; 09:15 → 44 cells, bypass diodes on M8; site B stays clear. Baked indirect light and AO on the roof still have the old tank's soft footprint; re-bake (`source/blender/bake_lightmaps.py`, after moving the tank in `site.py`) when convenient.
- **Intro video** re-rendered with the tank in its new place (`source/blender/intro_v2.py`) and switched on in `site/assets/env/assets.json`. Earlier renders are in `versions/intro_v1/` and `versions/intro_v2_tank-north/`.
- **Languages:** English and Gujarati cover all 993 keys. Gujarati is a draft for an ITI trainer to review (75 keys added on 22 Dec, plus the 19 terms in `source/docs/content-spec.md`). hi, mr, ta, od and te fall back to English for the 75 new keys.
- **Untested on a real GPU** at the venue: test on the demo laptop and confirm about 45 fps on the high tier.
- **Voice-over:** none yet; browser text-to-speech is the fallback.
- **Deploy:** upload `site/` to any static host; `asset-sizes.json` drives the preloader (regenerate it if assets change).

## How to work with Prady

- Show screenshots or a contact sheet after each pass, before long renders or large rewrites.
- Be honest about limits. Never claim something works without running it.
- Deliver versioned files; never overwrite earlier versions.
- Ask at most one question at a time; otherwise keep going.
- No brand names or logos on equipment, and no AI-generated faces or people.

**Your first task:**
1. Run the app with `?dev=1` and walk all 16 steps (the red DEV · Skip button completes a step), then `?mode=demo`.
2. Run `npm run test:physics`.
3. Report anything broken. Then wait for Prady's next instruction (likely deployment, or starting the next simulation from this template).

## Rules added by the client review of 24 Dec 2026
- **Next always works.** An unfinished step shows it as an outline; a finished step fills it and asks its question first.
- **Every tap has one clear target:** `F.marks` (one entry `now: true`) gives the label, the bouncing arrow and the close camera view.
- **Label dots sit on the part:** `sc.stickTo(meshes, seed)` keeps a surface point in the part's own space. Do not use free-floating points. When the part is covered by the panels, stair room, tank or roof walls, `.hidden` is true and the label goes with it; only the present tap target stays visible.
- **Steady camera in the install step:** the camera moves only when the view key changes (`VIEWS` in `build.js`).
- **Wiring is locked while a question is open**, except for the hands-on question 07.
- **"Resolved" is said only when output meets what the present weather allows** (`expectedWeather()` in the engine).
- **Never start long physics loops in one go:** `orientGoals` works out the best day value in slices.
- **Voice:** `source/scripts/build_lesson_audio.py`; clip keys with numbers are `key#n`. New text needs English and Gujarati. The Gujarati is a draft and needs a trainer's review.
