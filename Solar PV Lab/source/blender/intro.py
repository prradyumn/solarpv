"""V2 Cycles intro: ~10 s golden-hour descent onto the rooftop that ENDS exactly on the app's S1 flythrough start pose
('wide' in js/scene.js poseOf: target = anchor.overview, d = 31 * tan16/tan17, az = -32, el = 38, fov 34 vertical).
Renders frames at FPS_R (then ffmpeg interpolates to 24 fps) -> assets/video/intro.mp4, intro_poster.jpg, intro_end_pose.json
Run: nice -n 10 python blender/intro.py [--spp 8] [--frames N] [--test]"""
import os, sys, math, json, time, subprocess, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from lib import BLD, ROOT
from render_lib import setup_world, setup_hdri, cycles

A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
SPP = int(A[A.index('--spp') + 1]) if '--spp' in A else 8
DUR, FPS_R, FPS_OUT = 10.0, 8, 24
NF = int(A[A.index('--frames') + 1]) if '--frames' in A else int(DUR * FPS_R) + 1
TEST = '--test' in A
VID = os.path.join(ROOT, 'assets', 'video')
FR = os.path.join(BLD, 'out', 'intro_frames')
os.makedirs(VID, exist_ok=True); os.makedirs(FR, exist_ok=True)
D2R = math.pi / 180

# app conventions (three.js, Y-up, metres)
TGT_END = Vector((0.0, 1.0, 0.0))            # anchor.overview
D_END = 31 * math.tan(16 * D2R) / math.tan(17 * D2R)
POSE0 = dict(tgt=Vector((0.0, 1.8, 0.0)), d=52.0, az=-58.0, el=27.0, fov=38.0)
POSE1 = dict(tgt=TGT_END, d=D_END, az=-32.0, el=38.0, fov=34.0)


def elevated(c, d, az, el):   # identical to js/scene.js elevated()
    return Vector((c.x + d * math.cos(el * D2R) * math.sin(az * D2R), c.y + d * math.sin(el * D2R), c.z + d * math.cos(el * D2R) * math.cos(az * D2R)))


def three_to_blender(v):
    return Vector((v.x, -v.z, v.y))


def ease(t):   # smootherstep, but finishing with gentle velocity so the dissolve into the live (still) scene is seamless
    return t * t * t * (t * (t * 6 - 15) + 10)


def pose(t):
    k = ease(t)
    P = {key: (POSE0[key] * (1 - k) + POSE1[key] * k) if not isinstance(POSE0[key], Vector) else POSE0[key].lerp(POSE1[key], k) for key in POSE0}
    pos = elevated(P['tgt'], P['d'], P['az'], P['el'])
    return pos, P['tgt'], P['fov']


bpy.ops.wm.open_mainfile(filepath=os.path.join(BLD, 'out', 'site.blend'))
for o in bpy.data.objects:
    o.hide_render = False
# app default pose for the array (S1 starts with tilt 22, facing south)
bpy.data.objects['array.table'].rotation_euler = (22 * D2R, 0, 0)
rp = bpy.data.objects['array.legs.rear']; t = 22 * D2R
rp.location.y = -1.139 + 1.75 * math.cos(t) + 0.081 * math.sin(t)
rp.scale.z = (1.75 * math.sin(t) - 0.081 * math.cos(t)) - rp.location.z
for o in [o for o in bpy.data.objects if o.type == 'LIGHT']:
    bpy.data.objects.remove(o)
HDR = '/home/claude/hdri_src/ph_golden_industrial_sunset_02_puresky_2k.hdr'   # Poly Haven CC0 (not copied into assets/)
if os.path.exists(HDR):
    setup_hdri(HDR, 255, 12, u_sun=0.60, strength=float(A[A.index('--hdri') + 1]) if '--hdri' in A else 0.6,
               sun_strength=5.0, sun_color=(1.0, 0.70, 0.46), exposure=-0.45)
else:
    setup_world(12, 255, exposure=-0.55, sun_color=(1.0, 0.70, 0.46), strength=1.1)   # golden preset
cycles(SPP, (1280, 720))
bpy.context.scene.cycles.max_bounces = 3
s = bpy.context.scene
s.cycles.use_adaptive_sampling = True
s.cycles.adaptive_threshold = 0.08
s.render.use_persistent_data = True
s.render.image_settings.file_format = 'JPEG'; s.render.image_settings.quality = 92
cd = bpy.data.cameras.new('intro'); cd.sensor_fit = 'VERTICAL'; cd.clip_start = 0.05; cd.clip_end = 1500
cam = bpy.data.objects.new('intro', cd); s.collection.objects.link(cam); s.camera = cam

t0 = time.time()
frames = [0, NF - 1] if TEST else range(NF)
for i in frames:
    out = os.path.join(FR, f'f{i:04d}.jpg')
    if os.path.exists(out) and not TEST:
        continue
    pos, tgt, fov = pose(i / (NF - 1))
    pb, tb = three_to_blender(pos), three_to_blender(tgt)
    cam.location = pb
    cam.rotation_euler = (tb - pb).to_track_quat('-Z', 'Y').to_euler()
    cd.angle_y = fov * D2R
    s.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print(f'frame {i}/{NF - 1}  {time.time() - t0:6.0f}s', flush=True)

pos, tgt, fov = pose(1.0)
json.dump({'pos': [round(v, 4) for v in pos], 'tgt': [round(v, 4) for v in tgt], 'fov': fov, 'pose': 'wide',
           'note': 'three.js world coords (Y up). Equals elevated(anchor.overview, 31*tan16/tan17, -32, 38), fov 34 (vertical). '
                   'Array at tilt 22, azimuth 0; golden sun az 255 el 12.'},
          open(os.path.join(VID, 'intro_end_pose.json'), 'w'), indent=1)
if not TEST:
    mp4 = os.path.join(VID, 'intro.mp4')
    cmd = ['ffmpeg', '-y', '-framerate', str(FPS_R), '-i', os.path.join(FR, 'f%04d.jpg'),
           '-vf', f"minterpolate=fps={FPS_OUT}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1,format=yuv420p",
           '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-maxrate', '5M', '-bufsize', '10M', '-movflags', '+faststart', '-an', mp4]
    subprocess.run(cmd, check=True)
    subprocess.run(['ffmpeg', '-y', '-i', os.path.join(FR, 'f0000.jpg'), '-q:v', '3', os.path.join(VID, 'intro_poster.jpg')], check=True)
    # last frame too, so the app can verify the dissolve match
    subprocess.run(['ffmpeg', '-y', '-i', os.path.join(FR, f'f{NF - 1:04d}.jpg'), '-q:v', '3', os.path.join(VID, 'intro_last.jpg')], check=True)
    print('VIDEO', mp4, os.path.getsize(mp4) / 1e6, 'MB')
print('INTRO DONE', round(time.time() - t0), 's')
