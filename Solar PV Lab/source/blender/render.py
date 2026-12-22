"""Review renders (Cycles CPU) from the built .blend files -> docs/renders/*.jpg + contact.jpg
Run: python blender/render.py [shots...] [--spp N] [--scale 0.5]
Shots: overview array back inverter hero   (default: all)
Requires blender/out/site.blend and blender/out/hero.blend (python site.py --blend ...; python hero.py --blend ...)."""
import math, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from render_lib import setup_world, camera, cycles, render
from lib import BLD, RENDERS

A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
SPP = int(A[A.index('--spp') + 1]) if '--spp' in A else 20
SCALE = float(A[A.index('--scale') + 1]) if '--scale' in A else 1.0
shots = [a for a in A if not a.startswith('--') and not a.replace('.', '').isdigit()] or ['golden', 'overview', 'array', 'back', 'inverter', 'hero']
os.makedirs(RENDERS, exist_ok=True)
TAG = A[A.index('--tag') + 1] if '--tag' in A else '_v2'
RES = (int(1280 * SCALE), int(720 * SCALE))
TILT = 22.0
REAR_D, AXIS_Y, RAF = 1.75, -1.139, 0.081


def pose_tilt(tilt):
    """Same as the app would do: rotate array.table about X; move/scale the rear posts to meet the rafters."""
    t = math.radians(tilt)
    tb = bpy.data.objects['array.table']
    tb.rotation_euler = (t, 0, 0)
    rp = bpy.data.objects['array.legs.rear']
    # rafter underside point (table-local y=REAR_D, z=-RAF) after rotation, in base space
    y = AXIS_Y + REAR_D * math.cos(t) + RAF * math.sin(t)
    z = REAR_D * math.sin(t) - RAF * math.cos(t)
    z0 = rp.location.z
    rp.location.y = y
    rp.scale.z = z - z0


def set_sun(elev, az, exposure=-1.0, color=None, strength=1.0):
    for o in [o for o in bpy.data.objects if o.type == 'LIGHT']:
        bpy.data.objects.remove(o)
    setup_world(elev, az, exposure=exposure, sun_color=color, strength=strength)


def open_site(sun_elev=35, sun_az=235):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(BLD, 'out', 'site.blend'))
    for o in bpy.data.objects:
        o.hide_render = False
    pose_tilt(TILT)
    set_sun(sun_elev, sun_az)
    cycles(SPP, RES)


t0 = time.time()
site_shots = [s for s in shots if s not in ('hero', 'golden')]
if 'golden' in shots:
    open_site()
    set_sun(13, 222, exposure=-0.45, color=(1.0, 0.70, 0.46), strength=1.1)
    render(camera('cam_golden', (5.75, -1.95, 0.55), (-2.5, 0.2, 0.95), 32), os.path.join(RENDERS, f'golden{TAG}.jpg'))
    print('golden done', round(time.time() - t0, 1), 's')
if site_shots:
    open_site()
    cams = {
        'overview': camera('cam_overview', (9.5, -11.5, 7.2), (-0.6, 0.6, 0.4), 24),
        'array': camera('cam_array', (5.6, -3.2, 1.05), (0.5, 0.2, 0.6), 30),
        'back': camera('cam_back', (-0.9, 2.6, 0.75), (-2.4, 0.2, 0.55), 24),
        'inverter': camera('cam_inverter', (-4.65, 0.2, 1.55), (-6.0, 2.6, 1.3), 30),
    }
    for s in site_shots:
        render(cams[s], os.path.join(RENDERS, f'{s}{TAG}.jpg'))
        print(s, 'done', round(time.time() - t0, 1), 's')

if 'hero' in shots:
    bpy.ops.wm.open_mainfile(filepath=os.path.join(BLD, 'out', 'hero.blend'))
    off = {'hero.glass': 0.95, 'hero.eva_front': 0.72, 'hero.cells': 0.50, 'hero.eva_back': 0.30, 'hero.backsheet': 0.13,
           'hero.frame': 0.0, 'hero.jbox': -0.10, 'hero.jbox.lid': -0.2, 'hero.diode.1': -0.06, 'hero.diode.2': -0.06,
           'hero.diode.3': -0.06, 'hero.cable.pos': -0.10, 'hero.cable.neg': -0.10, 'hero.mc4.pos': -0.10, 'hero.mc4.neg': -0.10}
    for k, v in off.items():
        bpy.data.objects[k].location.z += v
    hero = bpy.data.objects['hero']
    hero.rotation_euler = (math.radians(-8), 0, math.radians(-32))
    hero.location.z = 0.6
    bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
    fl = bpy.context.active_object
    m = bpy.data.materials.new('studio_floor'); m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.05, 0.055, 0.065, 1)
    m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.6
    fl.data.materials.append(m)
    setup_world(55, 200, strength=0.9)
    cycles(SPP, RES)
    render(camera('cam_hero', (2.0, -2.45, 3.1), (-0.05, 0.1, 0.8), 34), os.path.join(RENDERS, f'hero{TAG}.jpg'))
    print('hero done', round(time.time() - t0, 1), 's')

# contact sheet: V1 vs V2 (golden, array) then the other V2 shots
from PIL import Image, ImageDraw
tiles = [('V1 golden', 'v1/golden.jpg'), (f'V2 golden', f'golden{TAG}.jpg'), ('V1 array', 'v1/array.jpg'), ('V2 array', f'array{TAG}.jpg')]
tiles += [(f'V2 {n}', f'{n}{TAG}.jpg') for n in ('overview', 'back', 'inverter', 'hero')]
tiles = [(t, os.path.join(RENDERS, f)) for t, f in tiles if os.path.exists(os.path.join(RENDERS, f))]
if tiles:
    tw, th = 640, 360
    rows = (len(tiles) + 1) // 2
    sheet = Image.new('RGB', (tw * 2 + 30, (th + 30) * rows + 10), (20, 22, 26))
    d = ImageDraw.Draw(sheet)
    for i, (t, f) in enumerate(tiles):
        x, y = 10 + (i % 2) * (tw + 10), 10 + (i // 2) * (th + 30)
        sheet.paste(Image.open(f).resize((tw, th), Image.LANCZOS), (x, y))
        d.text((x + 4, y + th + 6), t, fill=(220, 220, 220))
    sheet.save(os.path.join(RENDERS, f'contact{TAG}.jpg'), quality=88)
    print('contact sheet written')
print('TOTAL', round(time.time() - t0, 1), 's')
