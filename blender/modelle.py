# Inselsturm - baut alle 3D-Modelle in Blender (Hintergrundmodus) und exportiert GLB-Dateien.
# Aufruf: blender -b --factory-startup --python modelle.py -- <ausgabeordner>
import bpy, bmesh, math, sys, os, random
from mathutils import Matrix, Vector, Euler

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.path.join(os.path.dirname(__file__), "..", "public", "models")
os.makedirs(OUT, exist_ok=True)
random.seed(7)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30

MATS = {}
def mat(name, color, rough=0.6, metal=0.0, emit=None, emit_str=3.0):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    color = tuple(c ** 2.2 for c in color)          # Farbangaben sind sRGB, Blender rechnet linear
    if emit: emit = tuple(c ** 2.2 for c in emit)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = emit_str
    MATS[name] = m
    return m

class Builder:
    """Sammelt Formen in einem BMesh, mit Materialindex und optional Knochengewicht."""
    def __init__(self):
        self.bm = bmesh.new()
        self.dl = self.bm.verts.layers.deform.verify()
        self.done = self.bm.faces.layers.int.new("done")
        self.mats = []
        self.groups = []

    def _mi(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def _begin(self):
        for f in self.bm.faces:
            f[self.done] = 1

    def _finish(self, verts, m, group, smooth, bevel=0.0, seg=2):
        if bevel > 0:
            edges = list({e for f in self.bm.faces if f[self.done] == 0 for e in f.edges})
            bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=seg, affect="EDGES", profile=0.5)
        faces = [f for f in self.bm.faces if f[self.done] == 0]
        verts = list({v for f in faces for v in f.verts})
        mi = self._mi(m)
        for f in faces:
            f.material_index = mi
            f.smooth = smooth
            f[self.done] = 1
        if group is not None:
            if group not in self.groups:
                self.groups.append(group)
            gi = self.groups.index(group)
            for v in verts:
                v[self.dl][gi] = 1.0
        return verts

    @staticmethod
    def M(loc, rot=(0, 0, 0), scale=(1, 1, 1)):
        S = Matrix.Diagonal((*scale, 1))
        R = Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
        return Matrix.Translation(loc) @ R @ S

    def box(self, size, loc, m, group=None, rot=(0, 0, 0), bevel=0.0, seg=2):
        self._begin()
        r = bmesh.ops.create_cube(self.bm, size=1.0, matrix=self.M(loc, rot, size))
        return self._finish(r["verts"], m, group, bevel > 0, bevel, seg)

    def cyl(self, r1, depth, loc, m, group=None, rot=(0, 0, 0), r2=None, seg=16, smooth=True, scale=(1, 1, 1)):
        self._begin()
        r = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r1,
                                  radius2=r1 if r2 is None else r2, depth=depth, matrix=self.M(loc, rot, scale))
        return self._finish(r["verts"], m, group, smooth)

    def sph(self, rad, loc, m, group=None, scale=(1, 1, 1), rot=(0, 0, 0), seg=20, rings=12):
        self._begin()
        r = bmesh.ops.create_uvsphere(self.bm, u_segments=seg, v_segments=rings, radius=rad, matrix=self.M(loc, rot, scale))
        return self._finish(r["verts"], m, group, True)

    def ico(self, rad, loc, m, group=None, scale=(1, 1, 1), sub=2, jitter=0.0, rot=(0, 0, 0)):
        self._begin()
        r = bmesh.ops.create_icosphere(self.bm, subdivisions=sub, radius=rad, matrix=self.M(loc, rot, scale))
        if jitter:
            for v in r["verts"]:
                v.co += v.co.normalized() * 0 + Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1))) * jitter
        return self._finish(r["verts"], m, group, False)

    def to_object(self, name, collection=None):
        me = bpy.data.meshes.new(name)
        self.bm.faces.layers.int.remove(self.done)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(m)
        for p in me.polygons:
            p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(40))
        ob = bpy.data.objects.new(name, me)
        (collection or bpy.context.scene.collection).objects.link(ob)
        for g in self.groups:
            ob.vertex_groups.new(name=g)
        return ob

def export(path, objs=None, anim=False):
    bpy.ops.object.select_all(action='DESELECT')
    kw = dict(filepath=path, export_format='GLB', export_apply=True, export_yup=True)
    if anim:
        kw.update(export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True,
                  export_skins=True, export_def_bones=False)
    else:
        kw.update(export_animations=False)
    bpy.ops.export_scene.gltf(**kw)
    print("EXPORT", path)

# ---------------------------------------------------------------- Figur
def build_character():
    """Gepanzerter Held: organischer Körper (Skin-Modifier + Unterteilung) und harte Rüstungsteile."""
    reset()
    MATS.clear()
    armor = mat("Armor", (0.85, 0.87, 0.9), 0.38, 0.35)
    armor2 = mat("Armor2", (0.22, 0.24, 0.28), 0.45, 0.5)
    suit = mat("Suit", (0.1, 0.11, 0.13), 0.85, 0.0)
    metal = mat("Metal", (0.55, 0.57, 0.6), 0.3, 0.9)
    visor = mat("Visor", (0.02, 0.05, 0.1), 0.08, 0.9)
    glow = mat("Glow", (0.2, 0.9, 1.0), 0.3, emit=(0.2, 0.9, 1.0), emit_str=6)
    rubber = mat("Rubber", (0.05, 0.05, 0.06), 0.9)

    # ---------- Skelett
    ad = bpy.data.armatures.new("Rig")
    arm = bpy.data.objects.new("Rig", ad)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    def bone(n, h, t, parent=None, connect=False):
        b = ad.edit_bones.new(n); b.head = h; b.tail = t; b.roll = 0
        if parent: b.parent = ad.edit_bones[parent]; b.use_connect = connect
    bone("hips", (0, 0, 0.95), (0, 0, 1.05))
    bone("spine", (0, 0, 1.05), (0, 0, 1.28), "hips", True)
    bone("chest", (0, 0, 1.28), (0, 0, 1.52), "spine", True)
    bone("head", (0, 0, 1.52), (0, 0, 1.86), "chest", True)
    for s, x in (("L", 1), ("R", -1)):
        bone("upperarm_" + s, (0.2 * x, 0, 1.45), (0.25 * x, 0, 1.17), "chest")
        bone("forearm_" + s, (0.25 * x, 0, 1.17), (0.28 * x, 0, 0.93), "upperarm_" + s, True)
        bone("hand_" + s, (0.28 * x, 0, 0.93), (0.29 * x, 0, 0.8), "forearm_" + s, True)
        bone("thigh_" + s, (0.1 * x, 0, 0.95), (0.11 * x, 0, 0.52), "hips")
        bone("shin_" + s, (0.11 * x, 0, 0.52), (0.11 * x, 0, 0.1), "thigh_" + s, True)
        bone("foot_" + s, (0.11 * x, 0, 0.1), (0.11 * x, -0.16, 0.03), "shin_" + s, True)
    bpy.ops.object.mode_set(mode='OBJECT')
    segs = {b.name: (Vector(b.head_local), Vector(b.tail_local)) for b in ad.bones}

    def seg_dist(p, a, b):
        ab = b - a
        t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
        return (a + ab * t - p).length

    # ---------- Organischer Körper über Skin-Modifier
    def skin_body(name, pts, edges, allowed):
        me = bpy.data.meshes.new(name)
        me.from_pydata([p[0] for p in pts], edges, [])
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        sk = ob.modifiers.new("Skin", 'SKIN')
        sk.use_smooth_shade = True
        for i, p in enumerate(pts):
            me.skin_vertices[0].data[i].radius = p[1]
        me.skin_vertices[0].data[0].use_root = True
        sub = ob.modifiers.new("Sub", 'SUBSURF'); sub.levels = 2; sub.render_levels = 2
        bpy.ops.object.select_all(action='DESELECT')
        bpy.context.view_layer.objects.active = ob; ob.select_set(True)
        bpy.ops.object.modifier_apply(modifier="Skin")
        bpy.ops.object.modifier_apply(modifier="Sub")
        ob.data.materials.append(suit)
        groups = {}
        for v in ob.data.vertices:
            p = v.co
            cand = sorted(((seg_dist(p, *segs[b]), b) for b in allowed(p)))
            d1, b1 = cand[0]
            ws = [(b1, 1.0)]
            if len(cand) > 1:
                d2, b2 = cand[1]
                if d2 < d1 + 0.06:
                    w2 = 0.5 * (1 - (d2 - d1) / 0.06)
                    ws = [(b1, 1 - w2), (b2, w2)]
            for b, w in ws:
                if b not in groups:
                    groups[b] = ob.vertex_groups.new(name=b)
                groups[b].add([v.index], w, 'REPLACE')
        return ob

    # Rumpf + Beine + Kopf
    T = []
    def P(co, r):
        T.append((co, r)); return len(T) - 1
    pel = P((0, 0, 0.98), (0.16, 0.115))
    sp1 = P((0, 0.0, 1.1), (0.135, 0.1))
    sp2 = P((0, 0.0, 1.24), (0.165, 0.11))
    ch1 = P((0, 0.0, 1.36), (0.205, 0.125))
    ch2 = P((0, 0.0, 1.46), (0.2, 0.11))
    nk = P((0, 0.0, 1.56), (0.055, 0.055))
    hd1 = P((0, -0.01, 1.64), (0.085, 0.095))
    hd2 = P((0, -0.0, 1.74), (0.09, 0.1))
    hd3 = P((0, 0.0, 1.77), (0.05, 0.05))
    E = [(pel, sp1), (sp1, sp2), (sp2, ch1), (ch1, ch2), (ch2, nk), (nk, hd1), (hd1, hd2), (hd2, hd3)]
    for x in (1, -1):
        hp = P((0.09 * x, 0, 0.93), (0.085, 0.085))
        th = P((0.1 * x, 0, 0.75), (0.098, 0.102))
        kn = P((0.11 * x, 0, 0.52), (0.058, 0.062))
        cf = P((0.11 * x, 0.01, 0.36), (0.068, 0.072))
        an = P((0.11 * x, 0, 0.12), (0.04, 0.045))
        to = P((0.11 * x, -0.13, 0.05), (0.04, 0.035))
        E += [(pel, hp), (hp, th), (th, kn), (kn, cf), (cf, an), (an, to)]
    core_bones = ["hips", "spine", "chest", "head"]
    def allowed_core(p):
        side = "L" if p.x > 0 else "R"
        out = list(core_bones)
        if p.z < 1.05:
            out += ["thigh_" + side, "shin_" + side, "foot_" + side]
        return out
    body = skin_body("BodyCore", T, E, allowed_core)

    arms = []
    for s, x in (("L", 1), ("R", -1)):
        T = []
        sh = P((0.19 * x, 0, 1.46), (0.065, 0.065))
        ua = P((0.225 * x, 0, 1.31), (0.07, 0.068))
        el = P((0.25 * x, 0, 1.17), (0.045, 0.045))
        fa = P((0.265 * x, 0, 1.06), (0.056, 0.052))
        wr = P((0.28 * x, 0, 0.94), (0.034, 0.03))
        hn = P((0.29 * x, -0.005, 0.86), (0.04, 0.025))
        E = [(sh, ua), (ua, el), (el, fa), (fa, wr), (wr, hn)]
        bones = ["upperarm_" + s, "forearm_" + s, "hand_" + s]
        arms.append(skin_body("Arm" + s, T, E, lambda p, b=bones: b))

    # ---------- Rüstung (harte Teile, starr an Knochen)
    B = Builder()
    # Helm
    B.sph(0.128, (0, -0.005, 1.7), armor, "head", scale=(0.95, 1.08, 1.05), seg=32, rings=18)
    B.box((0.21, 0.06, 0.055), (0, -0.122, 1.7), visor, "head", bevel=0.022, seg=3)
    B.box((0.18, 0.012, 0.008), (0, -0.15, 1.7), glow, "head", bevel=0.003)
    B.box((0.1, 0.07, 0.07), (0, -0.11, 1.62), armor2, "head", rot=(-15, 0, 0), bevel=0.02, seg=3)
    for x in (1, -1):
        B.cyl(0.028, 0.05, (0.045 * x, -0.13, 1.6), metal, "head", rot=(70, 0, 25 * x), seg=12)
        B.cyl(0.04, 0.035, (0.115 * x, 0.0, 1.69), armor2, "head", rot=(0, 90, 0), seg=16)
        B.cyl(0.02, 0.037, (0.12 * x, 0.0, 1.69), glow, "head", rot=(0, 90, 0), seg=12)
    B.box((0.025, 0.2, 0.05), (0, 0.0, 1.83), armor2, "head", rot=(-10, 0, 0), bevel=0.01, seg=2)
    B.box((0.16, 0.08, 0.06), (0, 0.075, 1.62), armor2, "head", bevel=0.02)
    # Kragen
    B.cyl(0.085, 0.06, (0, 0, 1.55), armor2, "chest", r2=0.07, seg=20)
    # Brustpanzer
    B.box((0.38, 0.08, 0.21), (0, -0.105, 1.39), armor, "chest", rot=(-6, 0, 0), bevel=0.035, seg=3)
    for x in (1, -1):
        B.box((0.14, 0.06, 0.14), (0.1 * x, -0.14, 1.4), armor, "chest", rot=(-8, 12 * x, 8 * x), bevel=0.025, seg=3)
        B.box((0.04, 0.012, 0.09), (0.12 * x, -0.165, 1.38), glow, "chest", rot=(-8, 12 * x, 8 * x), bevel=0.004)
        B.box((0.06, 0.22, 0.18), (0.19 * x, 0, 1.36), armor2, "chest", bevel=0.02)
    B.box((0.12, 0.03, 0.08), (0, -0.14, 1.3), armor2, "chest", bevel=0.012)
    # Bauchsegmente
    for i, z in enumerate((1.22, 1.15, 1.08)):
        B.box((0.2 - i * 0.015, 0.05, 0.055), (0, -0.1, z), armor if i % 2 == 0 else armor2, "spine", bevel=0.018, seg=3)
    # Rückenplatte + Energiepack
    B.box((0.34, 0.07, 0.24), (0, 0.11, 1.36), armor, "chest", bevel=0.03, seg=3)
    B.box((0.18, 0.09, 0.2), (0, 0.17, 1.3), armor2, "chest", bevel=0.03, seg=3)
    for x in (1, -1):
        B.cyl(0.035, 0.22, (0.07 * x, 0.21, 1.3), metal, "chest", seg=16)
        B.cyl(0.026, 0.02, (0.07 * x, 0.21, 1.185), glow, "chest", seg=12)
    # Gürtel mit Taschen
    B.cyl(0.175, 0.05, (0, 0, 1.0), armor2, "hips", seg=28, scale=(1, 0.78, 1))
    B.box((0.06, 0.02, 0.04), (0, -0.13, 1.0), metal, "hips", bevel=0.008)
    for a in (-55, -100, 100, 55):
        ra = math.radians(a)
        B.box((0.06, 0.04, 0.07), (math.sin(ra) * 0.165, -math.cos(ra) * 0.13, 0.98), armor2, "hips", rot=(0, 0, -a), bevel=0.012)
    # Hüftplatten
    for x in (1, -1):
        B.box((0.09, 0.05, 0.12), (0.14 * x, -0.02, 0.9), armor, "hips", rot=(0, -12 * x, 0), bevel=0.02, seg=3)
    B.box((0.12, 0.04, 0.11), (0, -0.115, 0.91), armor2, "hips", bevel=0.015)

    for s, x in (("L", 1), ("R", -1)):
        # Schulterplatten
        B.sph(0.095, (0.21 * x, 0, 1.47), armor, "upperarm_" + s, scale=(1.05, 1.1, 0.75), seg=24, rings=12)
        B.box((0.11, 0.15, 0.03), (0.23 * x, 0, 1.52), armor2, "upperarm_" + s, rot=(0, -20 * x, 0), bevel=0.012)
        B.box((0.012, 0.08, 0.04), (0.29 * x, 0, 1.46), glow, "upperarm_" + s, rot=(0, -20 * x, 0), bevel=0.004)
        B.cyl(0.066, 0.06, (0.23 * x, 0, 1.3), armor2, "upperarm_" + s, seg=18)
        # Unterarmschienen
        B.cyl(0.054, 0.17, (0.268 * x, 0, 1.05), armor, "forearm_" + s, r2=0.046, seg=20, rot=(0, -6 * x, 0))
        B.box((0.03, 0.06, 0.12), (0.315 * x, 0, 1.06), armor2, "forearm_" + s, rot=(0, -6 * x, 0), bevel=0.01)
        B.box((0.008, 0.03, 0.08), (0.332 * x, 0, 1.06), glow, "forearm_" + s, rot=(0, -6 * x, 0), bevel=0.003)
        # Handschuh
        B.box((0.05, 0.085, 0.085), (0.29 * x, -0.005, 0.87), armor2, "hand_" + s, bevel=0.018, seg=3)
        B.box((0.045, 0.075, 0.06), (0.292 * x, -0.01, 0.8), suit, "hand_" + s, bevel=0.015, seg=2)
        B.box((0.03, 0.03, 0.05), (0.27 * x, -0.055, 0.86), suit, "hand_" + s, rot=(20, 0, 0), bevel=0.01)
        # Oberschenkelplatten
        B.box((0.13, 0.05, 0.22), (0.105 * x, -0.075, 0.74), armor, "thigh_" + s, rot=(4, 0, 0), bevel=0.025, seg=3)
        B.box((0.05, 0.11, 0.18), (0.18 * x, 0, 0.76), armor2, "thigh_" + s, bevel=0.018)
        B.box((0.06, 0.012, 0.012), (0.105 * x, -0.103, 0.8), glow, "thigh_" + s, bevel=0.004)
        # Knie
        B.sph(0.06, (0.11 * x, -0.045, 0.53), armor2, "shin_" + s, scale=(1, 0.8, 1.05), seg=20, rings=10)
        B.box((0.08, 0.03, 0.07), (0.11 * x, -0.085, 0.535), armor, "shin_" + s, bevel=0.015, seg=3)
        # Schienbein
        B.box((0.1, 0.05, 0.28), (0.11 * x, -0.055, 0.3), armor, "shin_" + s, rot=(-3, 0, 0), bevel=0.025, seg=3)
        B.cyl(0.066, 0.12, (0.11 * x, 0.005, 0.22), armor2, "shin_" + s, seg=18)
        # Stiefel
        B.box((0.11, 0.25, 0.1), (0.11 * x, -0.045, 0.07), armor2, "foot_" + s, bevel=0.035, seg=3)
        B.box((0.115, 0.26, 0.03), (0.11 * x, -0.045, 0.015), rubber, "foot_" + s, bevel=0.01)
        B.box((0.1, 0.1, 0.05), (0.11 * x, -0.12, 0.1), armor, "foot_" + s, rot=(20, 0, 0), bevel=0.02, seg=2)
    hard = B.to_object("Armor")

    # ---------- Zusammenfügen
    bpy.ops.object.select_all(action='DESELECT')
    for o in [body, hard] + arms:
        o.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    body.name = "Body"
    for p in body.data.polygons:
        p.use_smooth = True
    body.data.set_sharp_from_angle(angle=math.radians(38))
    body.parent = arm
    mod = body.modifiers.new("Armature", 'ARMATURE')
    mod.object = arm

    # ---------- Animationen
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE')
    for pb in arm.pose.bones:
        pb.rotation_mode = 'XYZ'
    arm.animation_data_create()
    make_animations(arm)
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm

def make_animations(arm):
    AIM = {"upperarm_R": (-78, 0, -12), "forearm_R": (-18, 0, 0), "hand_R": (8, 0, 0),
           "upperarm_L": (-62, 0, 38), "forearm_L": (-48, 0, 0), "hand_L": (0, 0, 0)}

    def merge(*ds):
        out = {}
        for d in ds:
            out.update(d)
        return out

    def make(name, keys, loop=True):
        act = bpy.data.actions.new(name)
        arm.animation_data.action = act
        for frame, pose, hz in keys:
            for pb in arm.pose.bones:
                r = pose.get(pb.name, (0, 0, 0))
                pb.rotation_euler = [math.radians(a) for a in r]
                pb.location = (0, 0, 0)
            arm.pose.bones["hips"].location = (0, hz, 0)
            for pb in arm.pose.bones:
                pb.keyframe_insert("rotation_euler", frame=frame)
            arm.pose.bones["hips"].keyframe_insert("location", frame=frame)
        tr = arm.animation_data.nla_tracks.new()
        tr.name = name
        st = tr.strips.new(name, int(keys[0][0]), act)
        st.name = name
        arm.animation_data.action = None

    breathe = lambda a: {"spine": (a, 0, 0), "chest": (a * 0.5, 0, 0), "head": (-a, 0, 0)}
    make("Idle", [(0, merge(AIM, breathe(0)), 0), (30, merge(AIM, breathe(3), {"upperarm_R": (-76, 0, -12)}), -0.01),
                  (60, merge(AIM, breathe(0)), 0)])

    def run_pose(ph, amp=38, lean=10):
        s = 1 if ph == 0 else -1
        return merge(AIM, {
            "spine": (-lean, 0, 6 * s), "chest": (-2, 0, -6 * s), "head": (lean, 0, 0),
            "thigh_L": (-amp * s, 0, 0), "thigh_R": (amp * s, 0, 0),
            "shin_L": (70 if s < 0 else 15, 0, 0), "shin_R": (15 if s < 0 else 70, 0, 0),
            "foot_L": (-10 * s, 0, 0), "foot_R": (10 * s, 0, 0)})
    def pass_pose(side):
        p = merge(AIM, {"spine": (-10, 0, 0), "head": (10, 0, 0)})
        p["thigh_" + side] = (-5, 0, 0); p["shin_" + side] = (10, 0, 0)
        o = "R" if side == "L" else "L"
        p["thigh_" + o] = (-20, 0, 0); p["shin_" + o] = (85, 0, 0)
        return p
    make("Run", [(0, run_pose(0), -0.02), (5, pass_pose("L"), 0.05), (10, run_pose(1), -0.02),
                 (15, pass_pose("R"), 0.05), (20, run_pose(0), -0.02)])
    make("Walk", [(0, run_pose(0, 25, 3), 0), (10, pass_pose("L"), 0.02), (20, run_pose(1, 25, 3), 0),
                  (30, pass_pose("R"), 0.02), (40, run_pose(0, 25, 3), 0)])
    jump = merge(AIM, {"thigh_L": (-55, 0, 0), "shin_L": (75, 0, 0), "thigh_R": (-20, 0, 0), "shin_R": (60, 0, 0),
                        "spine": (-6, 0, 0), "foot_L": (20, 0, 0), "foot_R": (25, 0, 0)})
    jump2 = merge(AIM, {"thigh_L": (-45, 0, 0), "shin_L": (65, 0, 0), "thigh_R": (-28, 0, 0), "shin_R": (70, 0, 0),
                         "spine": (4, 0, 0)})
    make("Jump", [(0, jump, 0), (15, jump2, 0.02), (30, jump, 0)])
    fall = merge({"upperarm_L": (0, 0, -70), "upperarm_R": (0, 0, 70), "forearm_L": (-20, 0, 0), "forearm_R": (-20, 0, 0),
                  "thigh_L": (-30, 0, 0), "shin_L": (40, 0, 0), "thigh_R": (10, 0, 0), "shin_R": (30, 0, 0)})
    fall2 = merge(fall, {"upperarm_L": (0, 0, -80), "upperarm_R": (0, 0, 80), "thigh_L": (10, 0, 0), "thigh_R": (-30, 0, 0), "shin_R": (40, 0, 0)})
    make("Skydive", [(0, fall, 0), (20, fall2, 0), (40, fall, 0)])
    glide = {"upperarm_L": (-170, 0, -12), "upperarm_R": (-170, 0, 12), "forearm_L": (-5, 0, 0), "forearm_R": (-5, 0, 0),
             "thigh_L": (-15, 0, 0), "thigh_R": (-5, 0, 0), "shin_L": (20, 0, 0), "shin_R": (30, 0, 0)}
    glide2 = merge(glide, {"thigh_L": (-5, 0, 0), "thigh_R": (-15, 0, 0)})
    make("Glide", [(0, glide, 0), (30, glide2, 0), (60, glide, 0)])
    rec = merge(AIM, {"upperarm_R": (-92, 0, -12), "forearm_R": (-26, 0, 0), "upperarm_L": (-74, 0, 38), "chest": (6, 0, 0)})
    make("Shoot", [(0, AIM, 0), (2, rec, 0), (9, AIM, 0)], loop=False)
    up = {"upperarm_R": (-165, 0, -10), "forearm_R": (-30, 0, 0), "upperarm_L": (-40, 0, 20), "forearm_L": (-60, 0, 0), "chest": (10, 0, 15), "spine": (0, 0, 10)}
    down = {"upperarm_R": (-50, 0, -15), "forearm_R": (-5, 0, 0), "upperarm_L": (-40, 0, 20), "forearm_L": (-60, 0, 0), "chest": (-15, 0, -10), "spine": (-8, 0, -5)}
    make("Swing", [(0, up, 0), (6, down, -0.03), (14, up, 0)], loop=False)
    dance1 = {"upperarm_L": (0, 0, -150), "upperarm_R": (0, 0, 150), "forearm_L": (0, 0, -30), "forearm_R": (0, 0, 30),
              "spine": (0, 0, 10), "hips": (0, 0, -8), "thigh_L": (-20, 0, 0), "shin_L": (30, 0, 0), "head": (0, 0, 12)}
    dance2 = {"upperarm_L": (-30, 0, -100), "upperarm_R": (-30, 0, 100), "forearm_L": (-90, 0, 0), "forearm_R": (-90, 0, 0),
              "spine": (0, 0, -10), "hips": (0, 0, 8), "thigh_R": (-20, 0, 0), "shin_R": (30, 0, 0), "head": (0, 0, -12)}
    make("Dance", [(0, dance1, 0.03), (10, dance2, -0.04), (20, dance1, 0.03), (30, dance2, -0.04), (40, dance1, 0.03)])
    die1 = merge(AIM, {"spine": (-15, 0, 0)})
    die2 = {"hips": (-85, 0, 0), "spine": (-10, 0, 0), "upperarm_L": (-20, 0, -80), "upperarm_R": (-20, 0, 80), "thigh_L": (-30, 0, 0), "shin_L": (40, 0, 0)}
    make("Death", [(0, die1, 0), (8, merge(die1, {"hips": (-30, 0, 0)}), -0.2), (22, die2, -0.72), (40, die2, -0.72)], loop=False)

def preview(path, action_frames):
    """Rendert Kontrollbilder (Workbench)."""
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'
    sc.display.shading.color_type = 'MATERIAL'
    sc.render.resolution_x = 480; sc.render.resolution_y = 640
    sc.display.shading.show_cavity = True; sc.display.shading.cavity_type = "BOTH"; sc.display.shading.show_shadows = True
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    arm = bpy.data.objects["Rig"]
    for i, (track, frame, view) in enumerate(action_frames):
        for t in arm.animation_data.nla_tracks:
            t.mute = t.name != track
        sc.frame_set(frame)
        if view == "34":
            cam.location = (1.5, -2.0, 1.45)
            cam.rotation_euler = (Vector((0, 0, 1.15)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        elif view == "front":
            cam.location = (0, -4.2, 1.1); cam.rotation_euler = (math.radians(88), 0, 0)
        else:
            cam.location = (4.2, 0, 1.1); cam.rotation_euler = (math.radians(88), 0, math.radians(90))
        sc.render.filepath = f"{path}_{i}_{track}_{view}.png"
        bpy.ops.render.render(write_still=True)
    for t in arm.animation_data.nla_tracks:
        t.mute = False

# ---------------------------------------------------------------- Requisiten
def build_props():
    reset()
    MATS.clear()
    dark = mat("GunDark", (0.1, 0.11, 0.14), 0.4, 0.6)
    gray = mat("GunGray", (0.45, 0.48, 0.55), 0.35, 0.7)
    accent = mat("Accent", (1.0, 0.75, 0.1), 0.4)          # wird im Spiel je Seltenheit umgefärbt
    glow = mat("WeaponGlow", (0.3, 1, 1), 0.2, emit=(0.3, 1.0, 1.0), emit_str=5)
    wood = mat("Wood", (0.55, 0.32, 0.15), 0.8)
    woodd = mat("WoodDark", (0.35, 0.2, 0.09), 0.85)
    gold = mat("Gold", (1.0, 0.78, 0.2), 0.25, 0.9)
    leaf = mat("Leaf", (0.25, 0.75, 0.25), 0.7)
    leafd = mat("LeafDark", (0.12, 0.5, 0.2), 0.75)
    trunk = mat("Trunk", (0.6, 0.42, 0.25), 0.9)
    stone = mat("Stone", (0.6, 0.6, 0.64), 0.9)
    stoned = mat("StoneDark", (0.45, 0.46, 0.5), 0.9)
    red = mat("Red", (0.95, 0.2, 0.25), 0.4)
    blue = mat("Blue", (0.2, 0.55, 1.0), 0.3, emit=(0.2, 0.5, 1.0), emit_str=1.5)
    white = mat("White", (0.95, 0.95, 0.95), 0.5)
    pink = mat("Pink", (1.0, 0.45, 0.65), 0.4, emit=(1.0, 0.3, 0.6), emit_str=1.2)
    canvas = mat("Canvas", (0.98, 0.55, 0.15), 0.7)
    canvas2 = mat("Canvas2", (0.15, 0.7, 0.85), 0.7)
    flower = mat("Flower", (1.0, 0.35, 0.5), 0.6)
    flowery = mat("FlowerY", (1.0, 0.9, 0.2), 0.6)

    def obj(name, fn):
        B = Builder(); fn(B); return B.to_object(name)

    # Waffen: zeigen nach -Y (im Spiel +Z), Griff im Ursprung
    # ---------- Hochwertige Waffen (zeigen nach -Y, Griff im Ursprung, oben = +Z)
    metal = mat("GunMetal", (0.62, 0.64, 0.68), 0.28, 0.95)
    grip_m = mat("GripRubber", (0.08, 0.08, 0.09), 0.9)
    lens = mat("Lens", (0.25, 0.9, 1.0), 0.05, 0.3, emit=(0.2, 0.8, 1.0), emit_str=2.5)
    brass = mat("Brass", (0.95, 0.72, 0.3), 0.3, 0.95)

    def rail(B, y0, y1, z, w=0.032):
        L = abs(y1 - y0)
        B.box((w, L, 0.014), (0, (y0 + y1) / 2, z), metal, bevel=0.003)
        n = int(L / 0.03)
        for k in range(n):
            B.box((w + 0.008, 0.012, 0.01), (0, y0 - 0.015 - k * 0.03 if y1 < y0 else y0 + 0.015 + k * 0.03, z + 0.01), metal, bevel=0.002)

    def screws(B, pts, r=0.008):
        for (x, y, z) in pts:
            for s in (1, -1):
                B.cyl(r, 0.006, (s * x, y, z), metal, rot=(0, 90, 0), seg=10)

    def grip(B, y=0.03, z=-0.04, ang=-18, w=0.052):
        B.box((w, 0.07, 0.16), (0, y, z), grip_m, rot=(ang, 0, 0), bevel=0.018, seg=3)
        for k in range(3):
            B.cyl(0.01, w + 0.006, (0, y - 0.035 - k * 0.006, z + 0.03 - k * 0.04), dark, rot=(0, 90, 0), seg=8)
        B.box((0.012, 0.09, 0.012), (0, y - 0.07, z + 0.06), dark, bevel=0.004)          # Abzugsbügel unten
        B.box((0.012, 0.012, 0.045), (0, y - 0.115, z + 0.085), dark, bevel=0.004)
        B.box((0.008, 0.012, 0.035), (0, y - 0.065, z + 0.095), metal, rot=(20, 0, 0), bevel=0.003)  # Abzug

    def pistol(B):
        B.box((0.05, 0.24, 0.07), (0, -0.07, 0.1), metal, bevel=0.012, seg=3)                       # Schlitten
        for k in range(6):
            B.box((0.054, 0.006, 0.05), (0, 0.02 - k * 0.012, 0.105), dark, bevel=0.001)            # Riffelung
        B.box((0.046, 0.22, 0.045), (0, -0.06, 0.05), dark, bevel=0.01, seg=2)                      # Rahmen
        B.box((0.048, 0.12, 0.02), (0, -0.12, 0.027), accent, bevel=0.006)
        B.cyl(0.014, 0.03, (0, -0.2, 0.1), dark, rot=(90, 0, 0), seg=14)
        B.box((0.012, 0.02, 0.016), (0, -0.17, 0.142), lens, bevel=0.004)                           # Leuchtkorn
        B.box((0.03, 0.02, 0.016), (0, 0.035, 0.142), dark, bevel=0.004)
        B.box((0.052, 0.05, 0.02), (0, -0.04, 0.075), glow, bevel=0.004)
        grip(B, 0.02, -0.035, -15, 0.046)
        screws(B, [(0.025, -0.02, 0.05), (0.025, -0.13, 0.05)])

    def rifle(B):
        B.box((0.074, 0.42, 0.105), (0, -0.1, 0.075), dark, bevel=0.016, seg=3)                     # Gehäuse
        B.box((0.068, 0.36, 0.05), (0, -0.09, 0.15), accent, bevel=0.012, seg=3)                    # Oberteil
        rail(B, 0.08, -0.26, 0.182)
        B.box((0.072, 0.28, 0.08), (0, -0.42, 0.095), metal, bevel=0.018, seg=3)                    # Handschutz
        for k in range(4):
            for s in (1, -1):
                B.box((0.006, 0.04, 0.012), (s * 0.037, -0.33 - k * 0.055, 0.1), glow, bevel=0.002)  # Kühlschlitze
        B.cyl(0.018, 0.24, (0, -0.66, 0.1), metal, rot=(90, 0, 0), seg=16)
        B.cyl(0.03, 0.08, (0, -0.79, 0.1), dark, rot=(90, 0, 0), seg=16)                             # Mündungsbremse
        for k in range(3):
            B.box((0.064, 0.008, 0.012), (0, -0.765 - k * 0.018, 0.1), metal, bevel=0.002)
        # gebogenes Magazin
        for k in range(4):
            B.box((0.05, 0.075, 0.075), (0, -0.14 + k * 0.014, 0.01 - k * 0.05), accent if k % 2 == 0 else dark, rot=(8 + k * 7, 0, 0), bevel=0.01, seg=2)
        grip(B)
        # Gerippe-Schaft
        B.box((0.05, 0.26, 0.03), (0, 0.24, 0.12), dark, bevel=0.01)
        B.box((0.05, 0.28, 0.03), (0, 0.25, 0.02), dark, rot=(-12, 0, 0), bevel=0.01)
        B.box((0.06, 0.05, 0.16), (0, 0.39, 0.06), grip_m, bevel=0.018, seg=3)
        B.box((0.04, 0.16, 0.05), (0, 0.26, 0.075), accent, bevel=0.012)
        # Rotpunktvisier
        B.box((0.05, 0.08, 0.05), (0, -0.04, 0.215), dark, bevel=0.012, seg=2)
        B.cyl(0.018, 0.006, (0, -0.081, 0.222), lens, rot=(90, 0, 0), seg=16)
        # Energiezelle an der Seite
        B.cyl(0.022, 0.1, (0.045, -0.12, 0.08), glow, rot=(90, 0, 0), seg=12)
        B.cyl(0.026, 0.015, (0.045, -0.07, 0.08), metal, rot=(90, 0, 0), seg=12)
        B.cyl(0.026, 0.015, (0.045, -0.17, 0.08), metal, rot=(90, 0, 0), seg=12)
        screws(B, [(0.038, 0.05, 0.05), (0.038, -0.24, 0.05), (0.038, -0.3, 0.1), (0.038, -0.54, 0.1)])

    def shotgun(B):
        B.box((0.1, 0.32, 0.11), (0, -0.05, 0.08), dark, bevel=0.022, seg=3)
        B.box((0.104, 0.12, 0.04), (0, -0.07, 0.15), accent, bevel=0.01)
        for x in (-0.026, 0.026):
            B.cyl(0.03, 0.56, (x, -0.47, 0.11), metal, rot=(90, 0, 0), seg=18)
            B.cyl(0.036, 0.04, (x, -0.74, 0.11), accent, rot=(90, 0, 0), seg=18)
            B.cyl(0.022, 0.042, (x, -0.745, 0.11), grip_m, rot=(90, 0, 0), seg=14)
        B.box((0.02, 0.5, 0.012), (0, -0.46, 0.142), metal, bevel=0.003)
        # Pumpgriff mit Rillen
        B.box((0.11, 0.18, 0.07), (0, -0.4, 0.045), wood, bevel=0.025, seg=3)
        for k in range(5):
            B.box((0.114, 0.012, 0.074), (0, -0.33 - k * 0.035, 0.045), woodd, bevel=0.004)
        # Holzschaft geschwungen
        B.box((0.07, 0.16, 0.1), (0, 0.17, 0.075), wood, rot=(6, 0, 0), bevel=0.025, seg=3)
        B.box((0.07, 0.16, 0.12), (0, 0.31, 0.05), wood, rot=(14, 0, 0), bevel=0.03, seg=3)
        B.box((0.075, 0.03, 0.14), (0, 0.4, 0.04), grip_m, rot=(14, 0, 0), bevel=0.012)
        grip(B, 0.04, -0.03, -20, 0.056)
        # Patronenhalter
        for k in range(4):
            B.cyl(0.013, 0.055, (0.058, -0.02 - k * 0.032, 0.085), red, rot=(0, 90, 0), seg=10)
            B.cyl(0.014, 0.012, (0.083, -0.02 - k * 0.032, 0.085), brass, rot=(0, 90, 0), seg=10)
        B.box((0.012, 0.14, 0.05), (0.052, -0.07, 0.085), grip_m, bevel=0.004)
        B.box((0.104, 0.05, 0.03), (0, -0.16, 0.16), glow, bevel=0.006)

    def sniper(B):
        B.box((0.075, 0.5, 0.1), (0, -0.1, 0.075), dark, bevel=0.016, seg=3)
        B.box((0.07, 0.42, 0.045), (0, -0.1, 0.14), accent, bevel=0.012)
        B.cyl(0.022, 0.62, (0, -0.66, 0.1), metal, rot=(90, 0, 0), seg=16)
        for k in range(5):
            B.cyl(0.025, 0.04, (0, -0.42 - k * 0.09, 0.1), dark, rot=(90, 0, 0), seg=16)              # Kühlringe
        B.cyl(0.034, 0.1, (0, -1.0, 0.1), dark, rot=(90, 0, 0), seg=16)
        for k in range(3):
            B.box((0.074, 0.01, 0.016), (0, -0.97 - k * 0.025, 0.1), metal, bevel=0.002)
        # Zielfernrohr
        B.cyl(0.034, 0.34, (0, -0.12, 0.225), dark, rot=(90, 0, 0), seg=24)
        B.cyl(0.048, 0.08, (0, -0.31, 0.225), dark, rot=(90, 0, 0), r2=0.036, seg=24)
        B.cyl(0.042, 0.06, (0, 0.07, 0.225), dark, rot=(90, 0, 0), r2=0.034, seg=24)
        B.cyl(0.04, 0.005, (0, -0.352, 0.225), lens, rot=(90, 0, 0), seg=24)
        B.cyl(0.032, 0.005, (0, 0.1, 0.225), lens, rot=(90, 0, 0), seg=24)
        B.cyl(0.02, 0.035, (0.04, -0.12, 0.225), accent, rot=(0, 90, 0), seg=14)
        B.cyl(0.02, 0.035, (0, -0.12, 0.262), accent, seg=14)
        for y in (-0.2, -0.04):
            B.box((0.03, 0.03, 0.06), (0, y, 0.18), metal, bevel=0.006)
        # Verschluss
        B.cyl(0.008, 0.07, (0.05, 0.06, 0.11), metal, rot=(0, 90, 0), seg=8)
        B.sph(0.016, (0.088, 0.06, 0.11), metal)
        # Schaft mit Wangenauflage
        B.box((0.06, 0.34, 0.1), (0, 0.3, 0.06), accent, bevel=0.025, seg=3)
        B.box((0.05, 0.16, 0.035), (0, 0.27, 0.13), grip_m, bevel=0.012)
        B.box((0.065, 0.035, 0.15), (0, 0.48, 0.05), grip_m, bevel=0.012)
        B.box((0.05, 0.08, 0.14), (0, -0.16, -0.02), dark, rot=(6, 0, 0), bevel=0.012)                # Magazin
        grip(B, 0.06, -0.035, -16, 0.05)
        # eingeklapptes Zweibein
        for x in (-0.018, 0.018):
            B.cyl(0.008, 0.26, (x, -0.62, 0.065), metal, rot=(90, 0, 0), seg=8)
        B.box((0.06, 0.03, 0.025), (0, -0.5, 0.07), dark, bevel=0.006)
        B.box((0.08, 0.18, 0.012), (0, -0.1, 0.03), glow, bevel=0.004)

    def smg(B):
        B.box((0.066, 0.3, 0.1), (0, -0.06, 0.075), dark, bevel=0.016, seg=3)
        B.box((0.06, 0.22, 0.04), (0, -0.07, 0.14), accent, bevel=0.01)
        rail(B, 0.04, -0.18, 0.165, 0.028)
        B.cyl(0.032, 0.2, (0, -0.31, 0.085), metal, rot=(90, 0, 0), seg=18)                           # Schalldämpfer
        for k in range(4):
            B.cyl(0.035, 0.012, (0, -0.24 - k * 0.04, 0.085), dark, rot=(90, 0, 0), seg=18)
        B.box((0.045, 0.06, 0.25), (0, -0.12, -0.08), accent, rot=(4, 0, 0), bevel=0.012, seg=2)       # langes Magazin
        B.box((0.048, 0.062, 0.03), (0, -0.125, -0.2), dark, bevel=0.008)
        B.box((0.035, 0.04, 0.1), (0, -0.2, 0.0), grip_m, rot=(-8, 0, 0), bevel=0.012)                 # Vordergriff
        grip(B, 0.03, -0.035, -14, 0.048)
        for z in (0.12, 0.04):
            B.box((0.022, 0.2, 0.022), (0, 0.15, z), metal, bevel=0.006)                              # Klappschaft
        B.box((0.05, 0.03, 0.12), (0, 0.26, 0.08), grip_m, bevel=0.01)
        B.box((0.07, 0.1, 0.02), (0, -0.05, 0.12), glow, bevel=0.004)
        screws(B, [(0.034, 0.0, 0.05), (0.034, -0.15, 0.05)])

    def hammer(B):
        B.cyl(0.024, 0.72, (0, 0, 0.18), wood, seg=12)
        for z in (-0.12, -0.06, 0.0):
            B.cyl(0.028, 0.035, (0, 0, z), grip_m, seg=12)
        B.cyl(0.032, 0.05, (0, 0, -0.19), accent, seg=12)
        B.box((0.2, 0.1, 0.1), (0.03, 0, 0.56), metal, bevel=0.022, seg=3)
        B.cyl(0.062, 0.06, (0.155, 0, 0.56), metal, rot=(0, 90, 0), seg=20)
        B.cyl(0.066, 0.02, (0.19, 0, 0.56), accent, rot=(0, 90, 0), seg=20)
        for s in (1, -1):
            B.cyl(0.03, 0.16, (-0.13, 0.025 * s, 0.55), metal, rot=(0, -100, 0), r2=0.004, seg=10)    # Klaue
        B.box((0.1, 0.104, 0.02), (0.03, 0, 0.56), glow, bevel=0.005)
        B.box((0.06, 0.11, 0.06), (0.0, 0, 0.5), accent, bevel=0.01)

    def glider(B):
        # Gleitschirm: gewölbter Flügel
        for i in range(-4, 5):
            a = i * 0.16
            B.box((0.34, 0.9, 0.05), (math.sin(a) * 1.4, 0, math.cos(a) * 1.4 - 1.4 + 2.2), canvas if i % 2 else canvas2,
                  rot=(0, math.degrees(a), 0), bevel=0.02)
        for x in (-1, 1):
            B.cyl(0.008, 1.9, (0.55 * x, 0, 1.15), white, rot=(0, -20 * x, 0), seg=6)
    def chest(B):
        B.box((0.9, 0.55, 0.45), (0, 0, 0.225), wood, bevel=0.03)
        for x in (-0.4, 0.4):
            B.box((0.06, 0.57, 0.47), (x, 0, 0.235), gold, bevel=0.01)
        B.box((0.92, 0.04, 0.06), (0, -0.28, 0.4), gold, bevel=0.01)
    def chest_lid(B):
        # Deckel mit Drehpunkt hinten oben (Ursprung)
        B.cyl(0.275, 0.9, (0, 0.275, 0), wood, rot=(0, 90, 0), seg=20, scale=(1, 1, 1))
        for x in (-0.4, 0.4):
            B.cyl(0.285, 0.06, (x, 0.275, 0), gold, rot=(0, 90, 0), seg=20)
        B.box((0.12, 0.05, 0.14), (0, -0.01, -0.02), gold, bevel=0.02)
        B.box((0.88, 0.55, 0.02), (0, 0.275, -0.01), woodd)
    def oak(B):
        bark = mat("Bark", (0.45, 0.3, 0.2), 0.95)
        B.cyl(0.36, 3.4, (0, 0, 1.7), bark, r2=0.22, seg=10)
        for (rx, rz, ln) in ((35, 0, 1.6), (-30, 120, 1.5), (40, 240, 1.4)):
            ca, sa = math.cos(math.radians(rz)), math.sin(math.radians(rz))
            B.cyl(0.13, ln, (ca * 0.45, sa * 0.45, 3.0), bark, rot=(0, abs(rx), rz), r2=0.06, seg=8)
        blobs = [(0, 0, 4.6, 1.9), (1.3, 0.3, 4.0, 1.4), (-1.2, 0.6, 4.1, 1.4), (0.3, -1.3, 4.0, 1.35), (-0.4, 1.2, 4.9, 1.3),
                 (0.9, -0.6, 5.3, 1.2), (-0.9, -0.7, 5.0, 1.15), (0.2, 0.4, 5.8, 1.1)]
        for i, (x, y, z, r) in enumerate(blobs):
            B.ico(r, (x, y, z), leaf if i % 3 else leafd, sub=2, jitter=0.06)
    def palm(B):

        h = 6.0
        segs = 9
        for i in range(segs):
            t = i / segs
            x = math.sin(t * 1.3) * 0.9
            B.cyl(0.26 - t * 0.1, h / segs + 0.05, (x, 0, h * t + h / segs / 2), trunk if i % 2 else woodd,
                  rot=(0, math.degrees(math.cos(t * 1.3) * 0.25), 0), r2=0.24 - t * 0.1, seg=10)
        top = (math.sin(1.3) * 0.9, 0, h)
        for k in range(8):
            ang = k * 45 + random.uniform(-10, 10)
            for j in range(4):
                d = 0.5 + j * 0.65
                droop = -0.15 * j * j
                ca, sa = math.cos(math.radians(ang)), math.sin(math.radians(ang))
                B.box((0.75, 0.42 - j * 0.07, 0.04), (top[0] + ca * d, sa * d, top[2] + droop + 0.1),
                      leaf if k % 2 else leafd, rot=(0, 12 + j * 14, ang))
        for k in range(3):
            B.sph(0.17, (top[0] + 0.15 * math.cos(k * 2.1), 0.15 * math.sin(k * 2.1), h - 0.2), woodd)
    def pine(B):
        B.cyl(0.22, 1.6, (0, 0, 0.8), trunk, seg=8, r2=0.18)
        for i, (r, z) in enumerate([(1.9, 1.6), (1.55, 2.6), (1.15, 3.5), (0.75, 4.3)]):
            B.cyl(r, 1.6, (0, 0, z + 0.6), leafd if i % 2 else leaf, r2=0.05, seg=9, smooth=False)
    def bush(B):
        for k in range(5):
            a = k * 1.25
            B.ico(0.55 + random.random() * 0.2, (math.cos(a) * 0.45, math.sin(a) * 0.45, 0.45), leaf if k % 2 else leafd, sub=1, jitter=0.05)
        for k in range(4):
            a = k * 1.6 + 0.4
            B.sph(0.08, (math.cos(a) * 0.7, math.sin(a) * 0.7, 0.75), flower if k % 2 else flowery)
    def rock(B):
        B.ico(1.0, (0, 0, 0.5), stone, scale=(1.3, 1.0, 0.8), sub=1, jitter=0.18)
        B.ico(0.55, (0.8, 0.4, 0.3), stoned, scale=(1, 1, 0.8), sub=1, jitter=0.1)
    def potion(B):
        B.sph(0.16, (0, 0, 0.16), blue, seg=16, rings=10)
        B.cyl(0.05, 0.12, (0, 0, 0.34), white, seg=10)
        B.cyl(0.06, 0.05, (0, 0, 0.42), wood, seg=10)
    def medkit(B):
        B.box((0.4, 0.28, 0.22), (0, 0, 0.11), white, bevel=0.04)
        B.box((0.06, 0.29, 0.16), (0, 0, 0.12), red, bevel=0.01)
        B.box((0.16, 0.29, 0.06), (0, 0, 0.12), red, bevel=0.01)
        B.box((0.06, 0.29, 0.16), (0, -0.001, 0.12), red, rot=(0, 0, 90), bevel=0.01)
    def bandage(B):
        B.cyl(0.11, 0.12, (0, 0, 0.06), white, seg=14)
        B.cyl(0.04, 0.125, (0, 0, 0.06), pink, seg=10)
    def ammo(B):
        B.box((0.42, 0.26, 0.22), (0, 0, 0.11), mat("Olive", (0.35, 0.45, 0.2), 0.7), bevel=0.03)
        B.box((0.44, 0.06, 0.05), (0, 0, 0.23), dark, bevel=0.01)
        for x in (-0.1, 0, 0.1):
            B.cyl(0.025, 0.1, (x, 0.08, 0.27), gold, seg=8)
    def crate(B):
        B.box((1.0, 1.0, 1.0), (0, 0, 0.5), wood, bevel=0.03)
        for z in (0.08, 0.92):
            B.box((1.02, 1.02, 0.1), (0, 0, z), woodd, bevel=0.01)
        B.box((1.02, 0.1, 1.3), (0, -0.0, 0.5), woodd, rot=(0, 45, 0))
    def airship(B):
        bal = mat("Balloon", (1.0, 0.85, 0.2), 0.5)
        bal2 = mat("Balloon2", (0.95, 0.35, 0.2), 0.5)
        B.sph(3.0, (0, 0, 6), bal, scale=(1, 2.4, 1), seg=24, rings=16)
        for k in range(3):
            a = math.radians(40 + 50 * k)
            B.cyl(3.04 * math.sin(a), 0.35, (0, -7.2 * math.cos(a), 6), bal2, rot=(90, 0, 0), seg=24)
        B.box((2.2, 5.0, 1.4), (0, 0, 1.6), wood, bevel=0.2)
        B.box((2.3, 5.1, 0.25), (0, 0, 2.35), woodd, bevel=0.05)
        for x in (-1, 1):
            for y in (-1.8, 1.8):
                B.cyl(0.05, 2.8, (0.9 * x, y, 3.6), dark, seg=6)
        B.box((0.2, 1.5, 1.6), (0, 7.0, 6), bal2, bevel=0.1)
        B.box((1.6, 1.5, 0.2), (0, 7.0, 6), bal2, bevel=0.1)
        for x in (-1, 1):
            B.cyl(0.5, 0.2, (1.3 * x, 2.6, 1.6), gray, rot=(90, 0, 0), seg=16)
        for i in range(-2, 3):
            B.box((0.05, 0.5, 0.3), (1.12, i * 0.9, 1.7), glow, bevel=0.02)
            B.box((0.05, 0.5, 0.3), (-1.12, i * 0.9, 1.7), glow, bevel=0.02)
    def house(B):
        wall = mat("HouseWall", (0.98, 0.9, 0.75), 0.9)
        roof = mat("Roof", (0.85, 0.3, 0.25), 0.7)
        trim = mat("Trim", (0.3, 0.55, 0.85), 0.6)
        B.box((6, 5, 0.3), (0, 0, 0.15), stoned)
        # Wände mit Tür (vorne) und Fenstern
        B.box((6, 0.3, 3.2), (0, 2.35, 1.9), wall)
        B.box((0.3, 5, 3.2), (2.85, 0, 1.9), wall)
        B.box((0.3, 5, 3.2), (-2.85, 0, 1.9), wall)
        B.box((2.2, 0.3, 3.2), (-1.9, -2.35, 1.9), wall)
        B.box((2.2, 0.3, 3.2), (1.9, -2.35, 1.9), wall)
        B.box((1.6, 0.3, 1.0), (0, -2.35, 3.0), wall)
        for x in (-1.9, 1.9):
            B.box((1.0, 0.34, 0.9), (x, -2.35, 2.1), trim)
        B.box((1.7, 0.34, 0.12), (0, -2.35, 2.5), trim)
        B.box((7, 3.4, 0.25), (0, -1.45, 4.1), roof, rot=(-35, 0, 0))
        B.box((7, 3.4, 0.25), (0, 1.45, 4.1), roof, rot=(35, 0, 0))
        B.box((0.25, 4.8, 1.0), (2.85, 0, 3.9), wall, rot=(0, 0, 0))
        B.box((0.25, 4.8, 1.0), (-2.85, 0, 3.9), wall)
        B.box((0.6, 0.6, 1.4), (1.5, 1.2, 4.8), stoned)
        B.box((0.75, 0.75, 0.15), (1.5, 1.2, 5.55), stone)
        # Fensterrahmen, Blumenkästen, Vordach, Fensterläden
        frame = mat("Frame", (0.98, 0.98, 0.96), 0.6)
        glass = mat("Glass", (0.55, 0.8, 0.95), 0.08, 0.2)
        shutter = mat("Shutter", (0.25, 0.55, 0.35), 0.7)
        for x in (-1.9, 1.9):
            B.box((1.14, 0.36, 1.04), (x, -2.35, 2.1), frame, bevel=0.02)
            B.box((0.94, 0.38, 0.84), (x, -2.35, 2.1), glass)
            B.box((0.06, 0.4, 0.84), (x, -2.35, 2.1), frame)
            B.box((1.0, 0.25, 0.2), (x, -2.6, 1.55), wood, bevel=0.02)
            for k in range(4):
                B.sph(0.08, (x - 0.36 + k * 0.24, -2.6, 1.7), flower if k % 2 else flowery)
            for s in (-1, 1):
                B.box((0.4, 0.06, 1.0), (x + s * 0.8, -2.52, 2.1), shutter, bevel=0.015)
        for y in (-1.0, 1.0):
            for x in (-2.85, 2.85):
                B.box((0.36, 1.04, 1.04), (x, y, 2.1), frame, bevel=0.02)
                B.box((0.38, 0.84, 0.84), (x, y, 2.1), glass)
        B.box((2.4, 1.2, 0.12), (0, -2.95, 3.6), roof, rot=(-15, 0, 0))
        for x in (-1.05, 1.05):
            B.cyl(0.06, 3.4, (x, -3.45, 1.9), frame, seg=8)
        B.box((1.8, 1.2, 0.12), (0, -2.9, 0.24), wood, bevel=0.02)
        B.box((6.1, 0.08, 0.25), (0, -2.52, 0.45), stoned)
        B.box((6.1, 0.08, 0.25), (0, 2.52, 0.45), stoned)
    def tower(B):
        wall = mat("TowerWall", (0.85, 0.82, 0.78), 0.9)
        trim = mat("Trim", (0.3, 0.55, 0.85), 0.6)
        B.cyl(2.2, 9, (0, 0, 4.5), wall, seg=12, smooth=False, r2=1.9)
        B.cyl(2.6, 0.5, (0, 0, 9.2), trim, seg=12, smooth=False)
        for k in range(12):
            a = k * math.pi / 6
            B.box((0.5, 0.5, 0.6), (math.cos(a) * 2.4, math.sin(a) * 2.4, 9.75), wall)
        B.box((1.2, 0.4, 2.2), (0, -2.15, 1.1), mat("WoodDark", (0.35, 0.2, 0.09), 0.85))
    def lighthouse(B):
        wall = mat("HouseWall", (0.98, 0.9, 0.75), 0.9)
        for i in range(6):
            B.cyl(2.0 - i * 0.18, 2.4, (0, 0, 1.2 + i * 2.4), red if i % 2 else white, seg=16, r2=1.82 - i * 0.18)
        B.cyl(1.5, 0.3, (0, 0, 14.6), dark, seg=16)
        B.cyl(0.9, 1.6, (0, 0, 15.5), mat("LightGlass", (1, 0.95, 0.6), 0.1, emit=(1, 0.9, 0.5), emit_str=6), seg=16)
        B.cyl(1.1, 1.0, (0, 0, 16.8), red, r2=0.1, seg=16)
    def windmill(B):
        B.cyl(1.4, 7, (0, 0, 3.5), white, seg=10, r2=1.0, smooth=False)
        B.cyl(1.2, 1.6, (0, 0, 7.6), mat("Roof", (0.85, 0.3, 0.25), 0.7), r2=0.1, seg=10, smooth=False)
    def windmill_blades(B):
        B.cyl(0.25, 0.4, (0, 0, 0), dark, rot=(90, 0, 0), seg=10)
        for k in range(4):
            a = k * 90
            B.box((0.6, 0.08, 3.6), (math.sin(math.radians(a)) * 2.0, -0.2, math.cos(math.radians(a)) * 2.0), canvas, rot=(0, a, 0))
    def dock(B):
        for i in range(10):
            B.box((2.4, 0.38, 0.12), (0, i * 0.42, 0.6), wood if i % 2 else woodd, bevel=0.02)
        for y in (0, 3.8):
            for x in (-1.1, 1.1):
                B.cyl(0.12, 2.0, (x, y, 0), woodd, seg=8)
    def barrel(B):
        B.cyl(0.38, 1.0, (0, 0, 0.5), red, seg=16)
        for z in (0.15, 0.85):
            B.cyl(0.4, 0.06, (0, 0, z), dark, seg=16)
    def tent(B):
        B.cyl(1.8, 2.4, (0, 0, 1.2), canvas2, r2=0.05, seg=6, smooth=False)
        B.cyl(0.05, 2.8, (0, 0, 1.4), wood, seg=6)

    items = [("W_Pistol", pistol), ("W_Rifle", rifle), ("W_Shotgun", shotgun), ("W_Sniper", sniper), ("W_SMG", smg),
             ("W_Hammer", hammer), ("Glider", glider), ("Chest_Base", chest), ("Chest_Lid", chest_lid), ("Palm", palm), ("Oak", oak),
             ("Pine", pine), ("Bush", bush), ("Rock", rock), ("Potion", potion), ("Medkit", medkit), ("Bandage", bandage),
             ("Ammo", ammo), ("Crate", crate), ("Airship", airship), ("House", house), ("Tower", tower),
             ("Lighthouse", lighthouse), ("Windmill", windmill), ("WindmillBlades", windmill_blades), ("Dock", dock),
             ("Barrel", barrel), ("Tent", tent)]
    for i, (n, fn) in enumerate(items):
        o = obj(n, fn)
        o.location = ((i % 8) * 8.0, (i // 8) * 8.0, 0)   # nur zur Übersicht; im Spiel wird die Position zurückgesetzt

if __name__ == "__main__":
    build_character()
    export(os.path.join(OUT, "held.glb"), anim=True)
    if os.environ.get("INSELSTURM_VORSCHAU"):
        preview(os.environ["INSELSTURM_VORSCHAU"], [("Idle", 0, "34"), ("Idle", 0, "front"), ("Idle", 0, "side"), ("Run", 0, "side"),
                ("Run", 5, "side"), ("Jump", 0, "side"), ("Glide", 0, "front"), ("Dance", 0, "front"), ("Death", 30, "side"),
                ("Swing", 0, "side"), ("Skydive", 0, "front")])
    build_props()
    export(os.path.join(OUT, "requisiten.glb"))
