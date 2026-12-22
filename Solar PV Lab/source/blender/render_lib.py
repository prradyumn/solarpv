"""Lighting / camera / Cycles helpers for review renders (CPU, 2 cores)."""
import math, os
import bpy
from mathutils import Vector


SUN_COLOR = (1.0, 0.885, 0.78)   # ~5500 K


def setup_world(sun_elev=48, sun_az=160, strength=1.0, exposure=-1.0, sun_color=None):
    """Nishita sky + matching sun lamp. sun_az: compass degrees (0=N, 90=E, 180=S). Blender +Y = north."""
    s = bpy.context.scene
    w = bpy.data.worlds.new('sky') if not s.world else s.world
    s.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground')
    sky = nt.nodes.new('ShaderNodeTexSky')
    try:
        sky.sky_type = 'NISHITA'
    except Exception:
        try:
            sky.sky_type = 'MULTIPLE_SCATTERING'
        except Exception:
            pass
    # Blender sky: sun_rotation measured from +X? In Blender the Nishita sun_rotation=0 points to -Y... we
    # align by matching the sun lamp direction below and computing rotation from +Y (north) clockwise.
    try:
        sky.sun_elevation = math.radians(sun_elev)
        sky.sun_rotation = math.radians(sun_az % 360)  # verified: rotation 0 = +Y (north), 90 = +X (east)
        sky.sun_disc = False
        sky.altitude = 50
        sky.air_density = 1.2
        sky.dust_density = 2.0
    except Exception as e:
        print('sky props', e)
    bg.inputs['Strength'].default_value = 0.12 * strength
    nt.links.new(sky.outputs[0], bg.inputs[0])
    nt.links.new(bg.outputs[0], out.inputs[0])
    # sun lamp
    ld = bpy.data.lights.new('sun', 'SUN')
    ld.energy = 4.6 * strength
    ld.angle = math.radians(0.6)
    ld.color = sun_color or SUN_COLOR
    lo = bpy.data.objects.new('sun', ld)
    s.collection.objects.link(lo)
    # direction from ground to sun
    az = math.radians(sun_az); el = math.radians(sun_elev)
    d = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
    lo.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    s.view_settings.view_transform = 'AgX'
    try:
        s.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        try:
            s.view_settings.look = 'Medium High Contrast'
        except Exception:
            pass
    s.view_settings.exposure = exposure
    return lo


def camera(name, loc, target, lens=35):
    cd = bpy.data.cameras.new(name)
    cd.lens = lens
    cd.clip_start = 0.02
    cd.clip_end = 2000
    co = bpy.data.objects.new(name, cd)
    bpy.context.scene.collection.objects.link(co)
    co.location = loc
    co.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    return co


def cycles(samples=24, res=(1280, 720)):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = True
    s.cycles.adaptive_threshold = 0.05
    s.cycles.use_denoising = True
    try:
        s.cycles.denoiser = 'OPENIMAGEDENOISE'
    except Exception:
        pass
    s.cycles.max_bounces = 4
    s.cycles.diffuse_bounces = 2
    s.cycles.glossy_bounces = 2
    s.cycles.transmission_bounces = 2
    s.cycles.transparent_max_bounces = 6
    s.cycles.caustics_reflective = False
    s.cycles.caustics_refractive = False
    s.render.resolution_x, s.render.resolution_y = res
    s.render.resolution_percentage = 100
    s.render.image_settings.file_format = 'JPEG'
    s.render.image_settings.quality = 90
    s.render.threads_mode = 'FIXED'
    s.render.threads = 2


def render(cam, path):
    s = bpy.context.scene
    s.camera = cam
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print('RENDERED', path)


def setup_hdri(path, sun_az, sun_el, u_sun=0.60, strength=1.0, sun_strength=4.6, sun_color=None, exposure=-1.0):
    """Poly Haven equirect HDRI as world, rotated so its sun (at u_sun) sits at compass azimuth sun_az; plus a sun lamp.
    Cycles equirect: u = (pi - atan2(y, x)) / 2pi  ->  native sun compass azimuth = 90 + (u_sun - 0.5) * 360."""
    s = bpy.context.scene
    w = s.world or bpy.data.worlds.new('hdri'); s.world = w
    w.use_nodes = True; nt = w.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld'); bg = nt.nodes.new('ShaderNodeBackground')
    tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); env = nt.nodes.new('ShaderNodeTexEnvironment')
    env.image = bpy.data.images.load(path)
    az0 = 90 + (u_sun - 0.5) * 360
    mp.inputs['Rotation'].default_value = (0, 0, math.radians(sun_az - az0))
    nt.links.new(tc.outputs['Generated'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], env.inputs['Vector'])
    nt.links.new(env.outputs['Color'], bg.inputs['Color']); nt.links.new(bg.outputs[0], out.inputs[0])
    bg.inputs['Strength'].default_value = strength
    ld = bpy.data.lights.new('sun', 'SUN'); ld.energy = sun_strength; ld.angle = math.radians(0.6)
    ld.color = sun_color or SUN_COLOR
    lo = bpy.data.objects.new('sun', ld); s.collection.objects.link(lo)
    az = math.radians(sun_az); el = math.radians(sun_el)
    d = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
    lo.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    s.view_settings.view_transform = 'AgX'
    try:
        s.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        pass
    s.view_settings.exposure = exposure
    return lo
