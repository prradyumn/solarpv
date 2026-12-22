"""Shared helpers for the Solar PV Lab Blender build scripts (headless bpy 5.0).

Conventions
- Blender is Z-up; the glTF exporter converts to Y-up: glTF (x, y, z) = Blender (x, z, -y).
  So Blender +Y = north (glTF -Z), Blender -Y = south (glTF +Z).
- Everything is metres. Geometry is built procedurally; no modifiers are left on objects
  (we bake geometry ourselves) so linked duplicates export as one shared glTF mesh.
"""
import math, os
import bpy, bmesh
from mathutils import Vector, Matrix
from mathutils.geometry import tessellate_polygon

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BLD = os.path.join(ROOT, 'blender')
TEX = os.path.join(BLD, 'tex')
MODELS = os.path.join(ROOT, 'assets', 'models')
RENDERS = os.path.join(ROOT, 'docs', 'renders')


# ----------------------------------------------------------------------------- scene
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.unit_settings.system = 'METRIC'
    return s


def coll(name, parent=None):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in (parent or bpy.context.scene.collection).children:
        (parent or bpy.context.scene.collection).children.link(c)
    return c


def empty(name, loc=(0, 0, 0), parent=None, collection=None, size=0.2):
    o = bpy.data.objects.new(name, None)
    o.empty_display_size = size
    o.empty_display_type = 'PLAIN_AXES'
    (collection or bpy.context.scene.collection).objects.link(o)
    if parent:
        o.parent = parent
    o.location = loc
    return o


def obj_from_mesh(name, me, parent=None, loc=(0, 0, 0), collection=None, rot=None):
    o = bpy.data.objects.new(name, me)
    (collection or bpy.context.scene.collection).objects.link(o)
    if parent:
        o.parent = parent
    o.location = loc
    if rot:
        o.rotation_euler = rot
    return o


# ----------------------------------------------------------------------------- mesh builder
class MB:
    """Tiny mesh builder: accumulate verts/faces with per-face material index and UVs."""

    def __init__(self):
        self.v, self.f, self.mi, self.uv, self.smooth, self.col = [], [], [], [], [], []

    def add(self, verts, faces, mat=0, uvs=None, smooth=False, m=None, colors=None):
        base = len(self.v)
        if m is not None:
            verts = [m @ Vector(p) for p in verts]
        self.v.extend([tuple(p) for p in verts])
        self.col.extend(colors if colors is not None else [None] * len(verts))
        for k, f in enumerate(faces):
            self.f.append([base + i for i in f])
            self.mi.append(mat)
            self.smooth.append(smooth)
            if uvs is not None:
                self.uv.append(uvs[k])
            else:
                self.uv.append(None)
        return base

    def merge(self, other, m=None, mat_map=None):
        base = len(self.v)
        vs = other.v if m is None else [tuple(m @ Vector(p)) for p in other.v]
        self.v.extend(vs)
        self.col.extend(other.col)
        for f, mi, uv, sm in zip(other.f, other.mi, other.uv, other.smooth):
            self.f.append([base + i for i in f])
            self.mi.append(mat_map.get(mi, mi) if mat_map else mi)
            self.uv.append(uv)
            self.smooth.append(sm)

    def mesh(self, name, mats=(), auto_uv=True, sharp_angle=35, uv_scale=1.0):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        me.update()
        for m in mats:
            me.materials.append(m)
        if self.mi:
            me.polygons.foreach_set('material_index', self.mi)
            me.polygons.foreach_set('use_smooth', self.smooth)
        uvl = me.uv_layers.new(name='UVMap')
        # explicit UVs where given, else box projection (world-scale, metres * uv_scale)
        for p, uv in zip(me.polygons, self.uv):
            if uv is not None:
                for li, u in zip(p.loop_indices, uv):
                    uvl.data[li].uv = u
            elif auto_uv:
                n = p.normal
                ax = max(range(3), key=lambda i: abs(n[i]))
                for li in p.loop_indices:
                    co = me.vertices[me.loops[li].vertex_index].co
                    if ax == 0:
                        u = (co.y * (1 if n.x > 0 else -1), co.z)
                    elif ax == 1:
                        u = (co.x * (-1 if n.y > 0 else 1), co.z)
                    else:
                        u = (co.x, co.y)
                    uvl.data[li].uv = (u[0] * uv_scale, u[1] * uv_scale)
        if any(c is not None for c in self.col):
            ca = me.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
            for i, c in enumerate(self.col):
                c = c or (1.0, 1.0, 1.0)
                ca.data[i].color_srgb = (c[0], c[1], c[2], 1.0)
        if sharp_angle is not None:
            try:
                me.set_sharp_from_angle(angle=math.radians(sharp_angle))
            except Exception:
                pass
        me.validate()
        return me


def box_faces():
    return [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]


def add_box(mb, mn, mx, mat=0, m=None):
    x0, y0, z0 = mn
    x1, y1, z1 = mx
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
         (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    return mb.add(v, box_faces(), mat, m=m)


def rounded_rect(w, h, r, seg=3, cx=0.0, cy=0.0):
    """2D rounded rectangle polygon (CCW)."""
    r = min(r, w / 2 - 1e-5, h / 2 - 1e-5)
    pts = []
    for cxo, cyo, a0 in ((w / 2 - r, -h / 2 + r, -90), (w / 2 - r, h / 2 - r, 0),
                         (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            pts.append((cx + cxo + r * math.cos(a), cy + cyo + r * math.sin(a)))
    return pts


def add_rbox(mb, w, d, h, r=0.004, seg=2, mat=0, m=None, bevel_z=0.002, center=(0, 0, 0), smooth=True):
    """Box with rounded vertical edges and small chamfered top/bottom rim (soft look). Bottom at center.z."""
    cx, cy, cz = center
    outer = rounded_rect(w, d, r, seg)
    bz = min(bevel_z, h / 3)
    inner = rounded_rect(w - 2 * bz, d - 2 * bz, max(r - bz, 0.0005), seg) if bz > 0 else outer
    rings = []
    if bz > 0:
        rings = [(inner, 0), (outer, bz), (outer, h - bz), (inner, h)]
    else:
        rings = [(outer, 0), (outer, h)]
    n = len(outer)
    verts = []
    for poly, z in rings:
        verts += [(cx + x, cy + y, cz + z) for x, y in poly]
    faces = []
    for k in range(len(rings) - 1):
        for i in range(n):
            j = (i + 1) % n
            faces.append([k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i])
    faces.append(list(range(n))[::-1])
    faces.append([len(rings) * n - n + i for i in range(n)])
    return mb.add(verts, faces, mat, smooth=smooth, m=m)


def add_cyl(mb, r, h, seg=16, mat=0, m=None, cap=True, smooth=True, z0=0.0, bevel=0.0):
    """Cylinder along +Z from z0 to z0+h."""
    prof = [(r - bevel, z0), (r, z0 + bevel), (r, z0 + h - bevel), (r - bevel, z0 + h)] if bevel > 0 else [(r, z0), (r, z0 + h)]
    return add_lathe(mb, prof, seg, mat, m, cap_bottom=cap, cap_top=cap, smooth=smooth)


def add_lathe(mb, prof, seg=16, mat=0, m=None, cap_bottom=True, cap_top=True, smooth=True, a0=0.0):
    """Revolve a (r, z) profile around Z."""
    verts, faces = [], []
    n = len(prof)
    for s in range(seg):
        a = a0 + 2 * math.pi * s / seg
        ca, sa = math.cos(a), math.sin(a)
        verts += [(r * ca, r * sa, z) for r, z in prof]
    for s in range(seg):
        t = (s + 1) % seg
        for i in range(n - 1):
            faces.append([s * n + i, t * n + i, t * n + i + 1, s * n + i + 1])
    if cap_bottom and prof[0][0] > 1e-6:
        faces.append([s * n for s in range(seg)][::-1])
    if cap_top and prof[-1][0] > 1e-6:
        faces.append([s * n + n - 1 for s in range(seg)])
    return mb.add(verts, faces, mat, smooth=smooth, m=m)


def add_tube(mb, pts, r, seg=8, mat=0, smooth=True, cap=True):
    """Sweep a circle along a polyline (list of Vector-like). Parallel-transport frames."""
    P = [Vector(p) for p in pts]
    n = len(P)
    T = []
    for i in range(n):
        if i == 0:
            t = P[1] - P[0]
        elif i == n - 1:
            t = P[-1] - P[-2]
        else:
            t = (P[i + 1] - P[i]).normalized() + (P[i] - P[i - 1]).normalized()
        T.append(t.normalized())
    up = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
    N = T[0].cross(up).normalized()
    verts = []
    for i in range(n):
        if i > 0:
            # parallel transport
            b = T[i - 1].cross(T[i])
            if b.length > 1e-8:
                ang = T[i - 1].angle(T[i])
                N = Matrix.Rotation(ang, 3, b.normalized()) @ N
        B = T[i].cross(N).normalized()
        for s in range(seg):
            a = 2 * math.pi * s / seg
            verts.append(tuple(P[i] + (N * math.cos(a) + B * math.sin(a)) * r))
    faces = []
    for i in range(n - 1):
        for s in range(seg):
            t = (s + 1) % seg
            faces.append([i * seg + s, i * seg + t, (i + 1) * seg + t, (i + 1) * seg + s])
    if cap:
        faces.append(list(range(seg))[::-1])
        faces.append([(n - 1) * seg + s for s in range(seg)])
    return mb.add(verts, faces, mat, smooth=smooth)


def bezier_pts(ctrl, steps=12):
    """Catmull-Rom through control points -> dense polyline."""
    C = [Vector(c) for c in ctrl]
    out = []
    for i in range(len(C) - 1):
        p0 = C[i - 1] if i > 0 else C[i]
        p1, p2 = C[i], C[i + 1]
        p3 = C[i + 2] if i + 2 < len(C) else C[i + 1]
        for k in range(steps):
            t = k / steps
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(C[-1])
    return out


def add_extrude(mb, loops, x0, x1, mat=0, smooth=False, mitre=None, m=None, cap=True):
    """Extrude 2D profile loops (list of [(d, h)]; first = outer CCW, others = holes) along +X from x0 to x1.
    Profile coords: d -> +Y (inward), h -> +Z. If mitre=True, a point at inward distance d spans [x0+d, x1-d]."""
    faces, verts = [], []
    cap0, cap1 = [], []
    for li, loop in enumerate(loops):
        n = len(loop)
        b = len(verts)
        for d, h in loop:
            a = x0 + (d if mitre else 0)
            c = x1 - (d if mitre else 0)
            verts.append((a, d, h))
            verts.append((c, d, h))
        for i in range(n):
            j = (i + 1) % n
            faces.append([b + 2 * i, b + 2 * j, b + 2 * j + 1, b + 2 * i + 1])
        cap0.append([b + 2 * i for i in range(n)])
        cap1.append([b + 2 * i + 1 for i in range(n)])
    base = mb.add(verts, [], mat, m=m)
    # flip side faces if outer loop is CW in (d,h)
    area = sum(loops[0][i][0] * loops[0][(i + 1) % len(loops[0])][1] - loops[0][(i + 1) % len(loops[0])][0] * loops[0][i][1]
               for i in range(len(loops[0])))
    for f in faces:
        ff = f if area < 0 else f[::-1]
        mb.f.append([base + i for i in ff]); mb.mi.append(mat); mb.uv.append(None); mb.smooth.append(smooth)
    if cap:
        for capl, flip in ((cap0, True), (cap1, False)):
            polys = [[Vector((verts[i][1], verts[i][2], 0)) for i in l] for l in capl]
            tris = tessellate_polygon(polys)
            flat = [i for l in capl for i in l]
            for t in tris:
                tri = [flat[t[0]], flat[t[1]], flat[t[2]]]
                # orient: cap0 faces -X, cap1 faces +X
                a, b2, c = (Vector(verts[k]) for k in tri)
                nrm = (b2 - a).cross(c - a)
                want = -1 if flip else 1
                if nrm.x * want < 0:
                    tri = tri[::-1]
                mb.f.append([base + k for k in tri]); mb.mi.append(mat); mb.uv.append(None); mb.smooth.append(False)
    return base


def fillet_poly(pts, r, seg=2, idx=None):
    """Round the corners of a closed polygon. idx = set of corner indices to round (None = all)."""
    out = []
    n = len(pts)
    for i in range(n):
        p = Vector(pts[i]); a = Vector(pts[i - 1]); b = Vector(pts[(i + 1) % n])
        if (idx is not None and i not in idx) or r <= 0:
            out.append(tuple(p)); continue
        da, db = (a - p), (b - p)
        la, lb = da.length, db.length
        rr = min(r, la * 0.45, lb * 0.45)
        da.normalize(); db.normalize()
        p0 = p + da * rr; p1 = p + db * rr
        for k in range(seg + 1):
            t = k / seg
            q = (1 - t) ** 2 * p0 + 2 * (1 - t) * t * p + t * t * p1
            out.append((q.x, q.y))
    return out


# ----------------------------------------------------------------------------- materials
_MATS = {}


def mat(name, color=(0.8, 0.8, 0.8), metal=0.0, rough=0.5, alpha=1.0, emit=None, coat=0.0, coat_rough=0.05,
        tex=None, tex_rough=None, tex_scale=None, ao_tex=None, normal_tex=None, spec=0.5, alpha_tex=False, normal_strength=1.0):
    """Principled material. tex = colour image path (sRGB). tex_rough = packed ORM-like image (G rough, B metal)."""
    if name in _MATS:
        return _MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Metallic'].default_value = metal
    p.inputs['Roughness'].default_value = rough
    if 'Specular IOR Level' in p.inputs:
        p.inputs['Specular IOR Level'].default_value = spec
    if alpha < 1:
        p.inputs['Alpha'].default_value = alpha
        try:
            m.surface_render_method = 'BLENDED'
        except Exception:
            pass
        try:
            m.blend_method = 'BLEND'
        except Exception:
            pass
    if coat > 0:
        p.inputs['Coat Weight'].default_value = coat
        p.inputs['Coat Roughness'].default_value = coat_rough
    if emit is not None:
        p.inputs['Emission Color'].default_value = (*emit[0], 1)
        p.inputs['Emission Strength'].default_value = emit[1]
    uvnode = None
    if tex_scale is not None:
        uvnode = nt.nodes.new('ShaderNodeTexCoord')
        mp = nt.nodes.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (tex_scale, tex_scale, 1)
        nt.links.new(uvnode.outputs['UV'], mp.inputs['Vector'])
        uvnode = mp
    if tex:
        it = nt.nodes.new('ShaderNodeTexImage')
        it.image = load_img(tex)
        if uvnode:
            nt.links.new(uvnode.outputs[0], it.inputs['Vector'])
        if color != (1, 1, 1) and color != (0.8, 0.8, 0.8) and False:
            pass
        nt.links.new(it.outputs['Color'], p.inputs['Base Color'])
        if alpha_tex:
            nt.links.new(it.outputs['Alpha'], p.inputs['Alpha'])
            try:
                m.surface_render_method = 'BLENDED'
            except Exception:
                pass
    if tex_rough:
        it = nt.nodes.new('ShaderNodeTexImage')
        it.image = load_img(tex_rough, non_color=True)
        if uvnode:
            nt.links.new(uvnode.outputs[0], it.inputs['Vector'])
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(it.outputs['Color'], sep.inputs['Color'])
        nt.links.new(sep.outputs['Green'], p.inputs['Roughness'])
        nt.links.new(sep.outputs['Blue'], p.inputs['Metallic'])
    if normal_tex:
        it = nt.nodes.new('ShaderNodeTexImage')
        it.image = load_img(normal_tex, non_color=True)
        if uvnode:
            nt.links.new(uvnode.outputs[0], it.inputs['Vector'])
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nm.inputs['Strength'].default_value = normal_strength
        nt.links.new(it.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], p.inputs['Normal'])
    if ao_tex:
        add_gltf_ao(m, ao_tex)
    _MATS[name] = m
    return m


def use_vertex_color(m, attr='Col'):
    """Base colour = image x Color Attribute (multiply) — exported as COLOR_0 (three.js multiplies it)."""
    nt = m.node_tree
    p = nt.nodes.get('Principled BSDF')
    link = p.inputs['Base Color'].links[0] if p.inputs['Base Color'].links else None
    vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = attr
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
    mix.inputs['Factor'].default_value = 1.0
    if link:
        nt.links.new(link.from_socket, mix.inputs[6])
    else:
        mix.inputs[6].default_value = p.inputs['Base Color'].default_value
    nt.links.new(vc.outputs['Color'], mix.inputs[7])
    nt.links.new(mix.outputs[2], p.inputs['Base Color'])


def load_img(path, non_color=False):
    nm = os.path.basename(path)
    im = bpy.data.images.get(nm)
    if im is None:
        im = bpy.data.images.load(path)
    if non_color:
        im.colorspace_settings.name = 'Non-Color'
    return im


def gltf_settings_group():
    g = bpy.data.node_groups.get('glTF Material Output')
    if g:
        return g
    g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
    g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    g.interface.new_socket('Thickness', in_out='INPUT', socket_type='NodeSocketFloat')
    return g


def add_gltf_ao(m, ao_path, uv_name='UV1'):
    """Hook an AO image on UV1 into the glTF exporter's occlusion slot (ignored by Cycles)."""
    nt = m.node_tree
    g = nt.nodes.new('ShaderNodeGroup')
    g.node_tree = gltf_settings_group()
    it = nt.nodes.new('ShaderNodeTexImage')
    it.image = load_img(ao_path, non_color=True)
    uvm = nt.nodes.new('ShaderNodeUVMap')
    uvm.uv_map = uv_name
    nt.links.new(uvm.outputs['UV'], it.inputs['Vector'])
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(it.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Red'], g.inputs['Occlusion'])


# ----------------------------------------------------------------------------- export
def export_glb(path, objects=None, draco=True):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    kw = dict(filepath=path, export_format='GLB', export_yup=True, export_apply=False,
              export_texcoords=True, export_normals=True, export_materials='EXPORT',
              export_image_format='WEBP', export_image_quality=88,
              export_cameras=False, export_lights=False, export_extras=False,
              export_draco_mesh_compression_enable=draco,
              export_draco_mesh_compression_level=6,
              export_draco_position_quantization=16,
              export_draco_normal_quantization=10,
              export_draco_texcoord_quantization=14)
    if objects is not None:
        for o in bpy.context.scene.objects:
            o.select_set(o in objects)
        kw['use_selection'] = True
    try:
        bpy.ops.export_scene.gltf(**kw)
    except TypeError as e:
        print('export kw issue', e)
        for k in ('export_image_quality',):
            kw.pop(k, None)
        bpy.ops.export_scene.gltf(**kw)
    print('EXPORTED', path, os.path.getsize(path) / 1e6, 'MB')
