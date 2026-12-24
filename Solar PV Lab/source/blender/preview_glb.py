"""Quick look at an exported glb: python preview_glb.py file.glb out.jpg camx camy camz tx ty tz [lens] [samples] [w h]
Coordinates in Blender Z-up (after import). For checking exports, not final renders."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from lib import reset
from render_lib import setup_world, camera, cycles, render

a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
glb, out = a[0], a[1]
loc = tuple(map(float, a[2:5])); tgt = tuple(map(float, a[5:8]))
lens = float(a[8]) if len(a) > 8 else 35
spp = int(a[9]) if len(a) > 9 else 12
res = (int(a[10]), int(a[11])) if len(a) > 11 else (640, 360)
reset()
bpy.ops.import_scene.gltf(filepath=glb)
# ground
if not os.environ.get("NOGROUND"): bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -0.001))
setup_world(40, 150)
cycles(spp, res)
render(camera('cam', loc, tgt, lens), out)
