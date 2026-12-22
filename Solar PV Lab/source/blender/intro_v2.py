"""Intro film v2 (2026-12-22): golden-hour descent onto the ITI rooftop that ENDS exactly where the live app takes over.

What changed from intro.py (v1, kept as is):
  * ends on the app's CURRENT 'wide' pose (js/scene.js poseOf: tgt = anchor.overview, d = 31·tan16/tan17, az −32, el 26, fov 34).
    v1 ended at el 38, so the dissolve jumped.  Starts low (el ~7) so the horizon and sky are in frame.
  * sun = the app's live sun at the dissolve moment (21 Dec 16:57 IST, screens.js sets hour 16.95): az 238.0, el 11.8 (v1: 255 / 12).
  * world = the app's own golden HDRI (site/assets/hdri/golden_2k_rgbe.png, decoded exactly as js/env.js does, sun peak clipped at 24)
    rotated so its sun sits at the live azimuth.  v1 needed a /home/claude/… .hdr that no longer exists.
  * far city = the app's skyline plates on the same r = 120 m cylinder with the same shader (seam / top fade, plate haze 0.26),
    plus the app's horizon haze band — no more white blocks on the horizon.
  * aerial haze = three.js FogExp2 (density 0.0032, view depth) in warm golden dust colour, as the app uses at this sun height,
    applied in the compositor from the Z pass; plates / band / sky are not fogged (same as the app).
  * Cycles on the GPU (Metal), rendered at a true 24 fps (v1: 8 fps + motion-interpolated, which smears).
Run:  blender -b --python source/blender/intro_v2.py -- [--test] [--frames N] [--spp 64] [--only 0,120,239]
Writes: site/assets/video/intro.mp4, intro_poster.jpg, intro_last.jpg, intro_end_pose.json (the v1 files are copied to versions/intro_v1/ first).
"""
import os, sys, math, json, time, subprocess, shutil
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Vector
from lib import BLD, ROOT

A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
arg = lambda k, d: type(d)(A[A.index(k) + 1]) if k in A else d
SPP, DUR, FPS = arg('--spp', 64), 10.0, 24
NF = arg('--frames', int(DUR * FPS))
TEST = '--test' in A
ONLY = [int(x) for x in arg('--only', '').split(',') if x] if '--only' in A else None
RES = (1280, 720)
SITE_DIR = os.path.join(os.path.dirname(ROOT), 'site')
VID = os.path.join(SITE_DIR, 'assets', 'video')
FR = os.path.join(BLD, 'out', 'intro_v2_test' if TEST else 'intro_v2_frames')
os.makedirs(FR, exist_ok=True)
D2R = math.pi / 180

# ---- app conventions (three.js: Y up, +X east, −Z north; azimuth from north, clockwise) ---------------------------------------------
SUN_AZ, SUN_EL = 238.0, 11.8
FOG_DENSITY = 0.0032
srgb2lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
hexlin = lambda h: tuple(srgb2lin(((h >> s) & 255) / 255) for s in (16, 8, 0))
# js/env.js: hz = lerp(0xdcbf98, 0xbfcad4, clamp((el − 4) / 30))
_k = max(0.0, min(1.0, (SUN_EL - 4) / 30))
HAZE = tuple(a + (b - a) * _k for a, b in zip(hexlin(0xdcbf98), hexlin(0xbfcad4)))


def three_to_blender(v): return Vector((v.x, -v.z, v.y))
def blender_to_three(v): return Vector((v.x, v.z, -v.y))
def sun_dir_three(az, el): return Vector((math.cos(el * D2R) * math.sin(az * D2R), math.sin(el * D2R), -math.cos(el * D2R) * math.cos(az * D2R)))


def elevated(c, d, az, el):   # identical to js/scene.js elevated()
    return Vector((c.x + d * math.cos(el * D2R) * math.sin(az * D2R), c.y + d * math.sin(el * D2R), c.z + d * math.cos(el * D2R) * math.cos(az * D2R)))


bpy.ops.wm.open_mainfile(filepath=os.path.join(BLD, 'out', 'site.blend'))
s = bpy.context.scene
for o in bpy.data.objects:
    o.hide_render = False
# array as the app shows it at the dissolve: tilt 22, facing south (screens.js mission: lab.set({ hour: 16.95, tilt: 22 }))
bpy.data.objects['array.table'].rotation_euler = (22 * D2R, 0, 0)
rp = bpy.data.objects['array.legs.rear']; t = 22 * D2R
rp.location.y = -1.139 + 1.75 * math.cos(t) + 0.081 * math.sin(t)
rp.scale.z = (1.75 * math.sin(t) - 0.081 * math.cos(t)) - rp.location.z
for o in [o for o in bpy.data.objects if o.type in ('LIGHT', 'CAMERA')]:
    bpy.data.objects.remove(o)
# water tank as the app places it (js/scene.js placeTank / TANK_AT = three (7.4, z 0.6) = Blender (7.4, -0.6)): EAST of the array,
# where its morning shadow reaches the east modules.  Same rule as the app: keep the tank body and stand (materials 0, 1),
# drop the concrete pads and the pipe run to the stair room (materials 2-4), then move the body's centre to the new spot.
import bmesh
_tk = bpy.data.objects['site.tank']; _bm = bmesh.new(); _bm.from_mesh(_tk.data)
bmesh.ops.delete(_bm, geom=[f for f in _bm.faces if f.material_index > 1], context='FACES')
bmesh.ops.delete(_bm, geom=[v for v in _bm.verts if not v.link_faces], context='VERTS')
_xs = [_tk.matrix_world @ v.co for v in _bm.verts]
_c = Vector(((min(p.x for p in _xs) + max(p.x for p in _xs)) / 2, (min(p.y for p in _xs) + max(p.y for p in _xs)) / 2, 0))
_bm.to_mesh(_tk.data); _bm.free(); _tk.data.update()
_tk.location += Vector((7.4, -0.6, 0)) - _c
print('TANK moved by', tuple(round(v, 3) for v in (Vector((7.4, -0.6, 0)) - _c)), flush=True)

ov = bpy.data.objects.get('anchor.overview')
TGT_END = blender_to_three(ov.matrix_world.translation) if ov else Vector((0.0, 1.0, 0.0))
POSE1 = dict(tgt=TGT_END, d=31 * math.tan(16 * D2R) / math.tan(17 * D2R), az=-32.0, el=26.0, fov=34.0)
POSE0 = dict(tgt=TGT_END + Vector((0.0, 3.0, -6.0)), d=80.0, az=-4.0, el=10.0, fov=36.0)
# start chosen by raycast scan (array + 3 roof corners unoccluded for the whole move); looks due north into the plate's centre


def ease(t):     # smootherstep: zero velocity at both ends, so the film settles exactly as the live camera stands still
    return t * t * t * (t * (t * 6 - 15) + 10)


def pose(t):
    k = ease(t)
    P = {key: POSE0[key].lerp(POSE1[key], k) if isinstance(POSE0[key], Vector) else POSE0[key] * (1 - k) + POSE1[key] * k for key in POSE0}
    # distance eases on a log scale so the push-in does not rush at the start
    P['d'] = math.exp(math.log(POSE0['d']) * (1 - k) + math.log(POSE1['d']) * k)
    return elevated(P['tgt'], P['d'], P['az'], P['el']), P['tgt'], P['fov']


# ---- world: the app's golden HDRI, decoded like js/env.js ---------------------------------------------------------------------------
def golden_exr():
    meta = json.load(open(os.path.join(SITE_DIR, 'assets', 'hdri', 'golden.json')))
    out = os.path.join(BLD, 'out', 'golden_2k_decoded.exr')
    if os.path.exists(out):
        return out, meta
    im = bpy.data.images.load(os.path.join(SITE_DIR, 'assets', 'hdri', meta['files']['2k']))
    im.colorspace_settings.name = 'Non-Color'; im.alpha_mode = 'CHANNEL_PACKED'
    w, h = im.size; px = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(-1, 4)
    e = np.round(px[:, 3] * 255.0)
    c = np.where(e[:, None] > 0.5, np.round(px[:, :3] * 255.0) * np.exp2(e - 136.0)[:, None], 0.0) * meta.get('exposure', 1.0)
    m = c.max(axis=1, keepdims=True); c = np.where(m > 24.0, c * 24.0 / np.maximum(m, 1e-9), c)   # the lamp is the sun
    o = bpy.data.images.new('golden_decoded', w, h, alpha=False, float_buffer=True)
    o.pixels.foreach_set(np.concatenate([c, np.ones((c.shape[0], 1))], axis=1).astype(np.float32).ravel())
    o.filepath_raw = out; o.file_format = 'OPEN_EXR'; o.save()
    return out, meta


exr, meta = golden_exr()
w = bpy.data.worlds.new('golden'); s.world = w; w.use_nodes = True; nt = w.node_tree; nt.nodes.clear()
outw = nt.nodes.new('ShaderNodeOutputWorld'); bg = nt.nodes.new('ShaderNodeBackground')
tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); env = nt.nodes.new('ShaderNodeTexEnvironment')
env.image = bpy.data.images.load(exr)
az0 = 90 + (meta['sunU'] - 0.5) * 360            # Cycles equirect: native compass azimuth of the HDRI's sun (render_lib.setup_hdri)
mp.inputs['Rotation'].default_value = (0, 0, math.radians(SUN_AZ - az0))
nt.links.new(tc.outputs['Generated'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], env.inputs['Vector'])
nt.links.new(env.outputs['Color'], bg.inputs['Color']); nt.links.new(bg.outputs[0], outw.inputs[0])
bg.inputs['Strength'].default_value = arg('--hdri', 0.45)
ld = bpy.data.lights.new('sun', 'SUN'); ld.energy = arg('--sun', 5.5); ld.angle = math.radians(0.6); ld.color = (1.0, 0.58, 0.32)
lo = bpy.data.objects.new('sun', ld); s.collection.objects.link(lo)
d = three_to_blender(sun_dir_three(SUN_AZ, SUN_EL))
lo.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()


# ---- plates + horizon haze band: same geometry / shader as js/env.js buildPlates(), hazeBand() -------------------------------------
PLATE_R = 120.0


def node_smooth(ntree, src, a, b):                # smoothstep(a, b, x) (a > b allowed: reversed)
    mr = ntree.nodes.new('ShaderNodeMapRange'); mr.interpolation_type = 'SMOOTHSTEP'; mr.clamp = True
    lo_, hi_ = (a, b) if a < b else (b, a)
    mr.inputs['From Min'].default_value = lo_; mr.inputs['From Max'].default_value = hi_
    mr.inputs['To Min'].default_value = 0.0 if a < b else 1.0; mr.inputs['To Max'].default_value = 1.0 if a < b else 0.0
    ntree.links.new(src, mr.inputs['Value']); return mr.outputs['Result']


def mul(ntree, a, b):
    m = ntree.nodes.new('ShaderNodeMath'); m.operation = 'MULTIPLY'
    for i, x in enumerate((a, b)):
        if isinstance(x, (int, float)): m.inputs[i].default_value = x
        else: ntree.links.new(x, m.inputs[i])
    return m.outputs[0]


def camera_only(mat, color_out, alpha_out, strength):
    ntree = mat.node_tree
    em = ntree.nodes.new('ShaderNodeEmission'); em.inputs['Strength'].default_value = strength; ntree.links.new(color_out, em.inputs['Color'])
    tr = ntree.nodes.new('ShaderNodeBsdfTransparent'); lp = ntree.nodes.new('ShaderNodeLightPath')
    mix = ntree.nodes.new('ShaderNodeMixShader'); ntree.links.new(mul(ntree, alpha_out, lp.outputs['Is Camera Ray']), mix.inputs['Fac'])
    ntree.links.new(tr.outputs[0], mix.inputs[1]); ntree.links.new(em.outputs[0], mix.inputs[2])
    o = ntree.nodes.new('ShaderNodeOutputMaterial'); ntree.links.new(mix.outputs[0], o.inputs['Surface'])


def ring_mesh(name, rows, az0_, span, r, seg=48):
    verts, uvs = [], []
    for el, v in rows:
        for i in range(seg + 1):
            a = (az0_ + span * i / seg) * D2R
            verts.append((r * math.sin(a), r * math.cos(a), math.tan(el * D2R) * r)); uvs.append((i / seg, v))
    faces = [(j * (seg + 1) + i, j * (seg + 1) + i + 1, (j + 1) * (seg + 1) + i + 1, (j + 1) * (seg + 1) + i)
             for j in range(len(rows) - 1) for i in range(seg)]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    uvl = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        for li in poly.loop_indices: uvl.data[li].uv = uvs[me.loops[li].vertex_index]
    ob = bpy.data.objects.new(name, me); s.collection.objects.link(ob)
    ob.pass_index = 1; ob.visible_shadow = False
    return ob


plates = json.load(open(os.path.join(SITE_DIR, 'assets', 'plates', 'index.json')))
PLATE_K = arg('--plate', 1.0)
for n, e in enumerate(p for p in plates if p.get('preset') == 'golden'):
    span = e['span'] + 8; az_lo = e['az'] - span / 2
    bottom = e['bottom'] * 180 / math.pi if abs(e['bottom']) < 2 else e['bottom']
    vspan = e['vspan'] * 180 / math.pi if abs(e['vspan']) < 2 else e['vspan']
    ob = ring_mesh(f'env.plate.{n}', [(bottom, 0.0), (min(70, bottom + vspan), 1.0)], az_lo, span, PLATE_R)
    mat = bpy.data.materials.new(f'plate.{n}'); mat.use_nodes = True; ntree = mat.node_tree; ntree.nodes.clear()
    uvn = ntree.nodes.new('ShaderNodeUVMap'); sep = ntree.nodes.new('ShaderNodeSeparateXYZ'); ntree.links.new(uvn.outputs['UV'], sep.inputs[0])
    u = sep.outputs['X']
    if e.get('flipX'):
        f = ntree.nodes.new('ShaderNodeMath'); f.operation = 'SUBTRACT'; f.inputs[0].default_value = 1.0; ntree.links.new(u, f.inputs[1]); u = f.outputs[0]
    cmb = ntree.nodes.new('ShaderNodeCombineXYZ'); ntree.links.new(u, cmb.inputs['X']); ntree.links.new(sep.outputs['Y'], cmb.inputs['Y'])
    tex = ntree.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images.load(os.path.join(SITE_DIR, 'assets', 'plates', e['file']))
    tex.extension = 'CLIP'; ntree.links.new(cmb.outputs[0], tex.inputs['Vector'])
    # col = mix(c.rgb, fogColor, 0.26 · (1 − 0.6 v));  alpha = c.a · side · top
    hzf = ntree.nodes.new('ShaderNodeMath'); hzf.operation = 'MULTIPLY_ADD'; hzf.inputs[1].default_value = -0.6 * 0.26; hzf.inputs[2].default_value = 0.26
    ntree.links.new(sep.outputs['Y'], hzf.inputs[0])
    mixc = ntree.nodes.new('ShaderNodeMix'); mixc.data_type = 'RGBA'; ntree.links.new(hzf.outputs[0], mixc.inputs['Factor'])
    ntree.links.new(tex.outputs['Color'], mixc.inputs['A']); mixc.inputs['B'].default_value = (*HAZE, 1.0)
    side = mul(ntree, node_smooth(ntree, sep.outputs['X'], 0.0, 0.045), node_smooth(ntree, sep.outputs['X'], 1.0, 0.955))
    top = node_smooth(ntree, sep.outputs['Y'], 0.95, 0.55)
    alpha = mul(ntree, mul(ntree, tex.outputs['Alpha'], side), top)
    camera_only(mat, mixc.outputs['Result'], alpha, PLATE_K)
    ob.data.materials.append(mat)

band = ring_mesh('env.hazeband', [(-14, 1.0), (0, 0.85), (6, 0.35), (16, 0.0)], 0, 360, PLATE_R * 0.92, seg=96)
mat = bpy.data.materials.new('hazeband'); mat.use_nodes = True; ntree = mat.node_tree; ntree.nodes.clear()
uvn = ntree.nodes.new('ShaderNodeUVMap'); sep = ntree.nodes.new('ShaderNodeSeparateXYZ'); ntree.links.new(uvn.outputs['UV'], sep.inputs[0])
rgb = ntree.nodes.new('ShaderNodeRGB'); rgb.outputs[0].default_value = (*HAZE, 1.0)
camera_only(mat, rgb.outputs[0], mul(ntree, sep.outputs['Y'], 0.35), arg('--band', 1.0))
band.data.materials.append(mat)

# ---- render settings: Cycles on the GPU -----------------------------------------------------------------------------------------------
s.render.engine = 'CYCLES'
pr = bpy.context.preferences.addons['cycles'].preferences
try:
    pr.compute_device_type = 'METAL'; pr.get_devices()
    for dv in pr.devices: dv.use = dv.type == 'METAL'
    s.cycles.device = 'GPU'
except Exception as ex:
    print('GPU unavailable, CPU render:', ex); s.cycles.device = 'CPU'
s.cycles.samples = SPP; s.cycles.use_adaptive_sampling = True; s.cycles.adaptive_threshold = 0.02
s.cycles.use_denoising = True
try: s.cycles.denoiser = 'OPENIMAGEDENOISE'
except Exception: pass
s.cycles.max_bounces = 6; s.cycles.diffuse_bounces = 3; s.cycles.glossy_bounces = 3; s.cycles.transparent_max_bounces = 8
s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
s.cycles.seed = 0; s.cycles.use_animated_seed = False          # fixed noise pattern + denoiser = no shimmering grain between frames
s.render.resolution_x, s.render.resolution_y = RES; s.render.resolution_percentage = 100
s.render.use_persistent_data = True
s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_depth = '8'
s.view_settings.view_transform = 'AgX'
try: s.view_settings.look = 'AgX - Medium High Contrast'
except Exception: pass
s.view_settings.exposure = arg('--exposure', 0.2)
vl = s.view_layers[0]; vl.use_pass_z = True; vl.use_pass_object_index = True

# ---- compositor: three.js FogExp2 (f = 1 − exp(−(density·depth)²)) on geometry only -------------------------------------------------
cg = bpy.data.node_groups.new('intro_comp', 'CompositorNodeTree'); s.compositing_node_group = cg
cg.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
rl = cg.nodes.new('CompositorNodeRLayers'); go = cg.nodes.new('NodeGroupOutput')


def cmath(op, a, b=None, c=None):
    m = cg.nodes.new('ShaderNodeMath'); m.operation = op
    for i, x in enumerate((a, b, c)):
        if x is None: continue
        if isinstance(x, (int, float)): m.inputs[i].default_value = x
        else: cg.links.new(x, m.inputs[i])
    return m.outputs[0]


depth = rl.outputs['Depth']
fd = cmath('MULTIPLY', depth, FOG_DENSITY); fog = cmath('SUBTRACT', 1.0, cmath('EXPONENT', cmath('MULTIPLY', cmath('MULTIPLY', fd, fd), -1.0)))
# fade the haze out between 100 and 130 m: the plates (120 m), band (110 m) and sky are never fogged, as in the app.  A distance fade,
# not an object mask, so pixels where a soft plate edge meets far ground get the same value from either sample (no speckle)
geo = cmath('SUBTRACT', 1.0, cmath('MINIMUM', 1.0, cmath('MAXIMUM', 0.0, cmath('DIVIDE', cmath('SUBTRACT', depth, 100.0), 30.0))))
fac = cmath('MULTIPLY', fog, geo)
mixf = cg.nodes.new('ShaderNodeMix'); mixf.data_type = 'RGBA'; cg.links.new(fac, mixf.inputs['Factor'])
cg.links.new(rl.outputs['Image'], mixf.inputs['A'])
HAZE_GAIN = arg('--hazegain', 1.0)            # fog colour in this scene's radiance scale (tuned by eye against the app frame)
mixf.inputs['B'].default_value = (*(c * HAZE_GAIN for c in HAZE), 1.0)
cg.links.new(mixf.outputs['Result'], go.inputs[0])

cd = bpy.data.cameras.new('intro'); cd.sensor_fit = 'VERTICAL'; cd.clip_start = 0.05; cd.clip_end = 1500
cam = bpy.data.objects.new('intro', cd); s.collection.objects.link(cam); s.camera = cam

t0 = time.time()
frames = ONLY if ONLY is not None else ([0, NF // 4, NF // 2, 3 * NF // 4, NF - 1] if TEST else range(NF))
for i in frames:
    out = os.path.join(FR, f'f{i:04d}.png')
    if os.path.exists(out) and not TEST and ONLY is None:
        continue
    pos, tgt, fov = pose(i / (NF - 1))
    pb, tb = three_to_blender(pos), three_to_blender(tgt)
    cam.location = pb; cam.rotation_euler = (tb - pb).to_track_quat('-Z', 'Y').to_euler(); cd.angle_y = fov * D2R
    s.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print(f'frame {i}/{NF - 1}  {time.time() - t0:6.0f}s', flush=True)

pos, tgt, fov = pose(1.0)
end_pose = {'pos': [round(v, 4) for v in pos], 'tgt': [round(v, 4) for v in tgt], 'fov': fov, 'pose': 'wide',
            'note': 'intro v2. three.js world coords (Y up). Equals elevated(anchor.overview, 31*tan16/tan17, -32, 26), fov 34 (vertical) = '
                    'js/scene.js poseOf("wide"). Array tilt 22, azimuth 180 (south). Sun az 238.0 el 11.8 = 21 Dec 16:57 IST (screens.js hour 16.95).'}
print('END_POSE', json.dumps(end_pose))
if not TEST and ONLY is None:
    old = os.path.join(os.path.dirname(ROOT), 'versions', 'intro_v1'); os.makedirs(old, exist_ok=True)   # outside site/: not deployed
    for f in ('intro.mp4', 'intro_poster.jpg', 'intro_last.jpg', 'intro_end_pose.json'):
        src = os.path.join(VID, f)
        if os.path.exists(src) and not os.path.exists(os.path.join(old, f)): shutil.copy2(src, os.path.join(old, f))
    json.dump(end_pose, open(os.path.join(VID, 'intro_end_pose.json'), 'w'), indent=1)
    mp4 = os.path.join(VID, 'intro.mp4')
    subprocess.run(['ffmpeg', '-y', '-framerate', str(FPS), '-i', os.path.join(FR, 'f%04d.png'), '-vf', 'format=yuv420p',
                    '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-maxrate', '6M', '-bufsize', '12M', '-movflags', '+faststart', '-an', mp4], check=True)
    subprocess.run(['ffmpeg', '-y', '-i', os.path.join(FR, 'f0000.png'), '-q:v', '3', os.path.join(VID, 'intro_poster.jpg')], check=True)
    subprocess.run(['ffmpeg', '-y', '-i', os.path.join(FR, f'f{NF - 1:04d}.png'), '-q:v', '3', os.path.join(VID, 'intro_last.jpg')], check=True)
    print('VIDEO', mp4, round(os.path.getsize(mp4) / 1e6, 2), 'MB')
print('INTRO DONE', round(time.time() - t0), 's')
