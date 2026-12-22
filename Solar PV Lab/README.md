# Solar PV Lab

A 3D ITI simulation built by ConveGenius for the Vibrant Gujarat Summit: **Solar PV Installation & Troubleshooting**. It is plain HTML, CSS and JavaScript (ES modules) with Three.js r160 vendored in. There is no build step and no framework.

## Run it locally

ES modules need a web server; opening the HTML file directly will not work.

```bash
cd "Solar PV Lab"
npm start                          # = npx serve site -l 8000
# or: python3 -m http.server 8000 --directory site
```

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

Upload the `site/` folder to any static host (Netlify, Vercel static, S3/CloudFront, nginx, GitHub Pages) as it is. It needs no server code.

## Layout

```
site/                 the deployable app
  index.html
  css/app.css
  js/                 app code (scene.js = 3D, post.js = post-processing, screens.js = lesson screens S1-S5,
                      router.js = flow + S6 quiz, labels.js, env.js = HDRI/lightmaps/plates, lab.js = engine bridge)
  engine/physics/     pvlib port: sun position (NREL SPA), clear sky, POA, cell temp, single-diode IV with bypass diodes
  engine/sim/         system model, faults
  assets/             models (*.glb.json), HDRIs (RGBE PNG), lightmaps, plates, textures, fonts, strings.json, intro video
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
