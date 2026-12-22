# Scene manifest (contract between A3 3D and A4 App)

Two files, glTF binary, Y-up, metres, Draco or Meshopt allowed (app has both decoders), textures embedded (WebP/JPEG ≤2K).
Budget: site.glb ≤ 12 MB, module_hero.glb ≤ 4 MB, ≤ 350k triangles total visible. Materials: glTF PBR metallic-roughness only.

## assets/models/site.glb — the rooftop
Rooftop slab top at y = 0, roof spans x −9..9, z −7..7. Parapet 1.0 m high around the edge.

| Node name (exact) | What | Notes |
|---|---|---|
| `site.roof` | slab + parapet + waterproof membrane | weathered concrete, drains |
| `site.tank` | water tank on a stand, NE corner around (6, 0, −4.5) | casts morning shadows on the array — used by shading lessons |
| `site.stair` | stair-room / headroom block, NW, around (−6.5, 0, −4.5), ~2.6 m tall | |
| `site.surround` | low-poly neighbouring rooftops/skyline beyond parapet, optional | cheap |
| `array.base` | group, origin at (0, 0.45, 0) | App rotates about Y for azimuth (0 = modules face south/+Z) |
| `array.table` | child of base, origin ON the tilt axis = front-bottom edge of modules, axis along X | App rotates about X for tilt. Authored at tilt 0 (modules flat, glass up +Y, top edge toward −Z). |
| `array.M01` … `array.M08` | 8 modules, portrait, in one row, children of table, left→right seen from the south (−X→+X) | M01–M04 = string S1, M05–M08 = string S2. 2.278 × 1.134 × 0.035 m, 20 mm gaps |
| `array.M01.cells` … | child mesh of each module: the cell face under the glass | **UV0 contract below** |
| `array.legs` | galvanised legs/rails/clamps under the table | separate so the app can hide/show; legs are on base not table is fine — legs may visibly misalign at extreme tilt, acceptable |
| `bos.jbox.M01`…`M08` | junction box on each module back | small |
| `bos.cable.S1`, `bos.cable.S2` | DC cable runs from string ends to the DCDB along a tray | |
| `bos.mc4.S1.pos`, `bos.mc4.S1.neg`, `bos.mc4.S2.pos`, `bos.mc4.S2.neg` | MC4 connector pairs at string ends | troubleshooting hotspots |
| `bos.tray` | cable tray | |
| `bos.dcdb` | DC distribution box on the wall of the stair room | |
| `bos.inverter` | generic 3–5 kW string inverter, wall-mounted next to DCDB | |
| `bos.inverter.display` | flat quad on the inverter front, **UV0 0..1 = full screen**, 16:9 | app draws a canvas texture on it |
| `bos.acdb` | AC distribution box | |
| `bos.meter` | net meter | |
| `bos.earth` | earthing pit cover + strip | |
| `anchor.<name>` | Empties for camera/label targets: `anchor.array`, `anchor.inverter`, `anchor.dcdb`, `anchor.mc4`, `anchor.tank`, `anchor.overview` | position only |

## Cell UV contract (most important)
Each `array.Mxx.cells` mesh is the visible cell layer, sitting just under the glass. Its UV0 spans 0..1 over the whole
cell area, viewed from the FRONT (glass side):
- u: 0 → 1 across the 6 cell columns, left → right
- v: 0 → 1 along the 24 half-cell rows, bottom edge (front, low edge when tilted) → top edge
- Cell (col c, row r) occupies u∈[c/6,(c+1)/6], v∈[r/24,(r+1)/24]. Cell index = r*6 + c (0..143).
- Electrical: bypass substring k ∈ {0,1,2} = columns 2k and 2k+1 (48 cells each). (Simplification of half-cut topology — fine for teaching.)
The app overlays a per-module 6×24 DataTexture on this UV for shading, soiling, thermal false-colour and highlights.
The base material's colour texture must show realistic mono cells: dark blue-black cells, chamfered corners, thin fingers,
multi-busbar lines, white backsheet gaps between cells, and a mid split line (half-cut look).

## Glass
A separate mesh `array.Mxx.glass` over the cells: transmissive look is faked — use a dark, low-roughness (0.05–0.1),
non-metallic material with ~0.15 opacity OR leave glass out and give the cells material roughness 0.12 + clearcoat look.
App will handle reflections with an environment map. Frame: anodised aluminium, roughness 0.35, metallic 1.

## assets/models/module_hero.glb — exploded view (Scene "Inside a module")
One module at origin, glass up +Y, authored assembled. Separate named meshes the app can explode along +Y:
`hero.glass`, `hero.eva_front`, `hero.cells`, `hero.eva_back`, `hero.backsheet`, `hero.frame`, `hero.jbox`,
`hero.jbox.lid`, `hero.diode.1`, `hero.diode.2`, `hero.diode.3`, `hero.cable.pos`, `hero.cable.neg`, `hero.mc4.pos`, `hero.mc4.neg`.
`hero.cells` uses the same cell UV contract.

## Lighting
Do NOT bake the sun (it moves). You MAY bake ambient occlusion into the roof/parapet/tank/stair (static) as an aoMap (UV1)
or multiplied into base colour. The app supplies: HDRI-like sky env + a directional sun with shadows.
