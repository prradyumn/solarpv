"""V2 lightmaps: INDIRECT diffuse light (no direct sun, no albedo) for static meshes, 3 sun presets, on UV1.
Run AFTER `site.py --ao --blend blender/out/site.blend`.   nice -n 10 python blender/bake_lightmaps.py [--spp 24] [presets...]
Writes assets/lightmaps/<preset>/<node>.webp, index.json, meta.json; re-exports site.glb (now with UV1 on every static mesh).

Encoding: webp sRGB of (L / SCALE), L = Cycles diffuse-indirect light (outgoing radiance = albedo * L).
World: assets/hdri/<preset>* if present (Poly Haven HDRI as .hdr/.exr), else Nishita sky matched to the preset sun."""
import os, sys, json, math, glob, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from PIL import Image, ImageFilter
from lib import BLD, ROOT, MODELS, export_glb
from render_lib import setup_world

A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
SPP = int(A[A.index('--spp') + 1]) if '--spp' in A else 24
PRESETS = {'morning': (100, 25), 'noon': (180, 65), 'golden': (255, 12)}
sel = [a for a in A if a in PRESETS] or list(PRESETS)
SCALE = 2.0
OUT = os.path.join(ROOT, 'assets', 'lightmaps')
SIZES = {'site.roof': 2048, 'site.surround': 1024, 'site.neighbours': 1024, 'site.stair': 1024, 'site.tank': 512, 'site.clutter': 512,
         'bos.inverter': 256, 'bos.dcdb': 256, 'bos.acdb': 256, 'bos.meter': 256, 'bos.conduits': 256, 'bos.tray': 512,
         'bos.earth': 256, 'bos.junction': 128}
MOVING = ('array.', 'bos.jbox', 'bos.mc4', 'site.roof.decals')

bpy.ops.wm.open_mainfile(filepath=os.path.join(BLD, 'out', 'site.blend'))
s = bpy.context.scene
s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = SPP
s.cycles.max_bounces = 4; s.cycles.diffuse_bounces = 3; s.cycles.glossy_bounces = 1
s.render.threads_mode = 'FIXED'; s.render.threads = 2
s.render.bake.use_pass_direct = False
s.render.bake.use_pass_indirect = True
s.render.bake.use_pass_color = False
s.render.bake.margin = 8
for o in s.objects:
    if o.name.startswith(MOVING) or o.name.endswith(('.array', '.drop')):
        o.hide_render = True


def ensure_uv1(o):
    me = o.data
    if 'UV1' in me.uv_layers:
        return
    me.uv_layers.new(name='UV1')
    me.uv_layers.active = me.uv_layers['UV1']
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.006, area_weight=0.0, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    me.uv_layers.active = me.uv_layers['UVMap']
    me.uv_layers['UVMap'].active_render = True


objs = [bpy.data.objects[n] for n in SIZES if n in bpy.data.objects]
for o in objs:
    ensure_uv1(o)
ONLY = A[A.index('--only') + 1].split(',') if '--only' in A else None
if ONLY:
    objs = [o for o in objs if o.name in ONLY]


def world_for(preset, az, el):
    hd = sorted(glob.glob(os.path.join(ROOT, 'assets', 'hdri', f'*{preset}*.hdr')) + glob.glob(os.path.join(ROOT, 'assets', 'hdri', f'*{preset}*.exr')))
    for o in [o for o in bpy.data.objects if o.type == 'LIGHT']:
        bpy.data.objects.remove(o)
    setup_world(el, az)
    if hd:   # replace the sky texture by the HDRI (sun lamp stays for a crisp, controlled sun bounce)
        nt = s.world.node_tree
        sky = [n for n in nt.nodes if n.bl_idname == 'ShaderNodeTexSky'][0]
        env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(hd[0])
        nt.links.new(env.outputs['Color'], sky.outputs[0].links[0].to_socket)
        return os.path.basename(hd[0])
    return 'nishita'


index, meta_world = {}, {}
t0 = time.time()
for preset in sel:
    az, el = PRESETS[preset]
    meta_world[preset] = world_for(preset, az, el)
    os.makedirs(os.path.join(OUT, preset), exist_ok=True)
    index[preset] = {}
    for o in objs:
        sz = SIZES[o.name]
        img = bpy.data.images.new(f'lm_{preset}_{o.name}', sz, sz, alpha=False, float_buffer=True)
        tmp = []
        for m in o.data.materials:
            nt = m.node_tree
            n = nt.nodes.new('ShaderNodeTexImage'); n.image = img
            uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'UV1'
            nt.links.new(uvn.outputs['UV'], n.inputs['Vector'])
            nt.nodes.active = n
            tmp.append((m, n, uvn))
        bpy.ops.object.select_all(action='DESELECT')
        bpy.context.view_layer.objects.active = o; o.select_set(True)
        o.data.uv_layers.active = o.data.uv_layers['UV1']
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'INDIRECT'}, margin=8, use_clear=True, uv_layer='UV1')
        o.data.uv_layers.active = o.data.uv_layers['UVMap']
        for m, n, uvn in tmp:
            m.node_tree.nodes.remove(n); m.node_tree.nodes.remove(uvn)
        px = np.array(img.pixels[:], dtype=np.float32).reshape(sz, sz, 4)[::-1, :, :3]   # top row first
        v = np.clip(px / SCALE, 0, 1) ** (1 / 2.2)
        im = Image.fromarray((v * 255 + 0.5).astype(np.uint8), 'RGB')
        im = im.filter(ImageFilter.GaussianBlur(1.4 if sz >= 1024 else 0.9))   # indirect light is low-frequency: kill bake noise
        rel = f'{preset}/{o.name}.webp'
        im.save(os.path.join(OUT, rel), quality=86, method=6)
        index[preset][o.name] = rel
        bpy.data.images.remove(img)
        print(f'[{time.time() - t0:6.0f}s] {preset} {o.name} {sz}px  mean={px.mean():.3f} p99={np.percentile(px, 99):.3f}', flush=True)

old = {}
ip = os.path.join(OUT, 'index.json')
if os.path.exists(ip):
    old = json.load(open(ip))
for k, v in index.items():
    old.setdefault(k, {}).update(v)
json.dump(old, open(ip, 'w'), indent=1)
json.dump({'uv': 1, 'encoding': 'webp sRGB (gamma 2.2) of L/scale', 'scale': SCALE,
           'value': 'Cycles diffuse INDIRECT light L (sun bounce + sky bounce, no direct, no albedo): outgoing = albedo * L',
           'sun_strength_blender': 4.6, 'sky': meta_world,
           'three_hint': 'material.lightMap = tex (colorSpace SRGB, channel 1); lightMapIntensity = PI * scale * (sun.intensity / 4.6)',
           'presets': {k: {'sun_az_deg': v[0], 'sun_el_deg': v[1]} for k, v in PRESETS.items()},
           'ao': 'site.roof/stair/tank also carry a preset-independent AO map in the glb (occlusionTexture, texCoord 1)'},
          open(os.path.join(OUT, 'meta.json'), 'w'), indent=1)
for o in s.objects:
    o.hide_render = False
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLD, 'out', 'site.blend'))
export_glb(os.path.join(MODELS, 'site.glb'))
print('LIGHTMAPS DONE', round(time.time() - t0), 's')
