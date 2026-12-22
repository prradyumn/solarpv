"""ITI rooftop site -> assets/models/site.glb  (see contracts/scene-manifest.md)

Blender frame: Z-up, +X east, +Y north (exporter maps to glTF +Y up, -Z north).
Run:  python blender/site.py [--ao] [--no-export] [--blend out.blend]
"""
import math, os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector, Matrix
from lib import (use_vertex_color, MB, add_box, add_rbox, add_cyl, add_lathe, add_tube, add_extrude, fillet_poly, bezier_pts, rounded_rect,
                 mat, obj_from_mesh, empty, export_glb, reset, TEX, MODELS, BLD, add_gltf_ao)
import module as MOD
from module import mc4, frame_to

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
DO_AO = '--ao' in ARGS
RNG = random.Random(4)

RX, RY = 9.0, 7.0          # roof half extents
PT = 0.23                  # parapet thickness
PH = 1.0                   # parapet height incl. coping
IX, IY = RX - PT, RY - PT  # inner faces
BASE_Z = 0.45
TILT_AXIS_Y = -MOD.L / 2   # table origin offset from base (front edge), Blender -Y = south
MOD_PITCH = MOD.W + 0.02

# stair room footprint (NW)
SX0, SX1, SY0, SY1, SH = -IX, -4.3, 2.6, IY, 2.6

T = lambda n: os.path.join(TEX, n)


# ----------------------------------------------------------------------------- materials
def materials():
    M = dict(
        concrete=mat('concrete_screed', (1, 1, 1), tex=T('concrete_color.png'), tex_rough=T('concrete_orm.png')),
        plaster=mat('plaster_cream', (1, 1, 1), tex=T('plaster_color.png'), tex_rough=T('plaster_orm.png')),
        plaster2=mat('plaster_grey', (1, 1, 1), tex=T('plaster2_color.png'), tex_rough=T('plaster2_orm.png')),
        membrane=mat('membrane_coat', (1, 1, 1), tex=T('membrane_color.png'), tex_rough=T('membrane_orm.png')),
        galv=mat('galvanised_steel', (1, 1, 1), tex=T('galv_color.png'), tex_rough=T('galv_orm.png')),
        alu=mat('aluminium_rail', (0.78, 0.79, 0.80), metal=1.0, rough=0.38),
        bolt=mat('steel_bolt', (0.62, 0.62, 0.62), metal=1.0, rough=0.35),
        tank=mat('tank_black_pe', (0.03, 0.03, 0.032), rough=0.62),
        pvc=mat('pvc_grey', (0.55, 0.56, 0.56), rough=0.5),
        pvcw=mat('pvc_white', (0.82, 0.82, 0.8), rough=0.45),
        door=mat('door_paint', (0.16, 0.24, 0.30), metal=0.3, rough=0.55),
        steelp=mat('steel_paint_grey', (0.32, 0.33, 0.34), metal=0.4, rough=0.6),
        inv=mat('inverter_body', (0.80, 0.81, 0.81), metal=0.2, rough=0.42),
        fins=mat('heatsink_alu', (0.42, 0.43, 0.45), metal=1.0, rough=0.45),
        invfront=mat('inverter_front', (1, 1, 1), rough=0.4, tex=T('inverter_front_nb.png')),   # Nano Banana Pro fascia (cropped)
        display=mat('inverter_display', (0.015, 0.03, 0.035), rough=0.15, emit=((0.02, 0.06, 0.07), 1.0)),
        encl=mat('enclosure_grey', (0.70, 0.71, 0.70), rough=0.5),
        smoked=mat('smoked_cover', (0.09, 0.095, 0.095), rough=0.28, alpha=0.45),   # dusty polycarbonate
        din=mat('din_white', (0.9, 0.9, 0.88), rough=0.5),
        dind=mat('din_dark', (0.12, 0.12, 0.13), rough=0.5),
        warn=mat('warn_label', (1, 1, 1), rough=0.5, tex=T('warn_label.png')),
        meter=mat('meter_face', (1, 1, 1), rough=0.3, tex=T('meter_face.png')),
        cable=mat('dc_cable', (0.02, 0.02, 0.022), rough=0.45),
        red=mat('sleeve_red', (0.6, 0.05, 0.03), rough=0.5),
        blue=mat('sleeve_blue', (0.03, 0.12, 0.5), rough=0.5),
        mc4=mat('pv_mc4', (0.025, 0.025, 0.028), rough=0.38),
        castiron=mat('cast_iron', (0.13, 0.13, 0.13), metal=0.5, rough=0.7),
        ground=mat('street_ground', (0.32, 0.30, 0.27), rough=0.95),
        tree=mat('tree_foliage', (0.12, 0.2, 0.07), rough=0.85),
        bark=mat('tree_bark', (0.18, 0.14, 0.1), rough=0.9),
        glassw=mat('window_glass', (0.05, 0.06, 0.07), rough=0.08, metal=0.0),
        rubber=mat('rubber_black', (0.03, 0.03, 0.03), rough=0.8),
        yellow=mat('isolator_yellow', (0.85, 0.62, 0.05), rough=0.5),
        redk=mat('isolator_red', (0.6, 0.06, 0.04), rough=0.45),
        green=mat('led_green', (0.1, 0.6, 0.2), emit=((0.1, 0.9, 0.3), 2.0)),
    )
    for i, c in enumerate(SURR_COLS):
        M[f'nb{i}'] = mat(f'neighbour_wall_{i}', c, rough=0.9)
    M['win'] = mat('neighbour_window', (0.035, 0.04, 0.045), rough=0.25)
    M['dish'] = mat('neighbour_dish', (0.6, 0.6, 0.6), rough=0.5, metal=0.3)
    return M


def umat(base, name):
    """Unique copy of a material (needed for per-object baked AO)."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = base.copy(); m.name = name
    return m


def mk(name, mb, mats, parent=None, loc=(0, 0, 0), uv_scale=0.5, sharp=40, auto_uv=True):
    me = mb.mesh(name + '_mesh', mats, uv_scale=uv_scale, sharp_angle=sharp, auto_uv=auto_uv)
    return obj_from_mesh(name, me, parent, loc)


# ----------------------------------------------------------------------------- roof
_SRNG = random.Random(21)
_BLOBS = [(_SRNG.uniform(-IX, IX), _SRNG.uniform(-IY, IY), _SRNG.uniform(1.2, 4.0), _SRNG.uniform(-0.10, 0.14)) for _ in range(26)]
_WAVES = [(_SRNG.uniform(0, 6.28), _SRNG.uniform(0.15, 0.6), _SRNG.uniform(0, 6.28)) for _ in range(6)]
DRAINS = [(-(IX - 0.22), -(IY - 0.22)), (IX - 0.22, -(IY - 0.22)), (IX - 0.22, IY - 0.22), (IX - 0.22, 0.0)]


def stain(x, y):
    """Large-scale weathering on the roof screed (multiplier, warm-dark). Non-repeating."""
    v = 1.0
    for bx, by, r, a in _BLOBS:
        v -= a * math.exp(-((x - bx) ** 2 + (y - by) ** 2) / (r * r))
    wob = sum(0.12 * math.sin(f * (x if k % 2 else y) + ph) for k, (ph, f, _) in enumerate(_WAVES))
    # water marks along the parapet: damp band + tide line
    d = min(IX - abs(x), IY - abs(y))
    w = 0.55 + 0.25 * wob
    if d < w:
        v *= 0.80 + 0.12 * (d / w)
    v *= 1 - 0.10 * math.exp(-((d - w) / 0.05) ** 2)
    # ponding around drains (rain runs to them)
    for dx, dy in DRAINS:
        r2 = (x - dx) ** 2 + (y - dy) ** 2
        v *= 1 - 0.32 * math.exp(-r2 / 0.8) - 0.10 * math.exp(-r2 / 6.0)
    # tank drip / overflow stain
    v *= 1 - 0.25 * math.exp(-((x - 6.3) ** 2 + (y - 3.7) ** 2) / 1.2)
    # foot traffic path (door -> array -> inverter): slightly lighter, worn
    if -9 < x < -3.5 and abs(y - 1.6) < 0.6:
        v *= 1.05
    v = max(0.45, min(1.08, v))
    return (min(1.0, v), min(1.0, v * 0.985), min(1.0, v * 0.955))


def build_roof(M):
    keys = ['concrete', 'plaster', 'membrane', 'coping', 'castiron', 'pvcw', 'joint', 'parapet']
    mats = [umat(M['concrete'], 'roof_concrete'), umat(M['plaster2'], 'roof_plaster'), umat(M['membrane'], 'roof_membrane'),
            umat(M['concrete'], 'roof_coping'), M['castiron'], M['pvcw'], mat('roof_joint', (0.07, 0.065, 0.06), rough=0.9),
            mat('roof_parapet', (1, 1, 1), tex=T('parapet_color.png'), tex_rough=T('parapet_orm.png'))]
    use_vertex_color(mats[0])
    K = {k: i for i, k in enumerate(keys)}
    mb = MB()
    # slab (top at 0) — screed floor as a 0.25 m grid carrying large-scale staining in vertex colour
    nx, ny = 70, 54
    verts, cols, faces = [], [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x = -IX + 2 * IX * i / nx; y = -IY + 2 * IY * j / ny
            verts.append((x, y, 0.0)); cols.append(stain(x, y))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append([a, a + 1, a + nx + 2, a + nx + 1])
    mb.add(verts, faces, K['concrete'], colors=cols)
    # screed panel joints (sealed grooves every ~1.5 m)
    nx, ny = 12, 9
    for i in range(1, nx):
        x = -IX + 2 * IX * i / nx
        mb.add([(x - 0.006, -IY, 0.0006), (x + 0.006, -IY, 0.0006), (x + 0.006, IY, 0.0006), (x - 0.006, IY, 0.0006)], [[0, 1, 2, 3]], K['joint'])
    for j in range(1, ny):
        y = -IY + 2 * IY * j / ny
        mb.add([(-IX, y - 0.006, 0.0007), (IX, y - 0.006, 0.0007), (IX, y + 0.006, 0.0007), (-IX, y + 0.006, 0.0007)], [[0, 1, 2, 3]], K['joint'])
    # slab edge band + outer walls of the building (two floors below)
    add_box(mb, (-RX - 0.05, -RY - 0.05, -0.18), (RX + 0.05, RY + 0.05, -0.02), K["coping"])
    for (a, b) in [((-RX, -RY, -7.2), (RX, -RY + PT, -0.18)), ((-RX, RY - PT, -7.2), (RX, RY, -0.18)),
                   ((-RX, -RY + PT, -7.2), (-RX + PT, RY - PT, -0.18)), ((RX - PT, -RY + PT, -7.2), (RX, RY - PT, -0.18))]:
        add_box(mb, (a[0], a[1], a[2]), (b[0], b[1], b[2]), K['plaster'])
    # floor slab band at -3.6 (floor line)
    add_box(mb, (-RX - 0.04, -RY - 0.04, -3.75), (RX + 0.04, RY + 0.04, -3.6), K['coping'])
    # parapet walls (inner face, outer face, under coping)
    ph = PH - 0.075
    walls = [((-RX, -RY, 0), (RX, -RY + PT, ph)), ((-RX, RY - PT, 0), (RX, RY, ph)),
             ((-RX, -RY + PT, 0), (-RX + PT, RY - PT, ph)), ((RX - PT, -RY + PT, 0), (RX, RY - PT, ph))]
    inner = [(IX, -IY), (-IX, -IY), (-IX, IY), (IX, IY), (IX, -IY)]        # CW -> faces point inward
    outer = [(-RX, -RY), (RX, -RY), (RX, RY), (-RX, RY), (-RX, -RY)]       # CCW -> faces point outward
    for ring in (inner, outer):
        u = 0.0
        for a, b in zip(ring[:-1], ring[1:]):
            L = (Vector(b) - Vector(a)).length
            mb.add([(a[0], a[1], 0), (b[0], b[1], 0), (b[0], b[1], ph), (a[0], a[1], ph)], [[0, 1, 2, 3]], K['parapet'],
                   uvs=[[(u / 2.0, 0), ((u + L) / 2.0, 0), ((u + L) / 2.0, 1), (u / 2.0, 1)]])
            u += L
    # coping: 300 mm wide, 75 mm thick, 35 mm drip overhang each side, mitred ring
    ov = 0.035
    prof = [(-ov, 0), (PT + ov, 0), (PT + ov, 0.06), (PT / 2, 0.075), (-ov, 0.065)]
    prof = fillet_poly(prof, 0.008, 2, idx={2, 3, 4})
    for length, rot, tr in [(2 * RX, 0, (0, -RY, ph)), (2 * RY, 90, (RX, 0, ph)), (2 * RX, 180, (0, RY, ph)), (2 * RY, 270, (-RX, 0, ph))]:
        b = MB()
        add_extrude(b, [prof], -length / 2 - ov, length / 2 + ov, mat=K['coping'], smooth=False, mitre=True)
        mb.merge(b, m=Matrix.Translation(tr) @ Matrix.Rotation(math.radians(rot), 4, 'Z'))
    # membrane: elastomeric coat turned up 300 mm on the inner parapet faces + cove fillet at the junction
    up, e = 0.30, 0.004
    for length, rot, tr in [(2 * IX, 0, (0, -IY, 0)), (2 * IY, 90, (IX, 0, 0)), (2 * IX, 180, (0, IY, 0)), (2 * IY, 270, (-IX, 0, 0))]:
        b = MB()
        cove = [(0, 0), (0.07, 0), (0.07, 0.004), (0.03, 0.012), (0.012, 0.03), (e, 0.07), (e, up), (0, up)]
        add_extrude(b, [cove], -length / 2, length / 2, mat=K['membrane'], smooth=False, mitre=True)
        mb.merge(b, m=Matrix.Translation(tr) @ Matrix.Rotation(math.radians(rot), 4, 'Z'))
    # membrane sheet over the floor (thin, slightly inset), patched look comes from texture
    # rainwater outlets (khurra) at SW and SE corners: grating + spout through parapet
    for sx, sy in ((-1, -1), (1, -1), (1, 1), (1, 0)):
        cx, cy = sx * (IX - 0.22), sy * (IY - 0.22)
        out = Vector((sx, 0, 0)) if sy == 0 else Vector((0, sy, 0))
        add_box(mb, (cx - 0.2, cy - 0.2, 0.003), (cx + 0.2, cy + 0.2, 0.006), K['coping'])
        add_cyl(mb, 0.09, 0.008, 16, K['castiron'], m=Matrix.Translation((cx, cy, 0.004)))
        for k in range(-3, 4):
            add_box(mb, (cx - 0.085, cy + k * 0.022 - 0.004, 0.012), (cx + 0.085, cy + k * 0.022 + 0.004, 0.016), K['castiron'])
        # spout outside the south parapet
        sp = Vector((cx, cy, 0.05)) + out * 0.2 if sy == 0 else Vector((cx, sy * (RY - 0.05), 0.05))
        if sy == 0:
            sp = Vector((sx * (RX - 0.05), cy, 0.05))
        m = frame_to(sp, out + Vector((0, 0, -0.15)))
        add_cyl(mb, 0.05, 0.35, 12, K['pvcw'], m=m)
        # down-take pipe on the facade
        dp = sp + out * 0.3
        add_cyl(mb, 0.05, 7.0, 12, K['pvcw'], m=Matrix.Translation((dp.x, dp.y, -6.9)))
    o = mk('site.roof', mb, mats, uv_scale=0.3)
    return o


# ----------------------------------------------------------------------------- water tank (NE)
def build_tank(M):
    keys = ['tank', 'steel', 'concrete', 'pvc', 'pvcw']
    mats = [umat(M['tank'], 'tank_pe'), umat(M['steelp'], 'tank_stand_paint'), umat(M['concrete'], 'tank_concrete'), M['pvc'], M['pvcw']]
    K = {k: i for i, k in enumerate(keys)}
    mb = MB()
    cx, cy = 6.0, 4.5
    sh = 1.8   # stand height
    r = 0.68   # tank radius (approx 2000 L)
    # pedestals + stand legs (L-angles approximated by 2 plates)
    leg = 0.62
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = cx + sx * leg, cy + sy * leg
            add_rbox(mb, 0.3, 0.3, 0.15, r=0.01, seg=1, mat=K['concrete'], center=(x, y, 0), bevel_z=0.01)
            a = 0.05; t = 0.006
            add_box(mb, (x - a / 2, y - a / 2, 0.15), (x + a / 2, y - a / 2 + t, sh), K['steel'])
            add_box(mb, (x - a / 2, y - a / 2, 0.15), (x - a / 2 + t, y + a / 2, sh), K['steel'])
            add_box(mb, (x - 0.08, y - 0.08, 0.15), (x + 0.08, y + 0.08, 0.158), K['steel'])
    # horizontal ring beams at 0.6, 1.2 and top frame + diagonal braces
    for z in (0.65, 1.25, sh - 0.05):
        for sx in (-1, 1):
            x = cx + sx * leg
            add_box(mb, (x - 0.025, cy - leg, z), (x + 0.025, cy + leg, z + 0.05), K['steel'])
            y = cy + sx * leg
            add_box(mb, (cx - leg, y - 0.025, z), (cx + leg, y + 0.025, z + 0.05), K['steel'])
    # top platform flats
    for k in range(-3, 4):
        add_box(mb, (cx - leg, cy + k * 0.18 - 0.02, sh), (cx + leg, cy + k * 0.18 + 0.02, sh + 0.008), K['steel'])
    # diagonal braces (flat bars)
    for side in range(4):
        rot = Matrix.Rotation(math.radians(90 * side), 4, 'Z')
        for (z0, z1, flip) in ((0.2, 0.65, 1), (0.7, 1.25, -1)):
            p0 = Vector((-leg * flip, -leg, z0)); p1 = Vector((leg * flip, -leg, z1))
            P = [rot @ p0 + Vector((cx, cy, 0)), rot @ p1 + Vector((cx, cy, 0))]
            add_tube(mb, P, 0.012, seg=4, mat=K['steel'], smooth=False)
    # ribbed polyethylene tank: lathe profile with horizontal ribs + domed top + lid
    prof = [(0.0, 0.0), (r - 0.06, 0.0), (r - 0.01, 0.02), (r, 0.06)]
    h = 1.35
    nrib = 6
    for k in range(nrib):
        z0 = 0.08 + k * (h - 0.25) / nrib
        z1 = z0 + (h - 0.25) / nrib
        prof += [(r, z0 + 0.02), (r + 0.018, z0 + 0.04), (r + 0.018, z1 - 0.04), (r, z1 - 0.02)]
    prof += [(r, h - 0.15), (r - 0.06, h - 0.06), (r - 0.25, h), (0.2, h + 0.04), (0.2, h + 0.06), (0.21, h + 0.07),
             (0.21, h + 0.12), (0.19, h + 0.14), (0.0, h + 0.14)]
    add_lathe(mb, prof, 36, K['tank'], m=Matrix.Translation((cx, cy, sh + 0.008)), cap_bottom=False, cap_top=False)
    # lid ribs
    for k in range(12):
        a = 2 * math.pi * k / 12
        m = Matrix.Translation((cx + 0.2 * math.cos(a), cy + 0.2 * math.sin(a), sh + 0.008 + h + 0.07)) @ Matrix.Rotation(a, 4, 'Z')
        add_box(mb, (-0.008, -0.01, 0), (0.008, 0.01, 0.05), K['tank'], m=m)
    # pipes: outlet from tank bottom down the stand and along the roof to the stair room; inlet up the side
    zt = sh + 0.01
    out_pts = [(cx - 0.3, cy - 0.3, zt), (cx - 0.3, cy - 0.3, sh - 0.25), (cx - 0.55, cy - 0.55, 0.5), (cx - 0.6, cy - 0.6, 0.08),
               (cx - 1.5, cy - 0.6, 0.08), (SX1 + 0.6, cy - 0.6, 0.08)]
    add_tube(mb, bezier_pts(out_pts, 4), 0.022, seg=10, mat=K['pvc'])
    in_pts = [(cx + 0.45, cy + 0.25, sh + h - 0.05), (cx + 0.75, cy + 0.25, sh + h - 0.1), (cx + 0.8, cy + 0.25, sh),
              (cx + 0.8, cy + 0.25, 0.08), (cx + 0.8, IY - 0.15, 0.08), (cx + 0.8, IY - 0.15, 0.5)]
    add_tube(mb, bezier_pts(in_pts, 4), 0.016, seg=10, mat=K['pvcw'])
    # overflow
    add_tube(mb, [(cx + 0.3, cy - 0.62, sh + h - 0.2), (cx + 0.3, cy - 0.9, sh + h - 0.2), (cx + 0.3, cy - 0.95, 0.1)], 0.016, seg=8, mat=K['pvcw'])
    # small pipe-supports blocks
    for x in (cx - 1.5, cx - 3.0, SX1 + 0.8):
        add_box(mb, (x - 0.06, cy - 0.68, 0), (x + 0.06, cy - 0.52, 0.06), K['concrete'])
    o = mk('site.tank', mb, mats, uv_scale=1.0)
    return o


# ----------------------------------------------------------------------------- stair room (NW)
def build_stair(M):
    keys = ['plaster', 'concrete', 'door', 'steel', 'glass', 'membrane']
    mats = [umat(M['plaster'], 'stair_plaster'), umat(M['concrete'], 'stair_concrete'), umat(M['door'], 'stair_door'),
            umat(M['steelp'], 'stair_steel'), M['glassw'], umat(M['membrane'], 'stair_membrane')]
    K = {k: i for i, k in enumerate(keys)}
    mb = MB()
    x0, x1, y0, y1, h = SX0, SX1, SY0, SY1, SH
    t = 0.23
    # walls with door opening on the south face (x -8.25..-7.3) and a ventilator on the east face
    dx0, dx1, dh = -8.25, -7.3, 2.1
    add_box(mb, (x0, y0, 0), (dx0, y0 + t, h), K['plaster'])
    add_box(mb, (dx1, y0, 0), (x1, y0 + t, h), K['plaster'])
    add_box(mb, (dx0, y0, dh), (dx1, y0 + t, h), K['plaster'])
    vy0, vy1, vz0, vz1 = 4.2, 5.0, 1.7, 2.2
    add_box(mb, (x1 - t, y0 + t, 0), (x1, vy0, h), K['plaster'])
    add_box(mb, (x1 - t, vy1, 0), (x1, y1, h), K['plaster'])
    add_box(mb, (x1 - t, vy0, 0), (x1, vy1, vz0), K['plaster'])
    add_box(mb, (x1 - t, vy0, vz1), (x1, vy1, h), K['plaster'])
    # (west & north walls coincide with the parapet: extend parapet up to room height)
    add_box(mb, (x0 - PT, y0, PH), (x0, y1 + PT, h), K['plaster'])
    add_box(mb, (x0, y1, PH), (x1, y1 + PT, h), K['plaster'])
    add_box(mb, (x0, y1 - 0.01, 0), (x1, y1, PH), K['plaster'])
    # roof slab with overhang (chajja) on south + small parapet
    add_box(mb, (x0 - PT - 0.05, y0 - 0.6, h), (x1 + 0.3, y1 + PT + 0.05, h + 0.12), K['concrete'])
    for a, b in [((x0 - PT - 0.05, y0 - 0.6, h + 0.12), (x1 + 0.3, y0 - 0.5, h + 0.3)),
                 ((x1 + 0.2, y0 - 0.5, h + 0.12), (x1 + 0.3, y1 + PT + 0.05, h + 0.3)),
                 ((x0 - PT - 0.05, y1 + PT - 0.05, h + 0.12), (x1 + 0.3, y1 + PT + 0.05, h + 0.3)),
                 ((x0 - PT - 0.05, y0 - 0.5, h + 0.12), (x0 - PT + 0.05, y1 + PT - 0.05, h + 0.3))]:
        add_box(mb, a, b, K['plaster'])
    # door frame (steel) + door leaf (flush steel, slightly ajar = closed here) + handle
    f = 0.05
    add_box(mb, (dx0, y0 - 0.01, 0), (dx0 + f, y0 + t, dh), K['steel'])
    add_box(mb, (dx1 - f, y0 - 0.01, 0), (dx1, y0 + t, dh), K['steel'])
    add_box(mb, (dx0, y0 - 0.01, dh - f), (dx1, y0 + t, dh), K['steel'])
    add_box(mb, (dx0 + f, y0 + 0.02, 0.01), (dx1 - f, y0 + 0.06, dh - f), K['door'])
    for zz in (0.5, 1.4):   # panel stiffener lines
        add_box(mb, (dx0 + f + 0.06, y0 + 0.012, zz), (dx1 - f - 0.06, y0 + 0.02, zz + 0.03), K['door'])
    add_box(mb, (dx1 - f - 0.12, y0 + 0.0, 1.0), (dx1 - f - 0.1, y0 + 0.02, 1.12), K['steel'])
    add_box(mb, (dx1 - f - 0.17, y0 - 0.04, 1.05), (dx1 - f - 0.08, y0 - 0.02, 1.07), K['steel'])
    # door threshold step
    add_box(mb, (dx0 - 0.1, y0 - 0.35, 0), (dx1 + 0.1, y0 + 0.02, 0.15), K['concrete'])
    # ventilator louvres (glass) + steel frame
    add_box(mb, (x1 - 0.12, vy0, vz0), (x1 - 0.1, vy1, vz1), K['glass'])
    for k in range(5):
        zz = vz0 + 0.05 + k * 0.1
        add_box(mb, (x1 - 0.1, vy0, zz), (x1 - 0.02, vy1, zz + 0.012), K['steel'])
    # membrane turn-up around the room base
    add_box(mb, (x1 - 0.005, y0, 0), (x1 + 0.004, y1 - 0.01, 0.3), K['membrane'])
    add_box(mb, (dx1, y0 - 0.004, 0), (x1 + 0.004, y0 + 0.005, 0.3), K['membrane'])
    add_box(mb, (x0, y0 - 0.004, 0), (dx0 - 0.1, y0 + 0.005, 0.3), K['membrane'])
    o = mk('site.stair', mb, mats, uv_scale=0.5)
    return o


# ----------------------------------------------------------------------------- array structure
def cprofile(w=0.041, h=0.041, t=0.0025, lip=0.009, open_down=True):
    """Strut channel (C) profile, (d, h) coords centred on d."""
    p = [(-w / 2, 0), (w / 2, 0), (w / 2, h), (w / 2 - lip, h), (w / 2 - lip, h - t), (w / 2 - t, h - t), (w / 2 - t, t),
         (-w / 2 + t, t), (-w / 2 + t, h - t), (-w / 2 + lip, h - t), (-w / 2 + lip, h), (-w / 2, h)]
    if open_down:
        p = [(d, h - z) for d, z in p][::-1]
    return p


def build_array(M):
    base = empty('array.base', (0, 0, BASE_Z), size=0.5)
    table = empty('array.table', (0, TILT_AXIS_Y, 0), base, size=0.4)
    # modules
    ms = MOD.build_module_meshes()
    xs = [(i - 3.5) * MOD_PITCH for i in range(8)]
    mods = []
    for i, x in enumerate(xs):
        mods.append(MOD.place_module(f'array.M{i+1:02d}', ms, table, (x, MOD.L / 2, 0)))
    span = 4 * MOD_PITCH - 0.01   # half array width incl. frame (= 4.606)

    # ---- tilting parts on the table: rails, rafters, clamps (node array.rails)
    mb = MB()
    K = {'alu': 0, 'galv': 1, 'bolt': 2}
    rail_y = [MOD.L / 2 - 0.57, MOD.L / 2 + 0.57]
    rp = cprofile(0.04, 0.04, 0.0022, 0.01, open_down=True)
    for y in rail_y:
        b = MB()
        add_extrude(b, [rp], -span - 0.08, span + 0.08, mat=K['alu'], mitre=False)
        # profile d -> +Y, h -> +Z, place top at z=0
        mb.merge(b, m=Matrix.Translation((0, y, -0.04)))
    frames_x = [-4.3, -2.15, 0.0, 2.15, 4.3]
    rafter = cprofile(0.041, 0.041, 0.0025, 0.009, open_down=False)
    for x in frames_x:
        b = MB()
        add_extrude(b, [rafter], -0.05, MOD.L - 0.05, mat=K['galv'], mitre=False)
        mb.merge(b, m=Matrix.Translation((x, 0, -0.081)) @ Matrix.Rotation(math.radians(90), 4, 'Z') @ Matrix.Translation((0, 0, 0)))
    # clamps: mid clamps at the 7 gaps, end clamps at both ends, per rail
    for y in rail_y:
        for k in range(7):
            gx = (k - 3) * MOD_PITCH
            add_rbox(mb, 0.046, 0.05, 0.007, r=0.003, seg=1, mat=K['alu'], center=(gx, y, MOD.T), bevel_z=0.0015)
            add_box(mb, (gx - 0.008, y - 0.022, 0.0), (gx + 0.008, y + 0.022, MOD.T), K['alu'])
            add_cyl(mb, 0.011, 0.0015, 16, K['bolt'], m=Matrix.Translation((gx, y, MOD.T + 0.007)))
            add_lathe(mb, [(0.0, 0.0), (0.0075, 0.0), (0.0075, 0.005), (0.0, 0.0055)], 6, K['bolt'], m=Matrix.Translation((gx, y, MOD.T + 0.0085)), smooth=False)
        for s in (-1, 1):
            ex = s * (span + 0.012)
            add_rbox(mb, 0.03, 0.05, 0.006, r=0.003, seg=1, mat=K['alu'], center=(ex - s * 0.006, y, MOD.T), bevel_z=0.0015)
            add_box(mb, (ex - 0.006 + s * 0.006, y - 0.025, 0.0), (ex + 0.006 + s * 0.006, y + 0.025, MOD.T + 0.006), K['alu'])
            add_lathe(mb, [(0.0, 0.0), (0.0075, 0.0), (0.0075, 0.005), (0.0, 0.0055)], 6, K['bolt'], m=Matrix.Translation((ex + s * 0.004, y, MOD.T + 0.006)), smooth=False)
    # rail-to-rafter brackets
    for x in frames_x:
        for y in rail_y:
            add_box(mb, (x - 0.03, y - 0.03, -0.044), (x + 0.03, y + 0.03, -0.04), K['galv'])
    mk('array.rails', mb, [M['alu'], M['galv'], M['bolt']], parent=table, uv_scale=2.0)

    # ---- static legs on the base (node array.legs) — authored for tilt 0
    legs = MB()
    K = {'galv': 0, 'concrete': 1, 'bolt': 2}
    zr = -BASE_Z                  # roof level in base space
    ped = 0.15
    ry = TILT_AXIS_Y + REAR_D     # rear post line (base space) at tilt 0
    for x in frames_x:
        for y in (TILT_AXIS_Y, ry):
            add_rbox(legs, 0.32, 0.32, ped, r=0.012, seg=1, mat=K['concrete'], center=(x, y, zr), bevel_z=0.012)
            add_box(legs, (x - 0.08, y - 0.08, zr + ped), (x + 0.08, y + 0.08, zr + ped + 0.008), K['galv'])
            for sx in (-1, 1):
                for sy in (-1, 1):
                    add_lathe(legs, [(0.0, 0.0), (0.009, 0.0), (0.009, 0.008), (0.0045, 0.008), (0.0045, 0.03), (0.0, 0.03)], 6, K['bolt'],
                              m=Matrix.Translation((x + sx * 0.055, y + sy * 0.055, zr + ped + 0.008)), smooth=False)
        # front post (C-channel) up to the pivot + pivot bracket plates on both sides
        b = MB()
        add_extrude(b, [cprofile(0.041, 0.041, 0.0025, 0.009, open_down=False)], zr + ped + 0.008, -0.081, mat=K['galv'], mitre=False)
        legs.merge(b, m=Matrix.Translation((x, TILT_AXIS_Y + 0.0205, 0)) @ Matrix.Rotation(math.radians(-90), 4, 'Y') @ Matrix.Translation((0, -0.0205, 0)))
        for s in (-1, 1):
            add_box(legs, (x + s * 0.0205, TILT_AXIS_Y - 0.035, -0.16), (x + s * 0.0255, TILT_AXIS_Y + 0.05, -0.04), K['galv'])
        add_cyl(legs, 0.007, 0.07, 8, K['bolt'], m=frame_to(Vector((x - 0.035, TILT_AXIS_Y + 0.0, -0.06)), (1, 0, 0)))
    rust_decals(legs, 3, frames_x, (TILT_AXIS_Y, ry), zr, ped)
    o_legs = mk('array.legs', legs, [M['galv'], M['concrete'], M['bolt'], M['rust']], parent=base, uv_scale=2.0)
    # rear posts: separate child, unit height (1 m) mesh, origin at pedestal top -> app may scale/move per tilt
    rear = MB()
    for x in frames_x:
        b = MB()
        add_extrude(b, [cprofile(0.041, 0.041, 0.0025, 0.009, open_down=False)], 0.0, 1.0, mat=0, mitre=False)
        rear.merge(b, m=Matrix.Translation((x, 0.0205, 0)) @ Matrix.Rotation(math.radians(-90), 4, 'Y') @ Matrix.Translation((0, -0.0205, 0)))
    o_rear = mk('array.legs.rear', rear, [M['galv']], parent=o_legs, uv_scale=2.0)
    o_rear.location = (0, ry, zr + ped + 0.008)
    o_rear.scale = (1, 1, REAR_H0)
    return base, table, mods


REAR_D = 1.75                                    # distance of rear post from the tilt axis along the table (m)
REAR_H0 = BASE_Z - 0.15 - 0.008 - 0.081         # rear post height at tilt 0 (pedestal top -> rafter underside)


# ----------------------------------------------------------------------------- BOS (wall equipment, cables)
WALL_Y = SY0          # south face of the stair room (Blender y)
DCDB_X, INV_X = -6.55, -5.55
ACDB_Y, METER_Y = 3.35, 4.0   # on the east face (x = SX1)


def build_inverter(M):
    keys = ['inv', 'fins', 'front', 'rubber', 'bolt', 'yellow', 'redk', 'mc4', 'galv', 'danger']
    K = {k: i for i, k in enumerate(keys)}
    mb = MB()
    w, h, d = 0.46, 0.49, 0.16      # aspect matches the NB fascia crop (0.9375)
    cz = 1.45
    y_wall = WALL_Y
    # wall bracket
    add_box(mb, (-0.18, -0.012, -0.2), (0.18, 0.0, 0.2), K['galv'])
    # body (front face toward -Y = south)
    body = MB()
    add_rbox(body, w, h, d, r=0.025, seg=3, mat=K['inv'], center=(0, 0, 0), bevel_z=0.006)
    # rotate so the box depth runs along -Y: rbox is w(x) x h(y) x d(z) -> map z->-y, y->z
    R = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    mb.merge(body, m=Matrix.Translation((0, -0.03, 0)) @ R)
    # heatsink fins on both sides
    for s in (-1, 1):
        for k in range(6):
            y = -0.045 - k * 0.012
            add_box(mb, (s * w / 2 - (0.0 if s > 0 else 0.028), y - 0.0015 - 0.0, -h / 2 + 0.05), (s * w / 2 + (0.028 if s > 0 else 0.0), y + 0.0015, h / 2 - 0.05), K['fins'])
    # DANGER sticker on the right side face (front strip, clear of the fins)
    sx, ss = w / 2 + 0.0008, 0.072
    mb.add([(sx, -0.115 - ss, -0.02), (sx, -0.115, -0.02), (sx, -0.115, -0.02 + ss * 523 / 512), (sx, -0.115 - ss, -0.02 + ss * 523 / 512)],
           [[0, 1, 2, 3]], K['danger'], uvs=[[(0, 0), (1, 0), (1, 1), (0, 1)]])
    # front membrane panel (texture with legends/LED windows), slightly proud of the front
    fy = -0.03 - d - 0.0015
    pw, ph = w - 0.012, h - 0.012
    mb.add([(-pw / 2, fy, -ph / 2), (pw / 2, fy, -ph / 2), (pw / 2, fy, ph / 2), (-pw / 2, fy, ph / 2)],
           [[0, 1, 2, 3]], K['front'], uvs=[[(0, 0), (1, 0), (1, 1), (0, 1)]])
    # bottom: DC isolator, glands, MC4 inputs, AC connector
    zb = -h / 2
    add_box(mb, (0.08, -0.16, zb - 0.06), (0.16, -0.06, zb), K['inv'])                      # isolator housing
    add_cyl(mb, 0.028, 0.02, 16, K['yellow'], m=frame_to(Vector((0.12, -0.11, zb - 0.06)), (0, 0, -1)))
    add_box(mb, (0.11, -0.16, zb - 0.095), (0.13, -0.06, zb - 0.075), K['redk'])          # rotary handle bar
    for i, x in enumerate((-0.17, -0.13, -0.09, -0.05)):
        mc4(mb, frame_to(Vector((x, -0.11, zb)), (0, 0, -1)), male=(i % 2 == 0), m_body=K['mc4'])
    for x in (0.0, 0.04):
        add_lathe(mb, [(0.012, 0.0), (0.012, 0.012), (0.009, 0.02), (0.007, 0.024)], 6, K['rubber'], m=frame_to(Vector((x, -0.1, zb)), (0, 0, -1)), smooth=False)
    add_lathe(mb, [(0.018, 0.0), (0.018, 0.035), (0.014, 0.045)], 12, K['rubber'], m=frame_to(Vector((0.19, -0.1, zb)), (0, 0, -1)))
    mats = [M['inv'], M['fins'], M['invfront'], M['rubber'], M['bolt'], M['yellow'], M['redk'], M['mc4'], M['galv'], M['danger']]
    inv = mk('bos.inverter', mb, mats, uv_scale=2.0)
    inv.location = (INV_X, y_wall, cz)
    # display quad (16:9) — sits on the dark surround of the front panel; UV 0..1 = full screen
    # LCD window in the fascia: u 0.3625..0.6375, v(top) 0.238..0.395  -> 16:9 quad centred on it
    pw, ph = 0.46 - 0.012, 0.49 - 0.012
    dw = 0.29 * pw; dh = dw * 9 / 16
    dy = fy - 0.0008
    dzc = (0.5 - 0.3165) * ph
    q = MB()
    q.add([(-dw / 2, dy, dzc - dh / 2), (dw / 2, dy, dzc - dh / 2), (dw / 2, dy, dzc + dh / 2), (-dw / 2, dy, dzc + dh / 2)],
          [[0, 1, 2, 3]], 0, uvs=[[(0, 0), (1, 0), (1, 1), (0, 1)]])
    mk('bos.inverter.display', q, [M['display']], parent=inv, auto_uv=False, sharp=None)
    return inv


def din_box(M, name, w, h, d, loc, rows, face='S', with_label=True):
    """Polycarbonate enclosure with smoked hinged cover and DIN-rail devices. rows: list of device widths (m) per row."""
    keys = ['encl', 'smoked', 'din', 'dind', 'warn', 'rubber', 'galv', 'green']
    K = {k: i for i, k in enumerate(keys)}
    mb = MB()
    R = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    b = MB()
    add_rbox(b, w, h, d * 0.7, r=0.012, seg=2, mat=K['encl'], center=(0, 0, 0), bevel_z=0.004)
    mb.merge(b, m=R)
    # cover frame + smoked window
    c = MB()
    add_rbox(c, w, h, d * 0.3, r=0.012, seg=2, mat=K['encl'], center=(0, 0, 0), bevel_z=0.004)
    mb.merge(c, m=Matrix.Translation((0, -d * 0.7, 0)) @ R)
    fy = -d - 0.0012
    ww, wh = w * 0.72, h * 0.62
    mb.add([(-ww / 2, fy, -wh / 2 + 0.01), (ww / 2, fy, -wh / 2 + 0.01), (ww / 2, fy, wh / 2 + 0.01), (-ww / 2, fy, wh / 2 + 0.01)],
           [[0, 1, 2, 3]], K['smoked'])
    # devices visible behind the window: rails rows (drawn just behind the window plane)
    yy = fy + 0.012
    nrow = len(rows)
    for ri, devs in enumerate(rows):
        zc = (wh / 2 - (ri + 0.5) * wh / nrow) + 0.01
        x = -sum(devs) / 2
        for k, dw in enumerate(devs):
            add_box(mb, (x + 0.001, yy, zc - 0.045), (x + dw - 0.001, yy + 0.03, zc + 0.045), K['din'])
            add_box(mb, (x + dw * 0.3, yy - 0.006, zc - 0.012), (x + dw * 0.7, yy, zc + 0.012), K['dind'])   # toggle
            x += dw
    # warning label on the cover, below the window
    if with_label:
        q = lambda x0, z0, ww, hh, mi, yo=0.0006: mb.add([(x0, fy - yo, z0), (x0 + ww, fy - yo, z0), (x0 + ww, fy - yo, z0 + hh), (x0, fy - yo, z0 + hh)],
                                                    [[0, 1, 2, 3]], mi, uvs=[[(0, 0), (1, 0), (1, 1), (0, 1)]])
        q(-ww / 2 + 0.008, -wh / 2 + 0.018, 0.10, 0.102, 9)                 # DANGER: SOLAR DC VOLTAGE on the door
        q(-0.075, -h / 2 + 0.014, 0.15, 0.047, 10)                          # PV ARRAY DC ISOLATOR, below the isolator row
    if with_label:   # DCDB nameplate above the window
        lw2 = 0.13; lh2 = lw2 * 200 / 512
        z1 = h / 2 - 0.010
        fyl = fy - 0.0009
        mb.add([(-lw2 / 2, fyl, z1 - lh2), (lw2 / 2, fyl, z1 - lh2), (lw2 / 2, fyl, z1), (-lw2 / 2, fyl, z1)], [[0, 1, 2, 3]], 8,
               uvs=[[(0, 0), (1, 0), (1, 1), (0, 1)]])
    # glands bottom
    for x in (-w / 4, 0, w / 4):
        add_lathe(mb, [(0.011, 0.0), (0.011, 0.01), (0.008, 0.018), (0.006, 0.022)], 6, K['rubber'], m=frame_to(Vector((x, -d / 2, -h / 2)), (0, 0, -1)), smooth=False)
    mats = [M['encl'], M['smoked'], M['din'], M['dind'], M['warn'], M['rubber'], M['galv'], M['green'], M['dcdblabel'], M['danger'], M['isolator']]
    o = mk(name, mb, mats, uv_scale=2.0)
    o.location = loc
    if face == 'E':
        o.rotation_euler = (0, 0, math.radians(90))
    return o


def build_meter(M):
    keys = ['encl', 'meter', 'smoked', 'rubber']
    K = {k: i for i, k in enumerate(keys)}
    mb = MB()
    R = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    w, h, d = 0.24, 0.32, 0.13
    b = MB(); add_rbox(b, w, h, d, r=0.015, seg=2, mat=K['encl'], center=(0, 0, 0), bevel_z=0.005); mb.merge(b, m=R)
    fy = -d - 0.001
    mw = 0.18
    mb.add([(-mw / 2, fy, -0.12), (mw / 2, fy, -0.12), (mw / 2, fy, 0.06), (-mw / 2, fy, 0.06)], [[0, 1, 2, 3]], K['meter'],
           uvs=[[(0.0, 0.0), (1, 0.0), (1, 1), (0.0, 1)]])
    mb.add([(-mw / 2 - 0.01, fy - 0.004, -0.13), (mw / 2 + 0.01, fy - 0.004, -0.13), (mw / 2 + 0.01, fy - 0.004, 0.07), (-mw / 2 - 0.01, fy - 0.004, 0.07)],
           [[0, 1, 2, 3]], K['smoked'])
    add_lathe(mb, [(0.012, 0.0), (0.012, 0.01), (0.008, 0.018)], 6, K['rubber'], m=frame_to(Vector((0, -d / 2, -h / 2)), (0, 0, -1)), smooth=False)
    o = mk('bos.meter', mb, [M['encl'], M['meter'], M['smoked'], M['rubber']], uv_scale=2.0)
    o.location = (SX1, METER_Y, 1.55)
    o.rotation_euler = (0, 0, math.radians(90))
    return o


def build_tray_and_cables(M):
    """Perforated GI cable tray from the array's west end to the DCDB; string cables S1/S2; MC4 pairs; conduits."""
    keys = ['galv', 'concrete']
    K = {k: i for i, k in enumerate(keys)}
    mb = MB()
    tz = 0.12           # tray bottom height above roof
    tw, th = 0.10, 0.05
    xw = -5.0           # array west end (outside the legs)
    y_run = -0.25
    xc = DCDB_X + 0.06
    # tray segments: (start, end) along X then along Y, then vertical up the wall
    segs = [((xw, y_run), (xc, y_run)), ((xc, y_run), (xc, WALL_Y - 0.1))]
    for (a, b) in segs:
        if abs(a[1] - b[1]) < 1e-6:
            x0, x1 = sorted((a[0], b[0])); x0 -= tw / 2 * 0;
            add_box(mb, (x0, a[1] - tw / 2, tz), (x1, a[1] + tw / 2, tz + 0.002), K['galv'])
            for s in (-1, 1):
                add_box(mb, (x0, a[1] + s * tw / 2 - 0.001, tz), (x1, a[1] + s * tw / 2 + 0.001, tz + th), K['galv'])
            n = int((x1 - x0) / 0.9) + 1
            for i in range(n + 1):
                x = x0 + (x1 - x0) * i / max(n, 1)
                add_box(mb, (x - 0.06, a[1] - 0.09, 0), (x + 0.06, a[1] + 0.09, 0.06), K['concrete'])
                add_box(mb, (x - 0.015, a[1] - 0.015, 0.06), (x + 0.015, a[1] + 0.015, tz), K['galv'])
        else:
            y0, y1 = sorted((a[1], b[1]))
            add_box(mb, (a[0] - tw / 2, y0 - tw / 2, tz), (a[0] + tw / 2, y1, tz + 0.002), K['galv'])
            for s in (-1, 1):
                add_box(mb, (a[0] + s * tw / 2 - 0.001, y0 - tw / 2, tz), (a[0] + s * tw / 2 + 0.001, y1, tz + th), K['galv'])
            n = int((y1 - y0) / 0.9) + 1
            for i in range(1, n + 1):
                y = y0 + (y1 - y0) * i / max(n, 1)
                add_box(mb, (a[0] - 0.09, y - 0.06, 0), (a[0] + 0.09, y + 0.06, 0.06), K['concrete'])
                add_box(mb, (a[0] - 0.015, y - 0.015, 0.06), (a[0] + 0.015, y + 0.015, tz), K['galv'])
    # vertical tray up the wall to the DCDB bottom
    add_box(mb, (xc - tw / 2, WALL_Y - 0.1, tz), (xc + tw / 2, WALL_Y - 0.098, 1.08), K['galv'])
    for s in (-1, 1):
        add_box(mb, (xc + s * tw / 2 - 0.001, WALL_Y - 0.1 - th, tz), (xc + s * tw / 2 + 0.001, WALL_Y - 0.1, 1.08), K['galv'])
    mk('bos.tray', mb, [M['galv'], M['concrete']], uv_scale=2.0)

    # string cables: each string = + and - conductor, laid in the tray, entering the DCDB bottom
    def run(offset, start_pts):
        y = y_run + offset
        xo = xc + offset
        pts = start_pts + [(xw + 0.1, y, tz + 0.012), (xc - 0.1, y, tz + 0.012), (xo, y + 0.12, tz + 0.012),
                           (xo, WALL_Y - 0.3, tz + 0.012), (xo, WALL_Y - 0.13, tz + 0.1), (xo, WALL_Y - 0.13, 0.9),
                           (xo, WALL_Y - 0.08, 1.12)]
        return bezier_pts(pts, 6)

    mc4_pos = {}
    # S1: string ends at the west end of the array (M01 side), MC4 pairs hanging by the first leg
    for sname, conds in (('S1', [('pos', -0.03), ('neg', -0.01)]), ('S2', [('pos', 0.01), ('neg', 0.03)])):
        cb = MB()
        Kc = {'cable': 0, 'red': 1, 'blue': 2}
        for pol, off in conds:
            if sname == 'S1':
                start = [(xw + 0.55, -0.9 + off * 3, 0.32), (xw + 0.35, -0.75 + off * 3, 0.26), (xw + 0.2, y_run + off, 0.2)]
                mpos = Vector((xw + 0.45, -0.82 + off * 3, 0.29))
            else:
                # S2 home-run from the east end of the array, along the roof under the front edge in the tray line
                start = [(4.85, -0.9 + off * 3, 0.32), (4.95, -0.75 + off * 3, 0.2), (4.95, y_run + off, 0.1),
                         (3.0, y_run + off, 0.03), (-3.0, y_run + off, 0.03), (xw + 0.4, y_run + off, 0.03),
                         (xw + 0.2, y_run + off, 0.1)]
                mpos = Vector((4.85, -0.86 + off * 3, 0.31))
            P = run(off, start)
            add_tube(cb, P, 0.003, seg=8, mat=0)
            m = frame_to(Vector(P[-2]), Vector(P[-1]) - Vector(P[-2]))
            add_cyl(cb, 0.0038, 0.03, 8, 1 if pol == 'pos' else 2, m=m)
            mc4_pos[(sname, pol)] = (mpos, Vector(P[1]) - Vector(P[0]))
        mk(f'bos.cable.{sname}', cb, [M['cable'], M['red'], M['blue']], uv_scale=2.0)
        # S2 conduit (grey UPVC) along the roof — protects the home-run under the array
        if sname == 'S2':
            cd = MB()
            add_tube(cd, [(4.95, y_run + 0.02, 0.03), (xw + 0.4, y_run + 0.02, 0.03)], 0.0125, seg=10, mat=0, cap=True)
            for x in range(-4, 5):
                add_box(cd, (x - 0.02, y_run - 0.01, 0), (x + 0.02, y_run + 0.05, 0.018), 1)
            o = mk('bos.cable.S2.conduit', cd, [M['pvc'], M['galv']], uv_scale=2.0)
            o.parent = bpy.data.objects['bos.cable.S2']

    # MC4 mated pairs (the troubleshooting hotspots)
    for (sname, pol), (p, d) in mc4_pos.items():
        cm = MB()
        dd = Vector(d).normalized() if Vector(d).length > 1e-6 else Vector((0, 1, 0))
        dd = -dd
        mc4(cm, frame_to(p - dd * 0.06, dd), male=True, m_body=0)
        mc4(cm, frame_to(p + dd * 0.065, -dd), male=False, m_body=0)
        # short lead to the module side
        add_tube(cm, [p - dd * 0.06, p - dd * 0.2 + Vector((0, 0, 0.06))], 0.003, seg=8, mat=1)
        o = mk(f'bos.mc4.{sname}.{pol}', cm, [M['mc4'], M['cable']], uv_scale=2.0)
    return mc4_pos


def build_conduits(M):
    mb = MB()
    # inverter AC out -> along the wall -> around the corner -> ACDB on the east face -> meter -> down into the building
    inv_b = Vector((INV_X + 0.19, WALL_Y - 0.13, 1.45 - 0.26 - 0.045))
    pts = [inv_b, inv_b + Vector((0, 0, -0.15)), Vector((INV_X + 0.19, WALL_Y - 0.06, 1.0)), Vector((SX1 - 0.05, WALL_Y - 0.06, 1.0)),
           Vector((SX1 + 0.06, WALL_Y + 0.08, 1.0)), Vector((SX1 + 0.06, ACDB_Y, 1.0)), Vector((SX1 + 0.06, ACDB_Y, 1.17))]
    add_tube(mb, bezier_pts(pts, 5), 0.0125, seg=10, mat=0)
    pts = [Vector((SX1 + 0.06, ACDB_Y + 0.05, 1.17)), Vector((SX1 + 0.06, ACDB_Y + 0.05, 1.0)), Vector((SX1 + 0.06, METER_Y - 0.05, 1.0)),
           Vector((SX1 + 0.06, METER_Y - 0.05, 1.39))]
    add_tube(mb, bezier_pts(pts, 5), 0.0125, seg=10, mat=0)
    pts = [Vector((SX1 + 0.06, METER_Y + 0.05, 1.39)), Vector((SX1 + 0.06, METER_Y + 0.05, 1.1)), Vector((SX1 + 0.06, METER_Y + 0.4, 0.6)),
           Vector((SX1 + 0.06, METER_Y + 0.4, 0.0))]
    add_tube(mb, bezier_pts(pts, 5), 0.0125, seg=10, mat=0)
    # DCDB -> inverter DC (two short conduits)
    for dx in (-0.02, 0.02):
        pts = [Vector((DCDB_X + 0.08 + dx, WALL_Y - 0.07, 1.22)), Vector((DCDB_X + 0.08 + dx, WALL_Y - 0.07, 1.06)),
               Vector((INV_X - 0.15 + dx, WALL_Y - 0.07, 1.06)), Vector((INV_X - 0.15 + dx, WALL_Y - 0.1, 1.16))]
        add_tube(mb, bezier_pts(pts, 5), 0.01, seg=8, mat=0)
    # clips
    for x in (-6.0, -5.2, -4.6):
        add_box(mb, (x - 0.015, WALL_Y - 0.08, 0.98), (x + 0.015, WALL_Y, 1.02), 1)
    o = mk('bos.conduits', mb, [M['pvc'], M['galv']], uv_scale=2.0)
    return o


def build_earth(M):
    mb = MB()
    K = {'concrete': 0, 'castiron': 1, 'galv': 2}
    cx, cy = -3.6, 6.1
    add_rbox(mb, 0.45, 0.45, 0.08, r=0.01, seg=1, mat=K['concrete'], center=(cx, cy, 0), bevel_z=0.01)
    add_rbox(mb, 0.3, 0.3, 0.012, r=0.01, seg=1, mat=K['castiron'], center=(cx, cy, 0.08), bevel_z=0.003)
    for k in range(-3, 4):
        add_box(mb, (cx - 0.12, cy + k * 0.03 - 0.004, 0.092), (cx + 0.12, cy + k * 0.03 + 0.004, 0.096), K['castiron'])
    add_box(mb, (cx - 0.04, cy - 0.11, 0.092), (cx + 0.04, cy - 0.09, 0.1), K['castiron'])   # lift handle
    # GI earthing strip (25x3 mm) from the array legs -> along the roof -> pit, and from pit up to the DCDB
    s = 0.0125
    path = [(-4.3, TILT_AXIS_Y - 0.15, 0.003), (-4.3, -2.2, 0.003), (-3.6, -2.2, 0.003), (-3.6, cy - 0.2, 0.003)]
    for a, b in zip(path[:-1], path[1:]):
        x0, x1 = sorted((a[0], b[0])); y0, y1 = sorted((a[1], b[1]))
        add_box(mb, (x0 - s, y0 - s, 0.0), (x1 + s, y1 + s, 0.004), K['galv'])
    # strip along roof from pit to the stair-room wall then up to DCDB
    add_box(mb, (SX1 - 0.0125 + 0.06, 5.9, 0), (cx - 0.2, 5.925, 0.004), K['galv'])
    add_box(mb, (DCDB_X - 0.16, WALL_Y - 0.004, 0.0), (DCDB_X - 0.135, WALL_Y, 1.25), K['galv'])
    add_box(mb, (DCDB_X - 0.16, WALL_Y - 0.6, 0.0), (DCDB_X - 0.135, WALL_Y, 0.004), K['galv'])
    # crimped lugs + bolts where the strip lands (leg base plate, DCDB earth bar)
    for (lx, ly, lz) in ((-4.3 + 0.0, TILT_AXIS_Y - 0.15, 0.004), (DCDB_X - 0.1475, WALL_Y - 0.01, 1.24)):
        add_box(mb, (lx - 0.016, ly - 0.02, lz), (lx + 0.016, ly + 0.02, lz + 0.004), K['galv'])
        add_lathe(mb, [(0.0, 0.0), (0.008, 0.0), (0.008, 0.006), (0.0, 0.0065)], 6, K['galv'], m=Matrix.Translation((lx, ly, lz + 0.004)), smooth=False)
    o = mk('bos.earth', mb, [M['concrete'], M['castiron'], M['galv']], uv_scale=2.0)
    return o


# ----------------------------------------------------------------------------- surroundings
N_NEAR = 8
NEAR_BUILDINGS = []
SURR_COLS = [(0.60, 0.53, 0.40), (0.55, 0.44, 0.24), (0.53, 0.38, 0.30), (0.38, 0.37, 0.34), (0.62, 0.59, 0.50)]   # linear, same dusty palette (slightly darker: untextured)


def build_surround(M):
    """Low-poly neighbourhood: plaster blocks (cream / pale ochre / faded pink / grey), window rows with
    sunshades, parapets, black water tanks, dish antennas, stair headrooms; trees; street ground."""
    mb = MB()
    keys = ['nb0', 'nb1', 'nb2', 'nb3', 'nb4', 'tank', 'tree', 'bark', 'ground', 'win', 'dish', 'frame_w', 'coping_n', 'acbody', 'acdark', 'rope', 'pvcw']
    K = {k: i for i, k in enumerate(keys)}
    add_cyl(mb, 260, 0.1, 24, K['ground'], m=Matrix.Translation((0, 0, -7.3)), smooth=False)
    rng = random.Random(12)
    items = []
    for ring, (r0, r1, n) in enumerate([(22, 40, 18), (40, 75, 26), (75, 140, 30)]):
        for i in range(n):
            a = 2 * math.pi * (i + rng.random() * 0.6) / n
            r = rng.uniform(r0, r1)
            cx, cy = r * math.cos(a), r * math.sin(a)
            w, d = rng.uniform(8, 18), rng.uniform(8, 16)
            top = rng.choice([-3.6, 0.0, 0.0, 3.6, 3.6, 7.2, 10.8]) + rng.uniform(-0.3, 0.3)
            if r < 30:
                top = min(top, 3.6)
            items.append((ring, r, cx, cy, w, d, top))
    near = sorted([it for it in items if it[0] == 0], key=lambda it: it[1])[:N_NEAR]
    NEAR_BUILDINGS[:] = near
    if True:
        for (ring, r, cx, cy, w, d, top) in [it for it in items if it not in near]:
            ang = rng.uniform(-0.15, 0.15)
            m = Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(ang, 4, 'Z')
            k = rng.randrange(5)
            ck = K[f'nb{k}']
            add_box(mb, (-w / 2, -d / 2, -7.3), (w / 2, d / 2, top), ck, m=m)
            for (p0, p1) in [((-w / 2, -d / 2), (w / 2, -d / 2 + 0.2)), ((-w / 2, d / 2 - 0.2), (w / 2, d / 2)),
                             ((-w / 2, -d / 2), (-w / 2 + 0.2, d / 2)), ((w / 2 - 0.2, -d / 2), (w / 2, d / 2))]:
                add_box(mb, (p0[0], p0[1], top), (p1[0], p1[1], top + 0.9), ck, m=m)
            if ring < 2:
                floors = int((top + 7.3) // 3.6)
                for f in range(floors):
                    zf = -7.3 + f * 3.6 + 1.0
                    for side in range(4):
                        L = w if side % 2 == 0 else d
                        nwin = max(1, int(L / 3.2))
                        for q in range(nwin):
                            t = (q + 0.5) / nwin * L - L / 2
                            ww = rng.choice([1.0, 1.2, 1.5])
                            if side == 0:   p0, nrm = Vector((t, -d / 2, 0)), Vector((0, -1, 0))
                            elif side == 1: p0, nrm = Vector((w / 2, t, 0)), Vector((1, 0, 0))
                            elif side == 2: p0, nrm = Vector((-t, d / 2, 0)), Vector((0, 1, 0))
                            else:           p0, nrm = Vector((-w / 2, -t, 0)), Vector((-1, 0, 0))
                            tng = Vector((-nrm.y, nrm.x, 0))
                            c = p0 + nrm * 0.01
                            q4 = [c - tng * ww / 2 + Vector((0, 0, zf)), c + tng * ww / 2 + Vector((0, 0, zf)),
                                  c + tng * ww / 2 + Vector((0, 0, zf + 1.3)), c - tng * ww / 2 + Vector((0, 0, zf + 1.3))]
                            mb.add(q4, [[0, 1, 2, 3]], K['win'], m=m)
                            if ring == 0:   # frames, sill, grille bar, occasional AC box
                                for (pa, pb) in [(q4[0], q4[1]), (q4[3], q4[2]), (q4[0], q4[3]), (q4[1], q4[2])]:
                                    mn = Vector([min(pa[i], pb[i]) for i in range(3)]) - Vector((0.03, 0.03, 0.03)) + nrm * 0.0
                                    mx = Vector([max(pa[i], pb[i]) for i in range(3)]) + Vector((0.03, 0.03, 0.03))
                                    mn -= Vector([abs(nrm[i]) * 0.0 for i in range(3)]); mx += nrm * 0.0
                                    if nrm.x + nrm.y > 0:
                                        mx += nrm * 0.05
                                    else:
                                        mn += nrm * 0.05
                                    add_box(mb, tuple(mn), tuple(mx), K['frame_w'], m=m)
                                sl0 = c - tng * (ww / 2 + 0.05) + Vector((0, 0, zf - 0.06)); sl1 = c + tng * (ww / 2 + 0.05) + nrm * 0.12 + Vector((0, 0, zf))
                                add_box(mb, tuple(min(sl0[i], sl1[i]) for i in range(3)), tuple(max(sl0[i], sl1[i]) for i in range(3)), K['coping_n'], m=m)
                                if rng.random() < 0.22:
                                    a0 = c + tng * (ww / 2 + 0.15) + Vector((0, 0, zf + 0.1)); a1 = a0 + tng * 0.8 + nrm * 0.3 + Vector((0, 0, 0.55))
                                    add_box(mb, tuple(min(a0[i], a1[i]) for i in range(3)), tuple(max(a0[i], a1[i]) for i in range(3)), K['acbody'], m=m)
                                    g = a0 + tng * 0.3 + nrm * 0.302 + Vector((0, 0, 0.27))
                                    add_cyl(mb, 0.19, 0.004, 16, K['acdark'], m=m @ frame_to(g, nrm))
                            s0 = c - tng * (ww / 2 + 0.15) + Vector((0, 0, zf + 1.45))
                            s1 = c + tng * (ww / 2 + 0.15) + nrm * 0.45 + Vector((0, 0, zf + 1.52))
                            add_box(mb, tuple(min(s0[i], s1[i]) for i in range(3)), tuple(max(s0[i], s1[i]) for i in range(3)), ck, m=m)
            # parapet coping (bevelled cap) + rain pipes on the near ring, clothes line on some roofs
            if ring == 0:
                for (p0, p1) in [((-w / 2 - 0.04, -d / 2 - 0.04), (w / 2 + 0.04, -d / 2 + 0.24)), ((-w / 2 - 0.04, d / 2 - 0.24), (w / 2 + 0.04, d / 2 + 0.04)),
                                 ((-w / 2 - 0.04, -d / 2 - 0.04), (-w / 2 + 0.24, d / 2 + 0.04)), ((w / 2 - 0.24, -d / 2 - 0.04), (w / 2 + 0.04, d / 2 + 0.04))]:
                    add_box(mb, (p0[0], p0[1], top + 0.9), (p1[0], p1[1], top + 0.97), K['coping_n'], m=m)
                for (px, py) in ((-w / 2 - 0.08, -d / 2 + 0.5), (w / 2 + 0.08, d / 2 - 0.5)):
                    add_cyl(mb, 0.05, top + 7.3, 8, K['pvcw'], m=m @ Matrix.Translation((px, py, -7.3)))
                if rng.random() < 0.6:
                    ly = rng.uniform(-d / 4, d / 4)
                    for px in (-w / 3, w / 3):
                        add_cyl(mb, 0.025, 1.8, 6, K['dish'], m=m @ Matrix.Translation((px, ly, top)), smooth=False)
                    for k in range(3):
                        z = top + 1.75 - k * 0.0
                        add_tube(mb, sag_path([m @ Vector((-w / 3, ly + (k - 1) * 0.25, z)), m @ Vector((w / 3, ly + (k - 1) * 0.25, z))], 0.12, n=8),
                                 0.004, seg=4, mat=K['rope'], smooth=False)
                    for px in (-w / 3, w / 3):
                        add_box(mb, (px - 0.02, ly - 0.27, top + 1.73), (px + 0.02, ly + 0.27, top + 1.76), K['dish'], m=m)
            if rng.random() < 0.6:
                tx, ty = rng.uniform(-w / 3, w / 3), rng.uniform(-d / 3, d / 3)
                add_cyl(mb, 0.6, 1.2, 12, K['tank'], m=m @ Matrix.Translation((tx, ty, top + 1.2)))
                for sx in (-1, 1):
                    for sy in (-1, 1):
                        add_box(mb, (tx + sx * 0.5 - 0.03, ty + sy * 0.5 - 0.03, top), (tx + sx * 0.5 + 0.03, ty + sy * 0.5 + 0.03, top + 1.2), K['tank'], m=m)
            if rng.random() < 0.35:
                tx, ty = rng.uniform(-w / 3, w / 3), rng.uniform(-d / 3, d / 3)
                add_cyl(mb, 0.025, 1.2, 5, K['dish'], m=m @ Matrix.Translation((tx, ty, top)), smooth=False)
                dm = m @ Matrix.Translation((tx, ty, top + 1.25)) @ Matrix.Rotation(rng.uniform(0, 6.28), 4, 'Z') @ Matrix.Rotation(math.radians(60), 4, 'X')
                add_lathe(mb, [(0.0, 0.0), (0.18, 0.02), (0.32, 0.07), (0.34, 0.075)], 10, K['dish'], m=dm, cap_top=False)
            if rng.random() < 0.3:
                add_box(mb, (-w / 2 + 0.3, -d / 2 + 0.3, top), (-w / 2 + 3.3, -d / 2 + 3.3, top + 2.6), K[f'nb{(k+1)%5}'], m=m)
    for i in range(26):
        a = rng.uniform(0, 2 * math.pi); r = rng.uniform(16, 60)
        cx, cy = r * math.cos(a), r * math.sin(a)
        hgt = rng.uniform(7, 11)
        add_cyl(mb, 0.25, hgt - 4.5, 6, K['bark'], m=Matrix.Translation((cx, cy, -7.3)), smooth=False)
        for j in range(3):
            ox, oy, oz = rng.uniform(-1.5, 1.5), rng.uniform(-1.5, 1.5), rng.uniform(-0.8, 0.8)
            rr = rng.uniform(2.0, 3.2)
            prof = [(0.0, -rr)] + [(rr * math.sin(math.pi * t / 5), -rr * math.cos(math.pi * t / 5)) for t in range(1, 5)] + [(0.0, rr)]
            add_lathe(mb, prof, 7, K['tree'], m=Matrix.Translation((cx + ox, cy + oy, -7.3 + hgt - 2.5 + oz)), smooth=True)
    mats = [M[k] for k in keys]
    o = mk('site.surround', mb, mats, uv_scale=0.25)
    return o


def _lin(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _srgb(l):
    return 12.92 * l if l <= 0.0031308 else 1.055 * l ** (1 / 2.4) - 0.055


# dusty, sun-faded Ahmedabad plaster (orchestrator palette): dusty cream, pale ochre, faded salmon, weathered grey,
# washed lime-white, one muted sky-blue. Stored as sRGB multipliers of the facade texture (mean ~224 sRGB).
NB_HEX = ['d9cdb2', 'cdb486', 'c9a08e', 'a7a39b', 'dcd8c8', 'd9cdb2', 'a9b5b8', 'cdb486']
_TEX_LIN = _lin(224)
NB_TINTS = [tuple(min(1.0, _srgb(_lin(int(h[i:i + 2], 16)) / _TEX_LIN)) for i in (0, 2, 4)) for h in NB_HEX]


def build_neighbours(M):
    """The N_NEAR nearest neighbours with real facades: recessed steel windows with grilles, chajja sunshades,
    weathered plaster atlas (damp streaks under parapets, AC drips, exposed brick), balconies with railings,
    corner rain pipes, facade wiring, varied parapet heights, roof tanks + stair headrooms."""
    facade = mat('nb_facade', (1, 1, 1), tex=T('nb_facade_color.png'), tex_rough=T('nb_facade_orm.png'))
    use_vertex_color(facade)
    keys = ['facade', 'window', 'railing', 'coping', 'pvc', 'tank', 'acbody', 'acdark', 'cable', 'roofc']
    mats = [facade, mat('nb_window', (1, 1, 1), rough=0.2, tex=T('nb_window.png')),
            mat('nb_railing', (1, 1, 1), rough=0.5, metal=0.4, tex=T('nb_railing.png'), alpha_tex=True),
            M['coping_n'], M['pvc'], M['tank'], M['acbody'], M['acdark'], M['cable'], M['concrete']]
    K = {k: i for i, k in enumerate(keys)}
    mb = MB()
    zb = -7.3
    for bi, (ring, r, cx, cy, w, d, top) in enumerate(NEAR_BUILDINGS):
        rng = random.Random(500 + bi)
        tint = NB_TINTS[bi % len(NB_TINTS)]
        valf = rng.uniform(0.9, 1.04)
        ang = rng.uniform(-0.12, 0.12)
        m = Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(ang, 4, 'Z')
        H = top - zb
        nf = max(2, round(H / 3.2)); fh = H / nf
        ph = rng.choice([0.6, 0.75, 0.9, 1.05, 1.2])
        HT = H + ph
        ww, wh = rng.choice([1.0, 1.2, 1.5]), rng.choice([1.2, 1.35, 1.5])
        rev = 0.16

        def quad(p, mi, uvs=None, col=True):
            # value varies per building; grime darkens toward the street (first ~7 m)
            cols = [tuple(c * valf * (0.74 + 0.26 * min(1.0, max(0.0, (Vector(q).z - zb) / 7.0))) for c in tint) for q in p] if col else None
            mb.add([m @ Vector(q) for q in p], [[0, 1, 2, 3]], mi, uvs=[uvs] if uvs else None, colors=cols)

        sides = [(Vector((-w / 2, -d / 2, 0)), Vector((1, 0, 0)), Vector((0, -1, 0)), w), (Vector((w / 2, -d / 2, 0)), Vector((0, 1, 0)), Vector((1, 0, 0)), d),
                 (Vector((w / 2, d / 2, 0)), Vector((-1, 0, 0)), Vector((0, 1, 0)), w), (Vector((-w / 2, d / 2, 0)), Vector((0, -1, 0)), Vector((-1, 0, 0)), d)]
        uoff = 0.0
        for si, (p0, t, n, L) in enumerate(sides):
            P = lambda s_, z_, dn=0.0: p0 + t * s_ + n * dn + Vector((0, 0, z_))
            UV = lambda s_, z_: ((uoff + s_) / 6.0, (z_ - zb) / HT)

            def wall(s0, s1, z0, z1, dn=0.0):
                if s1 - s0 < 1e-4 or z1 - z0 < 1e-4:
                    return
                quad([P(s0, z0, dn), P(s1, z0, dn), P(s1, z1, dn), P(s0, z1, dn)], K['facade'], [UV(s0, z0), UV(s1, z0), UV(s1, z1), UV(s0, z1)])
            nw = max(1, int(L / 2.9))
            xs = [(k + 0.5) * L / nw for k in range(nw)]
            for f in range(nf):
                z0 = zb + f * fh; z1 = z0 + fh
                balcony_cols = {k for k in range(nw) if f >= 1 and rng.random() < 0.14}
                zs = z0 + (0.0 if f == 0 and si == 0 else 0.9)
                zh = min(zs + (2.1 if f == 0 and si == 0 else wh), z1 - 0.35)
                wall(0, L, z0, zs if not balcony_cols else z0 + 0.05)
                if balcony_cols:
                    # under-sill strip per column (balcony columns get a door from the floor)
                    prev = 0.0
                    for k, xc in enumerate(xs):
                        if k not in balcony_cols:
                            wall(xc - ww / 2, xc + ww / 2, z0 + 0.05, zs)
                    zsb = z0 + 0.05
                else:
                    zsb = zs
                wall(0, L, zh, z1)
                prev = 0.0
                for k, xc in enumerate(xs):
                    a0, a1 = xc - ww / 2, xc + ww / 2
                    lo = zsb if k in balcony_cols else zs
                    wall(prev, a0, zsb, zh); prev = a1
                    # recessed opening: reveals + window/door at the back
                    for (sa, za, sb_, zb_) in [(a0, lo, a1, lo), (a1, zh, a0, zh)]:
                        quad([P(sa, za), P(sb_, zb_), P(sb_, zb_, -rev), P(sa, za, -rev)][::(1 if za == lo else 1)], K['facade'],
                             [UV(sa, za), UV(sb_, zb_), UV(sb_, zb_ + 0.15), UV(sa, za + 0.15)])
                    quad([P(a0, zh), P(a0, lo), P(a0, lo, -rev), P(a0, zh, -rev)], K['facade'], [UV(a0, zh), UV(a0, lo), UV(a0 + 0.15, lo), UV(a0 + 0.15, zh)])
                    quad([P(a1, lo), P(a1, zh), P(a1, zh, -rev), P(a1, lo, -rev)], K['facade'], [UV(a1, lo), UV(a1, zh), UV(a1 + 0.15, zh), UV(a1 + 0.15, lo)])
                    quad([P(a0, lo, -rev), P(a1, lo, -rev), P(a1, zh, -rev), P(a0, zh, -rev)], K['window'], [(0, 0), (1, 0), (1, 1), (0, 1)], col=False)
                    # chajja sunshade (bevelled slab) over the opening
                    c = m @ (P(xc, zh + 0.12, 0.22))
                    add_rbox(mb, ww + 0.36, 0.48, 0.07, r=0.015, seg=1, mat=K['facade'],
                             m=Matrix.Translation(c) @ Matrix.Rotation(ang + math.atan2(t.y, t.x), 4, 'Z'), center=(0, 0, 0), bevel_z=0.012)
                    if k in balcony_cols:
                        bm = Matrix.Translation(m @ P(xc, z0 - 0.12, 0.55)) @ Matrix.Rotation(ang + math.atan2(t.y, t.x), 4, 'Z')
                        add_rbox(mb, ww + 1.0, 1.1, 0.12, r=0.02, seg=1, mat=K['facade'], m=bm, center=(0, 0, 0), bevel_z=0.015)
                        hw, dep = (ww + 1.0) / 2 - 0.03, 1.05
                        for (q0, q1) in [((-hw, dep / 2), (hw, dep / 2)), ((-hw, -dep / 2), (-hw, dep / 2)), ((hw, dep / 2), (hw, -dep / 2))]:
                            mb.add([bm @ Vector((q0[0], -q0[1], 0.12)), bm @ Vector((q1[0], -q1[1], 0.12)), bm @ Vector((q1[0], -q1[1], 1.07)), bm @ Vector((q0[0], -q0[1], 1.07))],
                                   [[0, 1, 2, 3]], K['railing'], uvs=[[(0, 0), (2.5, 0), (2.5, 1), (0, 1)]])
                    elif rng.random() < 0.14 and f >= 1:   # split-AC outdoor unit on a bracket beside the window
                        am = Matrix.Translation(m @ P(a1 + 0.55, zs + 0.15, 0.17)) @ Matrix.Rotation(ang + math.atan2(t.y, t.x), 4, 'Z')
                        add_rbox(mb, 0.75, 0.28, 0.52, r=0.012, seg=1, mat=K['acbody'], m=am, center=(0, 0, 0), bevel_z=0.006)
                        add_cyl(mb, 0.18, 0.004, 14, K['acdark'], m=am @ frame_to(Vector((-0.1, -0.141, 0.27)), (0, -1, 0)))
                wall(prev, L, zsb, zh)
                # floor band (slab edge) — slightly proud, bevelled
                if f >= 1:
                    c = m @ P(L / 2, z0 - 0.06, 0.04)
                    add_rbox(mb, L + 0.08, 0.08, 0.12, r=0.01, seg=1, mat=K['facade'], m=Matrix.Translation(c) @ Matrix.Rotation(ang + math.atan2(t.y, t.x), 4, 'Z'),
                             center=(0, 0, 0), bevel_z=0.01)
            # parapet: outer face continues the facade, inner face, bevelled coping
            wall(0, L, top, top + ph)
            quad([P(L, top, -0.15), P(0, top, -0.15), P(0, top + ph, -0.15), P(L, top + ph, -0.15)], K['facade'],
                 [UV(L, top), UV(0, top), UV(0, top + ph), UV(L, top + ph)])
            c = m @ P(L / 2, top + ph, -0.075)
            add_rbox(mb, L + 0.06, 0.25, 0.07, r=0.01, seg=1, mat=K['coping'], m=Matrix.Translation(c) @ Matrix.Rotation(ang + math.atan2(t.y, t.x), 4, 'Z'),
                     center=(0, 0, 0), bevel_z=0.012)
            # facade wiring at first-floor level on one side
            if si == 0:
                hooks = [P(s_, zb + 3.0 + 0.4, 0.05) for s_ in [0.3 + k * (L - 0.6) / max(1, int(L / 4)) for k in range(int(L / 4) + 1)]]
                for j in range(3):
                    pts = [m @ (h + Vector((0, 0, -0.08 * j))) for h in hooks]
                    add_tube(mb, sag_path(pts, 0.08 + 0.02 * j, n=6), 0.006, seg=4, mat=K['cable'], smooth=False)
            uoff += L
        # roof slab, corner rain pipes, tank, stair headroom
        mb.add([m @ Vector((-w / 2 + 0.15, -d / 2 + 0.15, top)), m @ Vector((w / 2 - 0.15, -d / 2 + 0.15, top)),
                m @ Vector((w / 2 - 0.15, d / 2 - 0.15, top)), m @ Vector((-w / 2 + 0.15, d / 2 - 0.15, top))], [[0, 1, 2, 3]], K['roofc'])
        for (px, py) in ((-w / 2 - 0.08, -d / 2 + 0.4), (w / 2 + 0.08, -d / 2 + 0.4), (w / 2 - 0.4, d / 2 + 0.08)):
            add_cyl(mb, 0.05, top + ph - zb, 10, K['pvc'], m=m @ Matrix.Translation((px, py, zb)))
        tx, ty = rng.uniform(-w / 4, w / 4), rng.uniform(-d / 4, d / 4)
        add_lathe(mb, [(0.0, 0.0), (0.6, 0.0), (0.62, 0.05), (0.62, 1.1), (0.45, 1.25), (0.15, 1.3), (0.0, 1.3)], 16, K['tank'], m=m @ Matrix.Translation((tx, ty, top + 0.9)))
        for sx in (-1, 1):
            for sy in (-1, 1):
                add_box(mb, (tx + sx * 0.5 - 0.03, ty + sy * 0.5 - 0.03, top), (tx + sx * 0.5 + 0.03, ty + sy * 0.5 + 0.03, top + 0.9), K['acdark'], m=m)
        if rng.random() < 0.7:
            hx, hy = -w / 2 + 1.8, -d / 2 + 1.8
            add_box(mb, (hx - 1.5, hy - 1.5, top), (hx + 1.5, hy + 1.5, top + 2.6), K['coping'], m=m)
    o = mk('site.neighbours', mb, mats, uv_scale=0.25)
    return o


# ----------------------------------------------------------------------------- anchors
def build_anchors(mc4_world, table):
    p = mc4_world['S1.pos']
    empty('anchor.mc4', (p.x, p.y, p.z), parent=table, size=0.25)     # follows tilt/azimuth with the MC4
    A = {
        'anchor.array': (0, 0, 0.9),
        'anchor.inverter': (INV_X, WALL_Y - 0.25, 1.45),
        'anchor.dcdb': (DCDB_X, WALL_Y - 0.2, 1.4),
        'anchor.tank': (6.0, 4.5, 2.6),
        'anchor.overview': (0, 0, 1.0),
    }
    for k, v in A.items():
        empty(k, v, size=0.25)


# ----------------------------------------------------------------------------- AO bake
def bake_ao(objs, size=1024, samples=48):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = samples
    s.render.threads_mode = 'FIXED'; s.render.threads = 2
    s.render.bake.margin = 6
    w = bpy.data.worlds.new('bakeworld'); s.world = w
    w.light_settings.distance = 1.2
    # moving parts must not leave baked AO on the static meshes
    hidden = [o for o in s.objects if o.name.startswith(('array.', 'bos.jbox', 'site.surround'))]
    for o in hidden:
        o.hide_render = True
    for o in objs:
        sz = size if o.name != 'site.tank' else size // 2
        me = o.data
        if 'UV1' not in me.uv_layers:
            uv1 = me.uv_layers.new(name='UV1')
        me.uv_layers.active = me.uv_layers['UV1']
        bpy.ops.object.select_all(action='DESELECT')
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, area_weight=0.0, correct_aspect=True, scale_to_bounds=True)
        bpy.ops.object.mode_set(mode='OBJECT')
        img = bpy.data.images.new(f'ao_{o.name}', sz, sz, alpha=False)
        img.colorspace_settings.name = 'Non-Color'
        tmp = []
        for m in me.materials:
            nt = m.node_tree
            n = nt.nodes.new('ShaderNodeTexImage'); n.image = img
            uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'UV1'
            nt.links.new(uvn.outputs['UV'], n.inputs['Vector'])
            nt.nodes.active = n
            tmp.append((m, n, uvn))
        bpy.ops.object.bake(type='AO', margin=6, use_clear=True)
        path = os.path.join(TEX, f'ao_{o.name.replace(".", "_")}.png')
        img.filepath_raw = path; img.file_format = 'PNG'; img.save()
        for m, n, uvn in tmp:
            m.node_tree.nodes.remove(n); m.node_tree.nodes.remove(uvn)
        # keep UVMap as the first (render) layer
        me.uv_layers.active = me.uv_layers['UVMap']
        try:
            me.uv_layers['UVMap'].active_render = True
        except Exception:
            pass
        for m in me.materials:
            if m.name.startswith(('roof_', 'stair_', 'tank_')):
                add_gltf_ao(m, path, 'UV1')
        print('baked AO', o.name, path)
    for o in hidden:
        o.hide_render = False


# ============================================================================= V2 additions
def materials_v2(M):
    M['rust'] = mat('rust_streak', (1, 1, 1), rough=0.8, tex=T('rust_streak.png'), alpha_tex=True)
    M['tar'] = mat('tar_patch', (1, 1, 1), rough=0.25, tex=T('tar_patch.png'), alpha_tex=True)
    M['crack'] = mat('screed_crack', (1, 1, 1), rough=0.9, tex=T('screed_crack.png'), alpha_tex=True)
    M['net'] = mat('pigeon_net', (1, 1, 1), rough=0.7, tex=T('pigeon_net.png'), alpha_tex=True)
    M['terracotta'] = mat('terracotta', (0.42, 0.18, 0.09), rough=0.85)
    M['soil'] = mat('pot_soil', (0.09, 0.06, 0.04), rough=0.95)
    M['leaf'] = mat('pot_plant', (0.10, 0.20, 0.06), rough=0.7)
    M['acbody'] = mat('ac_unit_body', (0.74, 0.74, 0.72), metal=0.2, rough=0.5)
    M['acdark'] = mat('ac_unit_dark', (0.06, 0.06, 0.065), metal=0.3, rough=0.6)
    M['insul'] = mat('pipe_insulation', (0.05, 0.05, 0.05), rough=0.85)
    M['copper'] = mat('copper_pipe', (0.72, 0.42, 0.28), metal=1.0, rough=0.35)
    M['chair'] = mat('plastic_chair', (0.78, 0.77, 0.74), rough=0.45)
    M['dcdblabel'] = mat('sticker_dcdb', (1, 1, 1), rough=0.5, tex=T('sticker_dcdb.png'), alpha_tex=True)        # NB nameplate
    M['danger'] = mat('sticker_dc_danger', (1, 1, 1), rough=0.45, tex=T('sticker_dc_danger.png'), alpha_tex=True)
    M['isolator'] = mat('sticker_dc_isolator', (1, 1, 1), rough=0.45, tex=T('sticker_dc_isolator.png'), alpha_tex=True)
    M['tie'] = mat('cable_tie', (0.03, 0.03, 0.03), rough=0.5)
    M['junction'] = mat('junction_box_grey', (0.62, 0.63, 0.62), rough=0.5)
    M['rope'] = mat('clothes_line', (0.55, 0.52, 0.46), rough=0.8)
    M['frame_w'] = mat('window_frame', (0.30, 0.30, 0.29), metal=0.3, rough=0.6)
    M['coping_n'] = mat('neighbour_coping', (0.46, 0.44, 0.40), rough=0.85)


def sag_path(pts, sag=0.012, down=Vector((0, 0, -1)), n=6):
    """Polyline through tie points with a catenary-like droop between consecutive ties."""
    P = [Vector(p) for p in pts]
    out = [P[0]]
    for a, b in zip(P[:-1], P[1:]):
        L = (b - a).length
        s = sag * min(1.0, L / 0.4)
        for k in range(1, n + 1):
            t = k / n
            out.append(a.lerp(b, t) + down * (4 * s * t * (1 - t)))
    return out


def ties(mb, P, every, mat_i, r=0.0048):
    acc = 0.0
    for a, b in zip(P[:-1], P[1:]):
        L = (b - a).length
        acc += L
        if acc >= every and L > 1e-5:
            acc = 0.0
            add_lathe(mb, [(r, -0.003), (r + 0.0012, -0.002), (r + 0.0012, 0.002), (r, 0.003)], 8, mat_i, m=frame_to(a, b - a))


# conductor layout: (string, polarity, x of the MC4 on the table, x offset along the axis, offset at the junction)
CONDS = [('S1', 'pos', -4.55, 0.050, (-0.012, -0.006)), ('S1', 'neg', -0.30, 0.064, (-0.012, 0.006)),
         ('S2', 'pos', 0.30, 0.078, (0.012, -0.006)), ('S2', 'neg', 4.55, 0.092, (0.012, 0.006))]
RAIL_Y = MOD.L / 2 - 0.57            # lower rail (table-local y)
TRAY_Y = 0.0                          # tray line (world y) from the junction west to the DCDB
JZ = 0.20                             # junction box top (world z)


def build_string_cables(M, base, table):
    """V2 cable split so cables FOLLOW tilt/azimuth:
       bos.cable.Sx.array  (child of array.table): MC4 at the string end -> tied along the lower rail -> down the centre
                           rafter to the tilt axis at x~0.06 (a point on the axis does not move when tilting)
       bos.cable.Sx.drop   (child of array.base): from the axis point down the centre front post to the junction box
                           top at the azimuth axis (0,0) (a point on the azimuth axis does not move when rotating)
       bos.junction        static combiner/junction box on the roof under the array centre
       bos.cable.Sx.wall   (child of the static empty bos.cable.Sx): junction -> tray -> DCDB
       bos.mc4.Sx.pos/neg  children of array.table (follow tilt)."""
    mc4_world = {}
    for sname in ('S1', 'S2'):
        arr, drop = MB(), MB()
        for (sn, pol, xm, xa, joff) in CONDS:
            if sn != sname:
                continue
            ci = 1 if pol == 'pos' else 2
            # --- array part (table-local)
            pm = Vector((xm, RAIL_Y - 0.05, -0.075))
            sgn = 1 if xm < 0 else -1          # direction toward the centre
            # MC4 mated pair (separate node for the hotspot)
            cm = MB()
            d = Vector((sgn, 0, 0))
            mc4(cm, frame_to(pm - d * 0.06, d), male=True, m_body=0)
            mc4(cm, frame_to(pm + d * 0.065, -d), male=False, m_body=0)
            lead_pts = sag_path([pm - d * 0.06, pm - d * 0.2 + Vector((0, 0.15, 0.04)), Vector((pm.x - d.x * 0.3, RAIL_Y + 0.35, -0.01))], 0.02)
            add_tube(cm, lead_pts, 0.003, seg=8, mat=1)
            mk(f'bos.mc4.{sname}.{pol}', cm, [M['mc4'], M['cable']], parent=table, uv_scale=2.0)
            if (sname, pol) == ('S1', 'pos'):
                mc4_world['S1.pos'] = pm.copy()
            # home run: from the female MC4 tail, tied under the lower rail every 0.4 m, to the centre, then down the rafter
            start = pm + d * 0.13
            tie_pts = [start]
            x = start.x
            yr = RAIL_Y - 0.026 - (xa - 0.05) * 0.15
            while abs(x - xa) > 0.45:
                x += sgn * 0.4
                tie_pts.append(Vector((x, yr, -0.052)))
            tie_pts += [Vector((xa, yr, -0.06)), Vector((xa, 0.35, -0.085)), Vector((xa, 0.06, -0.06)), Vector((xa, 0.0, -0.004))]
            P = sag_path(tie_pts, 0.014)
            add_tube(arr, P, 0.003, seg=8, mat=0)
            ties(arr, P, 0.38, 3)
            add_cyl(arr, 0.0038, 0.03, 8, ci, m=frame_to(P[3], P[4] - P[3]))
            # --- drop part (base-local): axis point -> down the centre front post -> junction top at (0,0)
            a0 = Vector((xa, TILT_AXIS_Y, -0.004))
            jt = Vector((joff[0], joff[1], JZ - BASE_Z))
            dp = [a0, Vector((xa + 0.01, TILT_AXIS_Y - 0.03, -0.12)), Vector((0.045 + 0.01 * (xa - 0.05) / 0.014, TILT_AXIS_Y - 0.035, -0.30)),
                  Vector((0.05, TILT_AXIS_Y - 0.03, -0.27 - 0.0)), Vector((0.04, -0.55, JZ - BASE_Z + 0.06)), jt + Vector((0, 0, 0.05)), jt]
            P2 = bezier_pts(dp, 6)
            add_tube(drop, P2, 0.003, seg=8, mat=0)
            ties(drop, P2[:20], 0.12, 3)
        mk(f'bos.cable.{sname}.array', arr, [M['cable'], M['red'], M['blue'], M['tie']], parent=table, uv_scale=2.0)
        mk(f'bos.cable.{sname}.drop', drop, [M['cable'], M['red'], M['blue'], M['tie']], parent=base, uv_scale=2.0)
    # junction box (static) at the azimuth axis
    jb = MB()
    add_rbox(jb, 0.34, 0.34, 0.05, r=0.01, seg=1, mat=1, center=(0, 0, 0), bevel_z=0.008)           # plinth
    add_rbox(jb, 0.20, 0.16, JZ - 0.05 - 0.004, r=0.012, seg=2, mat=0, center=(0, 0, 0.05), bevel_z=0.004)
    add_rbox(jb, 0.204, 0.164, 0.006, r=0.012, seg=2, mat=0, center=(0, 0, JZ - 0.006), bevel_z=0.002)
    add_lathe(jb, [(0.02, 0.0), (0.02, 0.012), (0.014, 0.02), (0.01, 0.024)], 8, 2, m=Matrix.Translation((0, 0, JZ)), smooth=False)
    for sx in (-1, 1):
        add_lathe(jb, [(0.012, 0.0), (0.012, 0.01), (0.008, 0.018)], 6, 2, m=frame_to(Vector((-0.10, sx * 0.03, 0.11)), (-1, 0, 0)), smooth=False)
    mk('bos.junction', jb, [M['junction'], M['concrete'], M['rubber']], uv_scale=2.0)
    return mc4_world


def build_tray_and_wall_cables(M):
    keys = ['galv', 'concrete']
    K = {k: i for i, k in enumerate(keys)}
    mb = MB()
    tz, tw, th = 0.12, 0.10, 0.05
    x0t = -0.30
    xc = DCDB_X + 0.06
    # tray: junction -> west along y=TRAY_Y -> north along x=xc -> up the wall
    add_box(mb, (xc - tw / 2, TRAY_Y - tw / 2, tz), (x0t, TRAY_Y + tw / 2, tz + 0.002), K['galv'])
    for sgn in (-1, 1):
        add_box(mb, (xc - tw / 2, TRAY_Y + sgn * tw / 2 - 0.001, tz), (x0t, TRAY_Y + sgn * tw / 2 + 0.001, tz + th), K['galv'])
    add_box(mb, (xc - tw / 2, TRAY_Y + tw / 2, tz), (xc + tw / 2, WALL_Y - 0.1, tz + 0.002), K['galv'])
    for sgn in (-1, 1):
        add_box(mb, (xc + sgn * tw / 2 - 0.001, TRAY_Y + tw / 2, tz), (xc + sgn * tw / 2 + 0.001, WALL_Y - 0.1, tz + th), K['galv'])
    # perforations: slots in the tray floor suggested by thin dark-free cross ribs
    for i in range(int((x0t - xc) / 0.15)):
        x = xc + 0.1 + i * 0.15
        add_box(mb, (x - 0.004, TRAY_Y - tw / 2, tz + 0.002), (x + 0.004, TRAY_Y + tw / 2, tz + 0.004), K['galv'])
    for x in [xc + (x0t - xc) * k / 7 for k in range(8)]:
        add_box(mb, (x - 0.06, TRAY_Y - 0.09, 0), (x + 0.06, TRAY_Y + 0.09, 0.06), K['concrete'])
        add_box(mb, (x - 0.015, TRAY_Y - 0.015, 0.06), (x + 0.015, TRAY_Y + 0.015, tz), K['galv'])
    for y in [TRAY_Y + (WALL_Y - 0.3 - TRAY_Y) * k / 3 for k in range(1, 4)]:
        add_box(mb, (xc - 0.09, y - 0.06, 0), (xc + 0.09, y + 0.06, 0.06), K['concrete'])
        add_box(mb, (xc - 0.015, y - 0.015, 0.06), (xc + 0.015, y + 0.015, tz), K['galv'])
    add_box(mb, (xc - tw / 2, WALL_Y - 0.1, tz), (xc + tw / 2, WALL_Y - 0.098, 1.08), K['galv'])
    for sgn in (-1, 1):
        add_box(mb, (xc + sgn * tw / 2 - 0.001, WALL_Y - 0.1 - th, tz), (xc + sgn * tw / 2 + 0.001, WALL_Y - 0.1, 1.08), K['galv'])
    mk('bos.tray', mb, [M['galv'], M['concrete']], uv_scale=2.0)
    # wall cables: junction west gland -> tray -> DCDB
    for sname in ('S1', 'S2'):
        grp = empty(f'bos.cable.{sname}', (0, 0, 0), size=0.2)
        cb = MB()
        for (sn, pol, xm, xa, joff) in CONDS:
            if sn != sname:
                continue
            off = (xa - 0.071) * 1.4
            pts = [(-0.10, 0.03 * (1 if off > 0 else -1), 0.11), (-0.2, off, tz + 0.04), (-0.4, off, tz + 0.012),
                   (xc + 0.3, off + 0.006, tz + 0.012), (xc + off, TRAY_Y + 0.15, tz + 0.012), (xc + off, WALL_Y - 0.3, tz + 0.012),
                   (xc + off, WALL_Y - 0.13, tz + 0.1), (xc + off, WALL_Y - 0.13, 0.9), (xc + off, WALL_Y - 0.08, 1.12)]
            P = bezier_pts(pts, 8)
            add_tube(cb, P, 0.003, seg=8, mat=0)
            add_cyl(cb, 0.0038, 0.03, 8, 1 if pol == 'pos' else 2, m=frame_to(Vector(P[-6]), Vector(P[-5]) - Vector(P[-6])))
            ties(cb, P[-30:], 0.3, 3)
        mk(f'bos.cable.{sname}.wall', cb, [M['cable'], M['red'], M['blue'], M['tie']], parent=grp, uv_scale=2.0)


def build_clutter(M):
    """Static roof clutter (site.clutter) + decals (site.roof.decals)."""
    keys = ['acbody', 'acdark', 'insul', 'copper', 'terracotta', 'soil', 'leaf', 'chair', 'pvc', 'pvcw', 'net', 'galv', 'concrete']
    K = {k: i for i, k in enumerate(keys)}
    mb = MB()
    rng = random.Random(33)
    # two split-AC outdoor units on wall brackets/blocks along the north parapet
    for ax in (-1.6, 0.3):
        ay = IY - 0.42
        add_box(mb, (ax - 0.38, ay - 0.16, 0), (ax - 0.30, ay + 0.16, 0.12), K['concrete'])
        add_box(mb, (ax + 0.30, ay - 0.16, 0), (ax + 0.38, ay + 0.16, 0.12), K['concrete'])
        add_rbox(mb, 0.80, 0.30, 0.55, r=0.012, seg=2, mat=K['acbody'], center=(ax, ay, 0.12), bevel_z=0.006)
        # fan grille (front faces south, -Y): concentric rings + spokes, dark fan behind
        gc = Vector((ax - 0.1, ay - 0.151, 0.12 + 0.28))
        add_cyl(mb, 0.20, 0.004, 24, K['acdark'], m=frame_to(gc + Vector((0, 0.003, 0)), (0, -1, 0)))
        for rr in (0.06, 0.1, 0.14, 0.18, 0.205):
            add_lathe(mb, [(rr - 0.002, 0), (rr + 0.002, 0), (rr + 0.002, 0.004), (rr - 0.002, 0.004)], 24, K['acdark'], m=frame_to(gc, (0, -1, 0)), smooth=False)
        for k in range(6):
            a = math.pi * k / 6
            add_box(mb, (-0.205, -0.002, 0), (0.205, 0.002, 0.004), K['acdark'], m=frame_to(gc, (0, -1, 0)) @ Matrix.Rotation(a, 4, 'Z'))
        # side louvres
        for k in range(10):
            z = 0.18 + k * 0.045
            add_box(mb, (ax + 0.401, ay - 0.12, z), (ax + 0.405, ay + 0.12, z + 0.012), K['acdark'])
        # service valves + insulated pipe pair to the stair room wall
        for k, rr in enumerate((0.011, 0.008)):
            yv = ay - 0.05 + k * 0.05
            P = bezier_pts([(ax + 0.40, yv, 0.2), (ax + 0.55, yv, 0.15), (ax + 0.6, yv - 0.15, 0.04), (SX1 + 0.6, IY - 0.75 - k * 0.05, 0.04),
                            (SX1 + 0.05, IY - 0.75 - k * 0.05, 0.4), (SX1 + 0.02, IY - 0.75 - k * 0.05, 1.4)], 6)
            add_tube(mb, P, rr + 0.008, seg=10, mat=K['insul'])
    # clay pots with small plants (SW corner)
    for k, (px, py, rr) in enumerate([(-8.2, -6.3, 0.16), (-7.8, -6.45, 0.13), (-8.45, -5.9, 0.12)]):
        h = rr * 1.6
        add_lathe(mb, [(rr * 0.6, 0), (rr * 0.8, h * 0.5), (rr, h * 0.92), (rr * 1.08, h * 0.95), (rr * 1.08, h), (rr * 0.92, h)], 16, K['terracotta'],
                  m=Matrix.Translation((px, py, 0)), cap_top=False)
        add_cyl(mb, rr * 0.9, 0.01, 12, K['soil'], m=Matrix.Translation((px, py, h * 0.85)))
        for j in range(7):
            a = rng.uniform(0, 6.28); r2 = rng.uniform(0.02, rr * 0.6)
            prof = [(0.0, 0.0), (0.03, 0.05), (0.035, 0.12), (0.0, 0.18 + rng.uniform(0, 0.1))]
            add_lathe(mb, prof, 5, K['leaf'], m=Matrix.Translation((px + r2 * math.cos(a), py + r2 * math.sin(a), h * 0.85)) @ Matrix.Rotation(rng.uniform(-0.4, 0.4), 4, 'X'))
    # white monobloc plastic chair near the stair door
    cxp, cyp = -6.6, 1.55
    ch = Matrix.Translation((cxp, cyp, 0)) @ Matrix.Rotation(math.radians(205), 4, 'Z')
    add_rbox(mb, 0.44, 0.42, 0.03, r=0.05, seg=3, mat=K['chair'], m=ch, center=(0, 0, 0.42), bevel_z=0.01)
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_tube(mb, [ch @ Vector((sx * 0.19, sy * 0.18, 0.43)), ch @ Vector((sx * 0.24, sy * 0.24, 0.0))], 0.018, seg=8, mat=K['chair'])
    add_rbox(mb, 0.42, 0.03, 0.40, r=0.08, seg=3, mat=K['chair'], m=ch @ Matrix.Translation((0, 0.2, 0.44)) @ Matrix.Rotation(math.radians(-10), 4, 'X'), center=(0, 0, 0), bevel_z=0.01)
    for sx in (-1, 1):
        add_box(mb, (sx * 0.22 - 0.02, -0.2, 0.42), (sx * 0.22 + 0.02, 0.2, 0.62), K['chair'], m=ch)
    # PVC: stair-room roof rain pipe and a vent stack
    add_tube(mb, [(SX1 + 0.12, SY0 + 0.6, SH + 0.1), (SX1 + 0.12, SY0 + 0.6, 0.15), (SX1 + 0.3, SY0 + 0.6, 0.03)], 0.04, seg=12, mat=K['pvcw'])
    add_cyl(mb, 0.05, 1.8, 12, K['pvc'], m=Matrix.Translation((SX0 + 0.25, SY1 - 0.15, SH + 0.12)))
    add_cyl(mb, 0.065, 0.06, 12, K['pvc'], m=Matrix.Translation((SX0 + 0.25, SY1 - 0.15, SH + 1.92)))
    # pigeon net over the stair-room ventilator (east face)
    vx = SX1 + 0.035
    mb.add([(vx, 4.15, 1.65), (vx, 5.05, 1.65), (vx, 5.05, 2.25), (vx, 4.15, 2.25)], [[0, 1, 2, 3]], K['net'],
           uvs=[[(0, 0), (4, 0), (4, 2.6), (0, 2.6)]])
    for (a, b) in [((vx, 4.15, 1.65), (vx, 5.05, 1.65)), ((vx, 4.15, 2.25), (vx, 5.05, 2.25))]:
        add_tube(mb, [a, b], 0.002, seg=4, mat=K['galv'], smooth=False)
    mk('site.clutter', mb, [M[k] for k in keys], uv_scale=1.0)
    # decals on the roof (tar patches over old cracks, hairline screed cracks)
    dm = MB()
    for (x, y, sz, rot) in [(3.2, -3.4, 0.9, 0.3), (-2.4, 4.6, 0.7, 1.1), (7.3, 1.5, 1.1, 2.0), (-7.6, -2.2, 0.6, 0.7), (1.0, 5.3, 0.5, 2.6)]:
        m = Matrix.Translation((x, y, 0.0012)) @ Matrix.Rotation(rot, 4, 'Z')
        dm.add([(-sz / 2, -sz / 2, 0), (sz / 2, -sz / 2, 0), (sz / 2, sz / 2, 0), (-sz / 2, sz / 2, 0)], [[0, 1, 2, 3]], 0,
               uvs=[[(0, 0), (1, 0), (1, 1), (0, 1)]], m=m)
    for (x, y, L, rot) in [(4.5, -4.8, 2.2, 0.4), (-3.5, -5.6, 1.6, -0.3), (6.5, -0.5, 1.8, 1.6), (-1.0, 2.8, 1.4, 0.9), (2.4, 3.6, 2.0, -0.6)]:
        m = Matrix.Translation((x, y, 0.0014)) @ Matrix.Rotation(rot, 4, 'Z')
        dm.add([(-L / 2, -L / 8, 0), (L / 2, -L / 8, 0), (L / 2, L / 8, 0), (-L / 2, L / 8, 0)], [[0, 1, 2, 3]], 1,
               uvs=[[(0, 0), (1, 0), (1, 1), (0, 1)]], m=m)
    mk('site.roof.decals', dm, [M['tar'], M['crack']], auto_uv=False, sharp=None)


def rust_decals(legs_mb, K_rust, frames_x, ys, zr, ped):
    """Rust streaks running down the pedestal sides below the base-plate bolts."""
    for x in frames_x:
        for y in ys:
            for (nx, ny) in ((0, -1), (1, 0)):
                c = Vector((x + nx * 0.161, y + ny * 0.161, zr + ped - 0.004))
                t = Vector((-ny, nx, 0))
                w, h = 0.07, 0.12
                v = [c - t * w / 2 + Vector((0, 0, -h)), c + t * w / 2 + Vector((0, 0, -h)), c + t * w / 2, c - t * w / 2]
                legs_mb.add(v, [[0, 1, 2, 3]], K_rust, uvs=[[(0, 0), (1, 0), (1, 1), (0, 1)]])


def main():
    reset()
    M = materials()
    materials_v2(M)
    roof = build_roof(M)
    tank = build_tank(M)
    stair = build_stair(M)
    base, table, mods = build_array(M)
    inv = build_inverter(M)
    din_box(M, 'bos.dcdb', 0.30, 0.36, 0.14, (DCDB_X, WALL_Y, 1.42), rows=[[0.036] * 4 + [0.054, 0.036 * 2], [0.054 * 3]])
    din_box(M, 'bos.acdb', 0.24, 0.30, 0.12, (SX1, ACDB_Y, 1.35), rows=[[0.018, 0.036, 0.072, 0.036]], face='E', with_label=False)
    build_meter(M)
    mc4_world = build_string_cables(M, base, table)
    build_tray_and_wall_cables(M)
    build_conduits(M)
    build_earth(M)
    build_clutter(M)
    build_surround(M)
    build_neighbours(M)
    build_anchors(mc4_world, table)
    if DO_AO:
        bake_ao([roof, stair, tank])
    if '--blend' in ARGS:
        p = ARGS[ARGS.index('--blend') + 1]
        bpy.ops.wm.save_as_mainfile(filepath=p)
    if '--no-export' not in ARGS:
        export_glb(os.path.join(MODELS, 'site.glb'))


if __name__ == '__main__':
    main()
