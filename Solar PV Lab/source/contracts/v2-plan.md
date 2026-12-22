# V2 — photoreal pass (contract addendum; V1 contracts still hold)

Goal: from "good game" to "architectural-visualisation real". Natural, cinematic, never pinkish. Interactive stays smooth.
Machine: cloud box, 2 CPU cores, no GPU — share it: A3 runs heavy Cycles jobs with `nice -n 10`; bakes first, intro video last.

## Ownership (unchanged rule: never edit another agent's folder)
| Who | Writes |
|---|---|
| A3 3D | blender/**, assets/models/**, assets/lightmaps/**, assets/video/**, docs/renders/** |
| A4 App | js/**, css/**, index.html, engine/sim/**, assets/env/** (generated LUT etc.), README.md |
| Orchestrator | assets/hdri/**, assets/plates/**, assets/img/nb/**, assets/polyhaven/**, contracts/** |

## 1 · Lighting
- Orchestrator supplies CC0 Poly Haven HDRIs in assets/hdri/ (clear/hazy daylight sky, ≤2K equirect, also a 1K .jpg tone-mapped copy if
  the HDR format can't be served — the host serves no .hdr/.exr: HDRIs arrive as RGBE-encoded PNG `<name>_rgbe.png` + `<name>.json`
  with exposure notes; A4 decodes RGBE → float in a shader/JS).
- A3 bakes INDIRECT light + AO (no direct sun) for static meshes into lightmaps on UV1, 3 presets: `morning` (sun az 100°, el 25°),
  `noon` (az 180°, el 65°), `golden` (az 255°, el 12°), each using the matching HDRI as world. Output assets/lightmaps/<preset>/<node>.webp
  (≤1K each, ≤2K for site.roof), list in assets/lightmaps/index.json {preset:{node:file}}. Static set: site.roof, site.stair, site.tank,
  site.surround (near buildings), bos.* wall items. Array modules are NOT baked (they move).
- A4: sun stays live (direct + shadows). Lightmaps assigned to material.lightMap (UV1), crossfaded between the two nearest presets by
  sun elevation/azimuth. Scene env = HDRI (PMREM) for reflections and sky.

## 2 · Panel materials (A4 in three.js, A3 supplies maps)
- A3: 4K→2K cell colour + normal (busbars/fingers raised, cell texture) + roughness; frame micro-scratch normal; galvanised spangle
  roughness map; rust-streak decals near bolts. Keep the cell UV contract.
- A4: MeshPhysicalMaterial glass (clearcoat, ior 1.52, slight AR violet sheen at grazing, transmission off for cost), env reflections,
  dust layer driven by soiling state (procedural, thicker at bottom edge).

## 3 · Surroundings
- Orchestrator: Nano Banana Pro skyline backdrop plates (assets/plates/), Gujarat city rooftops, no people, no brands, matched to HDRIs.
- A3: near neighbours get detailed facades (bevelled parapets, windows with frames, AC units, black water tanks, dish antennas, pipes,
  clothes lines without clothes text/brands); our roof gets clutter: 2 AC outdoor units, PVC pipes, clay pots, a plastic chair, pigeon
  net on stair-room window, tar patches, cracked screed, drain with grime. Poly Haven CC0 models used if supplied in assets/polyhaven/.
- A4: plates on a large cylinder (r≈120 m) behind the near buildings, seam-faded, with height fog that matches the HDRI horizon.

## 4 · Post (A4)
EffectComposer chain (add the needed three r160 addons to vendor/): GTAO/SAO → bloom (threshold high, for glints) → SMAA → LUT grade
(A4 builds a natural filmic .cube-style 3D LUT as a PNG strip in assets/env/) → vignette + fine grain. Tiers: `high` (all), `medium`
(SMAA + LUT + vignette, half-res AO), `low` (LUT only). Auto: start high on desktop GPUs, medium on coarse-pointer/tablets, drop a tier
if frame time > 28 ms over 90 frames. `?q=high|medium|low` overrides.

## 5 · Hero detail (A3, A4 wires)
Cables with catenary sag + ties, MC4 real geometry, cable tray and string cables parented so they FOLLOW tilt/azimuth (no more hiding):
split into `bos.cable.Sx.array` (child of array.table) + `bos.cable.Sx.wall` (static) joined at a junction near the array.
Clamp bolts/washers, earthing strip with lug, warning sticker + DCDB label (orchestrator NB textures), inverter bevels + dusty glass.

## 6 · Camera (A4)
35–50 mm equivalent on close-ups (fov ~26–38°), DoF (BokehPass) only on close-ups in `high`, eased cinematic flythrough splines.

## 7 · Cycles intro (A3)
10 s golden-hour flythrough of the rooftop, 1280×720 (MP4 H.264, ≤8 MB, plus a 1st-frame JPG poster), denoised, same camera path
as A4's S1 flythrough start so it dissolves into the live scene. Path: assets/video/intro.mp4. A4 plays it on S1 start (muted, skippable),
cross-dissolves to live at the matching pose (A3 writes the final camera pose to assets/video/intro_end_pose.json).
