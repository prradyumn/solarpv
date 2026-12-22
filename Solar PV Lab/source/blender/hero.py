"""Exploded-view module -> assets/models/module_hero.glb  (scene "Inside a module")
One module at origin, glass up (+Y glTF), authored assembled. Layer meshes named hero.* (see manifest).
Run: python blender/hero.py [--blend out.blend]
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from lib import reset, export_glb, MODELS
import module as MOD

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]

if __name__ == '__main__':
    reset()
    MOD.build_hero()
    if '--blend' in ARGS:
        bpy.ops.wm.save_as_mainfile(filepath=ARGS[ARGS.index('--blend') + 1])
    export_glb(os.path.join(MODELS, 'module_hero.glb'))
