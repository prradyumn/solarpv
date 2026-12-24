# Solar PV Lab

A 3D ITI simulation built by ConveGenius for the Vibrant Gujarat Summit: **Solar PV Installation & Troubleshooting**. It is plain HTML, CSS and JavaScript (ES modules) with Three.js r160 vendored in. There is no build step and no framework.

## Run it locally

ES modules need a web server; opening the HTML file directly will not work.

The `site/` folder is complete on its own: app, 3D models, voice clips, libraries, `package.json` and lock file. Copy only that folder and it runs.

```bash
cd site
npm.cmd install        # first time only (Windows PowerShell; elsewhere: npm install)
npm.cmd start          # http://localhost:8000
```

`npm.cmd start` from this folder (after `npm.cmd install` here) does the same.

Then open http://localhost:8000.

Useful URL flags:

| Flag | What it does |
|---|---|
| `?dev=1` | Adds a Skip button and never locks Next; exposes `window.__sc` (scene) and `window.__post` (post-processing) |
| `?q=high\|medium\|low` | Forces a quality tier (normally chosen automatically) |
| `?lang=en\|hi\|gu\|mr\|te\|ta\|od` | Starting language |
| `?fault=soiling\|crack\|fuse\|mc4` | Forces the hidden fault in S5 |
| `?stub=1` | Uses the code-built fallback models instead of the GLBs |

## Deploy

Upload the `site/` folder, without `node_modules/`, to any static host that serves `.glb` files (Netlify, Vercel static, S3/CloudFront, nginx, GitHub Pages). It needs no server code.

## Layout

```
site/                 the deployable app
  index.html
  css/app.css
  js/                 app code (scene.js = 3D, post.js = post-processing, screens.js = lesson screens S1-S5,
                      router.js = flow + S6 quiz, labels.js, env.js = HDRI/lightmaps/plates, lab.js = engine bridge)
  engine/physics/     pvlib port: sun position (NREL SPA), clear sky, POA, cell temp, single-diode IV with bypass diodes
  engine/sim/         system model, faults
  assets/             models (site.glb, module_hero.glb), audio (en, gu voice clips), HDRIs (RGBE PNG), lightmaps, plates, textures, fonts, strings.json, intro video
  vendor/             three.js r160 + addons, Draco decoder
source/               everything used to make site/ (not deployed)
  blender/            headless Blender scripts that build/bake the rooftop and the module (bpy 5.0)
  models/             the same models as plain .glb
  contracts/          scene node names, engine API, storyboard, V2 plan
  docs/               content spec, renders
  tests/              physics golden tests vs pvlib (npm run test:physics)
  scripts/            audio / font build scripts
HANDOFF-PROMPT.md     paste into your coding agent in VS Code to carry on
```

## Lesson flow (client review of 24 Dec 2026)

Intro film → roof dangers + PPE → system parts → how the system fits together → inside a module → sunlight and heat → direction and tilt → series and parallel → 8-panel array → install → test and switch on → shadow → heat and hotspot → inverter → find the fault → final assessment.

**Next** always works, also when a step is not finished. The version from before this review is in `versions/2026-12-24_before-feedback/`.

## Voice-over

`python source/scripts/build_lesson_audio.py en gu` makes the missing clips from `strings.json`, then `--index` lists them for the app. They are neural voices. To use a studio recording, save it under the same file name (`.opus` and `.m4a`) in `site/assets/audio/<lang>/` and run `--index`.
