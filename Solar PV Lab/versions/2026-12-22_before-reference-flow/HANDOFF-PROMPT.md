# Handoff prompt: Solar PV Lab

Paste everything below the line into your coding agent (Claude Code, Copilot, Cursor) in VS Code, with this folder open as the workspace.

---

You are taking over **Solar PV Lab**, a finished, working 3D training simulation. Read this whole brief before you change anything. The brief comes first, then the code: `README.md` at the root, then `source/contracts/*.md`, then `source/README-original.md`.

## What it is

- **Product:** a browser-based 3D simulation for ITI (Industrial Training Institute) trainees in India. It is one of six industry simulations ConveGenius is building for the Vibrant Gujarat Summit. The other five are Semiconductor Manufacturing, Industrial Automation & Robotics, EV Technology, Green Hydrogen and CNC. They will reuse this project's structure, contracts and design system.
- **Owner:** Prady (Pradyumna Awasthi), ConveGenius. He thinks like a creative director. He wants it photoreal, very clean, smooth and professional. He reacts to screenshots, so show him frames before big changes.
- **Setting:** a real ITI rooftop in Ahmedabad (lat 23.03, lon 72.58) with 8 × 540 Wp half-cut modules in 2 strings. It also has the inverter, DCDB (DC distribution box), ACDB (AC distribution box), meter, earthing, water tank, stair room, neighbouring buildings and skyline plates.
- **Lesson flow** (`site/js/router.js` and `site/js/screens.js`):
  - **S1 Mission:** a flythrough of the roof; the system is under-performing.
  - **S2 Inside a module:** a dark studio stage with an exploded module of 7 parts (glass, EVA, cells, backsheet, frame, junction box and bypass diodes, cables and MC4). Tap a label to learn the part, then answer one MCQ.
  - **S3 Sun, tilt and direction:** the real sun position by date and time, tilt and azimuth dials, live power, and a predict-the-best task.
  - **S4 Shading lab:** drag a leaf, a bird dropping or paper onto the glass and see the per-cell IV and bypass-diode behaviour.
  - **S5 Troubleshoot:** a random hidden fault (soiling, crack, fuse or MC4). Tools are the inverter screen, clamp meter, thermal camera and visual check.
  - **S6 Quiz:** 5 MCQs, then a summary.
- **Languages:** en, hi, gu, mr, te, ta and od. All text is in `site/assets/text/strings.json`. There are no voice-over files yet; the app falls back to browser text-to-speech.
- **Tracking:** xAPI statements (`site/js/xapi.js`) and a SwiftPAL bridge, inherited from the ConveGenius "Types of Plants" template whose design system this uses. That design system is navy #030c29, cyan #0dd3ef, yellow pill buttons, Poppins plus Noto fonts, a top banner and a content card.

## Tech stack (keep it)

- Plain HTML, CSS and ES modules. **No build step and no framework.** `index.html` has an import map that maps `three` to `./vendor/three/core/three.module.min.js` (three.js r160).
- Must be served over HTTP: `npm start` (`npx serve site -l 8000`) or `python3 -m http.server`.
- Physics lives in `site/engine/physics/`, a JS port of pvlib:
  - NREL SPA sun position, Ineichen clear sky, Hay-Davies POA with IAM, Faiman cell temperature
  - De Soto single-diode model with Bishop reverse bias and bypass diodes (24 ∥ 24 per section)
  - Validated against 1304 pvlib golden cases. Run `npm run test:physics`; all must pass after any engine change.
- **3D:** `site/js/scene.js` (scene, camera, modes `site`/`hero`, frame loop) and `site/js/env.js`. The environment is RGBE-PNG HDRIs rotated to the live sun, crossfaded lightmaps on UV1 for morning, noon and golden hour, and backdrop plates on a 120 m cylinder.
- **Post-processing:** `site/js/post.js` runs GTAO, bloom, ACES, a LUT, SMAA, depth of field, vignette and grain.
  - Quality tiers are high, medium and low, chosen automatically or forced with `?q=`. A watchdog drops one tier if frames average over 28 ms.
  - The `hero` profile is used only for S2.
- **Models:** the files are `site/assets/models/*.glb.json`, which is base64 GLB inside JSON, because the original hosting served no `.glb` files.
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

- V2 photoreal pass is complete, and S2 is flicker-free: frame-to-frame flicker dropped about 23× and a still frame is pixel-stable. The rooftop scenes were regression-tested as unchanged.
- **Cycles intro video** (`assets/video/intro.mp4`) is **switched off** via `site/assets/env/assets.json` (`"intro": false`). It works, but the far city ring shows white blocks and the golden light reads flat. Re-render it with a lower camera, the skyline plate composited, and warmer haze before turning it on.
- **Untested on a real GPU.** All tests so far used software rendering. Test on the actual demo laptop and confirm about 45 fps on the high tier.
- **Voice-over:** none yet. `source/scripts/build_audio.py` can generate it with edge-tts where the network allows. `assets/audio/manifest.json` is empty for all languages.
- **Gujarati:** 19 technical terms are flagged for an ITI trainer to review (see `source/docs/content-spec.md`).
- **Deploy:** upload `site/` to any static host. Keep caching sensible; `asset-sizes.json` drives the preloader. Regenerate it if you add or remove assets.

## How to work with Prady

- Show screenshots or a contact sheet after each pass, before long renders or large rewrites.
- Be honest about limits. Never claim something works without running it.
- Deliver versioned files; never overwrite earlier versions.
- Ask at most one question at a time; otherwise keep going.
- No brand names or logos on equipment, and no AI-generated faces or people.

**Your first task:**
1. Run the app with `?dev=1` and walk S1 to S6.
2. Run `npm run test:physics`.
3. Report anything broken. Then wait for Prady's next instruction (likely deployment, or starting the next simulation from this template).
