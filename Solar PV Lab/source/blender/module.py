"""Parametric PV module (2278 x 1134 x 35 mm, 144 half-cut mono cells) + hero layer meshes.

Module local frame (Blender, Z-up): centred in X/Y, frame bottom at z=0, glass up (+Z), top edge = +Y (north
when authored flat at tilt 0), bottom/front edge = -Y. Long side along Y (portrait).

Import from site.py / hero.py:  from module import build_module_meshes, place_module, build_hero
Standalone: python blender/module.py  -> exports assets/models/_module_test.glb (debug only)
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector, Matrix
from lib import (MB, add_box, add_rbox, add_cyl, add_lathe, add_tube, add_extrude, fillet_poly, bezier_pts,
                 mat, obj_from_mesh, empty, TEX, MODELS)

MM = 0.001
L, W, T = 2.278, 1.134, 0.035          # module length (Y), width (X), depth (Z)
COLS, ROWS = 6, 24
SLOT_W, SLOT_H = 0.182, 0.0915          # cell slot (u, v) in metres — must match textures.py
MAT_W, MAT_H = COLS * SLOT_W, ROWS * SLOT_H
# laminate stack heights (from frame bottom), metres
Z_BS0, Z_BS1 = 28.4 * MM, 28.8 * MM     # backsheet
Z_EB1 = 29.3 * MM                       # back EVA top
Z_CELL = 29.4 * MM                      # cell plane
Z_EF1 = 30.0 * MM                       # front EVA top
Z_G1 = 33.2 * MM                        # glass top
GROOVE = 1.6 * MM                       # laminate edge sits 1.6 mm inside frame outer face
JBOX_Y = L / 2 - 0.13                   # junction box centre (near the top edge, on the back)


# ----------------------------------------------------------------------------- materials
def materials():
    return dict(
        frame=mat('pv_frame_anodised', (0.80, 0.81, 0.82), metal=1.0, rough=0.35, tex_rough=os.path.join(TEX, 'frame_orm.png'),
                  normal_tex=os.path.join(TEX, 'frame_scratch_normal.png'), normal_strength=0.6),
        glass=mat('pv_glass', (0.01, 0.012, 0.016), metal=0.0, rough=0.03, alpha=0.15),
        cells=mat('pv_cells', (1, 1, 1), tex=os.path.join(TEX, 'cells_color.png'),
                  tex_rough=os.path.join(TEX, 'cells_orm.png'), spec=0.12,
                  normal_tex=os.path.join(TEX, 'cells_normal.png')),
        white=mat('pv_backsheet', (0.9, 0.9, 0.88), rough=0.6, tex=os.path.join(TEX, 'backsheet_color.png'), tex_scale=1.0),
        ribbon=mat('pv_ribbon', (0.78, 0.79, 0.80), metal=1.0, rough=0.3),
        label=mat('pv_label', (1, 1, 1), rough=0.45, tex=os.path.join(TEX, 'module_label_nb.png')),   # Nano Banana Pro label (cropped)
        plastic=mat('pv_jbox_plastic', (0.035, 0.036, 0.04), rough=0.55),
        cable=mat('pv_cable', (0.018, 0.018, 0.02), rough=0.45),
        mc4=mat('pv_mc4', (0.025, 0.025, 0.028), rough=0.38),
        key=mat('pv_corner_key', (0.35, 0.36, 0.37), metal=1.0, rough=0.5),
        eva=mat('pv_eva', (0.90, 0.93, 0.93), rough=0.2, alpha=0.22),
        cellback=mat('pv_cell_back', (0.52, 0.53, 0.54), metal=0.7, rough=0.5),
        diode=mat('pv_diode', (0.03, 0.03, 0.03), rough=0.35),
        tin=mat('pv_tinned_copper', (0.82, 0.80, 0.76), metal=1.0, rough=0.3),
        sealant=mat('pv_sealant', (0.92, 0.92, 0.9), rough=0.7),
        red=mat('pv_red_mark', (0.55, 0.04, 0.03), rough=0.5),
        blue=mat('pv_blue_mark', (0.02, 0.12, 0.45), rough=0.5),
    )


# ----------------------------------------------------------------------------- frame
def frame_profile():
    """(d inward, h up) in metres. Outer loop CCW + chamber hole CW."""
    o = [(0, 0), (30, 0), (30, 2.2), (12.6, 2.2), (12.6, 26.6), (13.2, 26.6), (13.2, 28.3), (GROOVE / MM, 28.3),
         (GROOVE / MM, 33.2), (13.2, 33.2), (13.2, 35), (0, 35)]
    o = [(d * MM, h * MM) for d, h in o]
    o = fillet_poly(o, 1.2 * MM, 3, idx={0, 11})
    o = fillet_poly(o, 0.6 * MM, 2, idx={i for i, p in enumerate(o) if abs(p[0] - 30 * MM) < 1e-7 or abs(p[0] - 13.2 * MM) < 1e-7 and p[1] > 33 * MM})
    hole = [(1.6, 2.2), (1.6, 26.6), (11.0, 26.6), (11.0, 2.2)]   # CW
    hole = [(d * MM, h * MM) for d, h in hole]
    return [o, hole]


def build_frame(mb, m_frame=0, m_key=1, with_keys=True):
    loops = frame_profile()
    canon = MB()
    # bars: (length, rotation about Z, translation)
    bars = [(W, 0, (0, -L / 2, 0)), (L, 90, (W / 2, 0, 0)), (W, 180, (0, L / 2, 0)), (L, 270, (-W / 2, 0, 0))]
    for length, rot, tr in bars:
        b = MB()
        add_extrude(b, loops, -length / 2, length / 2, mat=m_frame, smooth=True, mitre=True)
        mtx = Matrix.Translation(tr) @ Matrix.Rotation(math.radians(rot), 4, 'Z')
        mb.merge(b, m=mtx)
    if with_keys:
        # die-cast corner keys inside the hollow chamber (L-shaped, 60 mm legs)
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            cx, cy = sx * (W / 2), sy * (L / 2)
            d0, d1, h0, h1 = 2.0 * MM, 10.6 * MM, 2.6 * MM, 26.2 * MM
            leg = 0.06
            # leg along X
            xa, xb = sorted((cx - sx * d0, cx - sx * leg))
            ya, yb = sorted((cy - sy * d0, cy - sy * d1))
            add_box(mb, (xa, ya, h0), (xb, yb, h1), m_key)
            xa, xb = sorted((cx - sx * d0, cx - sx * d1))
            ya, yb = sorted((cy - sy * d1, cy - sy * leg))
            add_box(mb, (xa, ya, h0), (xb, yb, h1), m_key)


# ----------------------------------------------------------------------------- cells + laminate
def cells_quad(mb, z, m_cells=0, flip_back_mat=None):
    """The cell matrix quad. UV per CELL UV CONTRACT (glTF-stored): u 0->1 left->right (−X -> +X),
    v_gltf 0 at the bottom/front edge (−Y). Blender v = 1 - v_gltf (the exporter flips V)."""
    x0, x1 = -MAT_W / 2, MAT_W / 2
    y0, y1 = -MAT_H / 2, MAT_H / 2
    v = [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]
    uv = [(0, 1), (1, 1), (1, 0), (0, 0)]     # Blender UVs (bottom edge -> blender v=1 -> gltf v=0)
    mb.add(v, [[0, 1, 2, 3]], m_cells, uvs=[uv])
    if flip_back_mat is not None:
        mb.add(v, [[3, 2, 1, 0]], flip_back_mat)


def bus_ribbons(mb, z, m_ribbon):
    """Bus ribbons along the top and bottom of the cell matrix + short cell-string interconnect tabs."""
    gw = W - 2 * GROOVE
    for sy in (-1, 1):
        yc = sy * (MAT_H / 2 + 0.012)
        add_box(mb, (-MAT_W / 2 + 0.01, yc - 0.0025, z), (MAT_W / 2 - 0.01, yc + 0.0025, z + 0.0003), m_ribbon)
        # tabs from the matrix edge to the bus (one per cell column pair of strings)
        for c in range(COLS):
            xc = -MAT_W / 2 + (c + 0.5) * SLOT_W
            ya, yb = sorted((sy * MAT_H / 2, yc))
            add_box(mb, (xc - 0.03, ya, z), (xc + 0.03, yb, z + 0.0002), m_ribbon)
    # feed-through ribbons to the junction box position (top)
    for dx in (-0.06, 0.0, 0.06):
        add_box(mb, (dx - 0.003, MAT_H / 2 + 0.012, z), (dx + 0.003, JBOX_Y + 0.02, z + 0.0003), m_ribbon)


def laminate_site(mb, M):
    """Site-module laminate (minus glass and cells): white backsheet seen through the glass, bus ribbons,
    backsheet underside with nameplate label. Material indices into M list."""
    gx, gy = W / 2 - GROOVE, L / 2 - GROOVE
    # white backsheet top face (seen through glass around/between cells), slightly under the cell plane
    z = Z_CELL - 0.0002
    mb.add([(-gx, -gy, z), (gx, -gy, z), (gx, gy, z), (-gx, gy, z)], [[0, 1, 2, 3]], M['white'])
    bus_ribbons(mb, Z_CELL - 0.0001, M['ribbon'])
    # backsheet underside (faces down)
    z = Z_BS0
    mb.add([(-gx, -gy, z), (gx, -gy, z), (gx, gy, z), (-gx, gy, z)], [[3, 2, 1, 0]], M['white'])
    # nameplate label on the back (faces down), readable from below/behind: 260 x 162 mm
    lw, lh = 0.24, 0.266   # NB label aspect 0.9
    cx, cy, z = 0.0, JBOX_Y - 0.25, Z_BS0 - 0.0003
    v = [(cx + lw / 2, cy - lh / 2, z), (cx - lw / 2, cy - lh / 2, z), (cx - lw / 2, cy + lh / 2, z), (cx + lw / 2, cy + lh / 2, z)]
    # viewed from below with module top (+Y) up: image left is +X... looking up from below, +X appears on the left
    # when the viewer's head points to +Y. So u=0 at +X.
    mb.add(v, [[3, 2, 1, 0]], M['label'], uvs=[[(0, 1), (1, 1), (1, 0), (0, 0)]])


# ----------------------------------------------------------------------------- junction box, cables, MC4
def mc4(mb, mtx, male, m_body, m_metal=None):
    """MC4-style connector along local +Z (cable enters at z=0). ~62 mm long."""
    prof = [(0.0032, 0.0), (0.0062, 0.0), (0.0074, 0.0015), (0.0074, 0.016), (0.0068, 0.0175), (0.0068, 0.040),
            (0.0080, 0.042), (0.0080, 0.050)]
    if male:
        prof += [(0.0058, 0.052), (0.0058, 0.062), (0.0045, 0.0625), (0.0, 0.0625)]
    else:
        prof += [(0.0072, 0.051), (0.0072, 0.060), (0.0040, 0.0605), (0.0030, 0.057), (0.0, 0.057)]
    add_lathe(mb, prof, 16, m_body, m=mtx, cap_bottom=True, cap_top=False)
    # gland nut: 12-rib grip ring + strain-relief taper toward the cable
    add_lathe(mb, [(0.0040, -0.012), (0.0046, -0.012), (0.0070, -0.002), (0.0086, 0.002), (0.0088, 0.013), (0.0080, 0.0145)], 12, m_body, m=mtx)
    for k in range(12):
        a = 2 * math.pi * k / 12
        r = Matrix.Rotation(a, 4, 'Z')
        add_box(mb, (0.0084, -0.0008, 0.003), (0.0094, 0.0008, 0.012), m_body, m=mtx @ r)
    # locking latches (two flat wings)
    for s in (-1, 1):
        add_box(mb, (-0.003, s * 0.0068 - 0.0012, 0.038), (0.003, s * 0.0068 + 0.0012, 0.058 if male else 0.052), m_body, m=mtx)


def frame_to(p, d):
    d = Vector(d).normalized()
    q = Vector((0, 0, 1)).rotation_difference(d)
    return Matrix.Translation(p) @ q.to_matrix().to_4x4()


def jbox_body(mb, M, with_lid=True, z_top=Z_BS0):
    """Junction box glued to the backsheet: 120 x 100 mm, 22 mm deep (hangs down from z_top)."""
    bw, bd, bh = 0.120, 0.100, 0.020
    add_rbox(mb, bw, bd, bh - 0.004, r=0.006, seg=2, mat=M['plastic'], center=(0, JBOX_Y, z_top - bh + 0.004), bevel_z=0.0012)
    if with_lid:
        add_rbox(mb, bw - 0.004, bd - 0.004, 0.0045, r=0.005, seg=2, mat=M['plastic'], center=(0, JBOX_Y, z_top - bh), bevel_z=0.0015)
        # grip ribs on lid
        for i in range(5):
            x = -0.03 + i * 0.015
            add_box(mb, (x - 0.002, JBOX_Y - 0.03, z_top - bh - 0.0012), (x + 0.002, JBOX_Y + 0.03, z_top - bh), M['plastic'])
    # cable glands on both sides
    for s in (-1, 1):
        mtx = frame_to(Vector((s * bw / 2, JBOX_Y, z_top - 0.011)), (s, 0, 0))
        add_lathe(mb, [(0.0072, 0.0), (0.0072, 0.006), (0.0060, 0.009), (0.0045, 0.014), (0.0035, 0.016)], 6, M['plastic'], m=mtx, smooth=False)


def cable_paths_site():
    """Cable leads for a site module: from the jbox glands, dressed along the back, to MC4s near the side frames."""
    zc = Z_BS0 - 0.011
    paths = {}
    for s, pol in ((-1, 'neg'), (1, 'pos')):
        x0 = s * 0.075
        pts = [(x0, JBOX_Y, zc), (s * 0.16, JBOX_Y + 0.01, zc - 0.004), (s * 0.30, JBOX_Y - 0.03, Z_BS0 - 0.006),
               (s * 0.44, JBOX_Y - 0.10, Z_BS0 - 0.006), (s * (W / 2 - 0.05), JBOX_Y - 0.16, Z_BS0 - 0.008)]
        paths[pol] = pts
    return paths


def leads(mb, M, paths, end_dirs, r=0.003):
    for pol, pts in paths.items():
        P = bezier_pts(pts, 8)
        add_tube(mb, P, r, seg=8, mat=M['cable'])
        d = end_dirs.get(pol) or (P[-1] - P[-2])
        mc4(mb, frame_to(Vector(P[-1]), d), male=(pol == 'pos'), m_body=M['mc4'])
        # polarity sleeve near the gland
        m = frame_to(Vector(P[2]), Vector(P[3]) - Vector(P[2]))
        add_cyl(mb, r * 1.25, 0.012, 8, M['red'] if pol == 'pos' else M['blue'], m=m)


# ----------------------------------------------------------------------------- site module meshes
def build_module_meshes():
    """Returns dict of shared meshes for the 8 site modules."""
    mats = materials()
    out = {}
    # frame
    mb = MB(); build_frame(mb, 0, 1)
    out['frame'] = mb.mesh('pv_module_frame', [mats['frame'], mats['key']], sharp_angle=40, uv_scale=4.0)
    # glass
    mb = MB(); add_box(mb, (-W / 2 + GROOVE, -L / 2 + GROOVE, Z_EF1), (W / 2 - GROOVE, L / 2 - GROOVE, Z_G1), 0)
    out['glass'] = mb.mesh('pv_module_glass', [mats['glass']], sharp_angle=30)
    # cells
    mb = MB(); cells_quad(mb, Z_CELL, 0)
    out['cells'] = mb.mesh('pv_module_cells', [mats['cells']], auto_uv=False, sharp_angle=None)
    # laminate (white, ribbons, back + label)
    order = ['white', 'ribbon', 'label']
    M = {k: i for i, k in enumerate(order)}
    mb = MB(); laminate_site(mb, M)
    out['laminate'] = mb.mesh('pv_module_laminate', [mats[k] for k in order], uv_scale=1.0)
    # jbox + leads + MC4
    order = ['plastic', 'cable', 'mc4', 'red', 'blue']
    M = {k: i for i, k in enumerate(order)}
    mb = MB(); jbox_body(mb, M)
    leads(mb, M, cable_paths_site(), {'neg': (-0.2, -1, 0.0), 'pos': (0.2, -1, 0.0)})
    out['jbox'] = mb.mesh('pv_module_jbox', [mats[k] for k in order], sharp_angle=40)
    return out


def place_module(name, meshes, parent, loc, collection=None):
    """array.Mxx (empty) with leaf mesh children: .frame .glass .cells .laminate + bos.jbox.Mxx."""
    root = empty(name, loc, parent, collection, size=0.3)
    obj_from_mesh(f'{name}.frame', meshes['frame'], root, collection=collection)
    obj_from_mesh(f'{name}.cells', meshes['cells'], root, collection=collection)
    obj_from_mesh(f'{name}.glass', meshes['glass'], root, collection=collection)
    obj_from_mesh(f'{name}.laminate', meshes['laminate'], root, collection=collection)
    mid = name.split('.')[-1]
    obj_from_mesh(f'bos.jbox.{mid}', meshes['jbox'], root, collection=collection)
    return root


# ----------------------------------------------------------------------------- hero (exploded view)
def build_hero(collection=None):
    mats = materials()
    root = empty('hero', (0, 0, 0), None, collection, size=0.5)
    gx, gy = W / 2 - GROOVE, L / 2 - GROOVE

    def mk(name, mb, keys, **kw):
        me = mb.mesh(name + '_mesh', [mats[k] for k in keys], **kw)
        return obj_from_mesh(name, me, root, collection=collection)

    # glass (with small edge chamfer)
    mb = MB(); add_rbox(mb, 2 * gx, 2 * gy, Z_G1 - Z_EF1, r=0.003, seg=1, mat=0, center=(0, 0, Z_EF1), bevel_z=0.0006, smooth=False)
    mk('hero.glass', mb, ['glass'], sharp_angle=30)
    # front EVA
    mb = MB(); add_box(mb, (-gx, -gy, Z_CELL + 0.0002), (gx, gy, Z_EF1), 0)
    mk('hero.eva_front', mb, ['eva'])
    # cells: textured top (UV contract), cell backs underneath, ribbons
    order = ['cells', 'cellback', 'ribbon']
    mb = MB(); cells_quad(mb, Z_CELL, 0, flip_back_mat=1)
    bus_ribbons(mb, Z_CELL, 2)
    mk('hero.cells', mb, order, auto_uv=True, sharp_angle=None)
    # back EVA
    mb = MB(); add_box(mb, (-gx, -gy, Z_BS1), (gx, gy, Z_CELL - 0.0002), 0)
    mk('hero.eva_back', mb, ['eva'])
    # backsheet with label underneath
    order = ['white', 'label']
    mb = MB(); add_box(mb, (-gx, -gy, Z_BS0), (gx, gy, Z_BS1), 0)
    lw, lh = 0.24, 0.266   # NB label aspect 0.9
    cx, cy, z = 0.0, JBOX_Y - 0.25, Z_BS0 - 0.0003
    v = [(cx + lw / 2, cy - lh / 2, z), (cx - lw / 2, cy - lh / 2, z), (cx - lw / 2, cy + lh / 2, z), (cx + lw / 2, cy + lh / 2, z)]
    mb.add(v, [[3, 2, 1, 0]], 1, uvs=[[(0, 1), (1, 1), (1, 0), (0, 0)]])
    mk('hero.backsheet', mb, order)
    # frame
    mb = MB(); build_frame(mb, 0, 1)
    mk('hero.frame', mb, ['frame', 'key'], sharp_angle=40, uv_scale=4.0)
    # junction box body (open), terminals inside
    order = ['plastic', 'tin']
    mb = MB()
    bw, bd, bh, zt = 0.120, 0.100, 0.020, Z_BS0
    # open box: base plate glued to backsheet + 4 walls (hangs down from the backsheet)
    add_box(mb, (-bw / 2, JBOX_Y - bd / 2, zt - 0.002), (bw / 2, JBOX_Y + bd / 2, zt), 0)
    wt = 0.0022
    for (a, b) in [((-bw / 2, JBOX_Y - bd / 2), (bw / 2, JBOX_Y - bd / 2 + wt)), ((-bw / 2, JBOX_Y + bd / 2 - wt), (bw / 2, JBOX_Y + bd / 2)),
                   ((-bw / 2, JBOX_Y - bd / 2), (-bw / 2 + wt, JBOX_Y + bd / 2)), ((bw / 2 - wt, JBOX_Y - bd / 2), (bw / 2, JBOX_Y + bd / 2))]:
        add_box(mb, (a[0], a[1], zt - bh), (b[0], b[1], zt - 0.002), 0)
    # four terminal busbars (tinned copper) + ribbon feed-through
    for i in range(4):
        x = -0.045 + i * 0.03
        add_box(mb, (x - 0.004, JBOX_Y - 0.03, zt - 0.006), (x + 0.004, JBOX_Y + 0.03, zt - 0.002), 1)
    for s in (-1, 1):
        mtx = frame_to(Vector((s * bw / 2, JBOX_Y, zt - 0.011)), (s, 0, 0))
        add_lathe(mb, [(0.0072, 0.0), (0.0072, 0.006), (0.0060, 0.009), (0.0045, 0.014), (0.0035, 0.016)], 6, 0, m=mtx, smooth=False)
    mk('hero.jbox', mb, order, sharp_angle=40)
    # lid
    mb = MB()
    add_rbox(mb, bw, bd, 0.0045, r=0.006, seg=2, mat=0, center=(0, JBOX_Y, zt - bh - 0.0045), bevel_z=0.0015)
    for i in range(5):
        x = -0.03 + i * 0.015
        add_box(mb, (x - 0.002, JBOX_Y - 0.03, zt - bh - 0.0057), (x + 0.002, JBOX_Y + 0.03, zt - bh - 0.0045), 0)
    mk('hero.jbox.lid', mb, ['plastic'], sharp_angle=40)
    # bypass diodes between adjacent terminals (axial body + leads)
    for i in range(3):
        mb = MB()
        x = -0.03 + i * 0.03
        mtx = frame_to(Vector((x - 0.012, JBOX_Y, zt - 0.009)), (1, 0, 0))
        add_cyl(mb, 0.0026, 0.024, 10, 1, m=mtx, z0=0.0, bevel=0.0006)
        add_cyl(mb, 0.0045, 0.010, 12, 0, m=mtx, z0=0.007, bevel=0.0008)
        add_box(mb, (x - 0.0007, JBOX_Y + 0.0045, zt - 0.0091), (x + 0.0007, JBOX_Y + 0.0047, zt - 0.0089), 0)
        me = mb.mesh(f'hero.diode.{i+1}_mesh', [mats['diode'], mats['tin']], sharp_angle=40)
        obj_from_mesh(f'hero.diode.{i+1}', me, root, collection=collection)
    # cables + MC4 (longer leads, 0.9 m, dressed out from the box)
    zc = zt - 0.011
    for s, pol in ((1, 'pos'), (-1, 'neg')):
        pts = [(s * 0.075, JBOX_Y, zc), (s * 0.15, JBOX_Y, zc - 0.006), (s * 0.28, JBOX_Y - 0.05, zc - 0.02),
               (s * 0.40, JBOX_Y - 0.2, zc - 0.03), (s * 0.45, JBOX_Y - 0.42, zc - 0.03), (s * 0.43, JBOX_Y - 0.62, zc - 0.025)]
        P = bezier_pts(pts, 10)
        mb = MB(); add_tube(mb, P, 0.003, seg=10, mat=0)
        m = frame_to(Vector(P[4]), Vector(P[5]) - Vector(P[4]))
        add_cyl(mb, 0.0037, 0.014, 10, 1, m=m)
        mk(f'hero.cable.{pol}', mb, ['cable', 'red' if pol == 'pos' else 'blue'])
        mb = MB(); mc4(mb, frame_to(Vector(P[-1]), Vector(P[-1]) - Vector(P[-2])), male=(pol == 'pos'), m_body=0)
        mk(f'hero.mc4.{pol}', mb, ['mc4'], sharp_angle=40)
    return root


if __name__ == '__main__':
    from lib import reset, export_glb
    reset()
    ms = build_module_meshes()
    place_module('array.M01', ms, None, (0, 0, 0))
    export_glb(os.path.join(MODELS, '_module_test.glb'), draco=False)
