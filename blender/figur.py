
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
    pel = P((0, 0, 0.98), (0.15, 0.11))
    sp1 = P((0, 0.0, 1.1), (0.135, 0.1))
    sp2 = P((0, 0.0, 1.24), (0.15, 0.105))
    ch1 = P((0, 0.0, 1.36), (0.18, 0.115))
    ch2 = P((0, 0.0, 1.46), (0.17, 0.1))
    nk = P((0, 0.0, 1.56), (0.055, 0.055))
    hd1 = P((0, -0.01, 1.64), (0.085, 0.095))
    hd2 = P((0, -0.0, 1.74), (0.09, 0.1))
    hd3 = P((0, 0.0, 1.8), (0.06, 0.06))
    E = [(pel, sp1), (sp1, sp2), (sp2, ch1), (ch1, ch2), (ch2, nk), (nk, hd1), (hd1, hd2), (hd2, hd3)]
    for x in (1, -1):
        hp = P((0.09 * x, 0, 0.93), (0.085, 0.085))
        th = P((0.1 * x, 0, 0.75), (0.085, 0.09))
        kn = P((0.11 * x, 0, 0.52), (0.058, 0.062))
        cf = P((0.11 * x, 0.01, 0.36), (0.06, 0.065))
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
        ua = P((0.225 * x, 0, 1.31), (0.062, 0.06))
        el = P((0.25 * x, 0, 1.17), (0.045, 0.045))
        fa = P((0.265 * x, 0, 1.06), (0.05, 0.048))
        wr = P((0.28 * x, 0, 0.94), (0.034, 0.03))
        hn = P((0.29 * x, -0.005, 0.86), (0.04, 0.025))
        E = [(sh, ua), (ua, el), (el, fa), (fa, wr), (wr, hn)]
        bones = ["upperarm_" + s, "forearm_" + s, "hand_" + s]
        arms.append(skin_body("Arm" + s, T, E, lambda p, b=bones: b))

    # ---------- Rüstung (harte Teile, starr an Knochen)
    B = Builder()
    # Helm
    B.sph(0.118, (0, -0.005, 1.71), armor, "head", scale=(0.95, 1.08, 1.05), seg=32, rings=18)
    B.box((0.2, 0.06, 0.05), (0, -0.115, 1.705), visor, "head", bevel=0.022, seg=3)
    B.box((0.17, 0.012, 0.008), (0, -0.142, 1.705), glow, "head", bevel=0.003)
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
    B.box((0.34, 0.08, 0.2), (0, -0.095, 1.39), armor, "chest", rot=(-6, 0, 0), bevel=0.035, seg=3)
    for x in (1, -1):
        B.box((0.13, 0.06, 0.13), (0.09 * x, -0.13, 1.4), armor, "chest", rot=(-8, 12 * x, 8 * x), bevel=0.025, seg=3)
        B.box((0.04, 0.012, 0.09), (0.12 * x, -0.165, 1.38), glow, "chest", rot=(-8, 12 * x, 8 * x), bevel=0.004)
        B.box((0.06, 0.2, 0.18), (0.165 * x, 0, 1.36), armor2, "chest", bevel=0.02)
    B.box((0.12, 0.03, 0.08), (0, -0.14, 1.3), armor2, "chest", bevel=0.012)
    # Bauchsegmente
    for i, z in enumerate((1.22, 1.15, 1.08)):
        B.box((0.2 - i * 0.015, 0.05, 0.055), (0, -0.1, z), armor if i % 2 == 0 else armor2, "spine", bevel=0.018, seg=3)
    # Rückenplatte + Energiepack
    B.box((0.3, 0.07, 0.24), (0, 0.1, 1.36), armor, "chest", bevel=0.03, seg=3)
    B.box((0.18, 0.09, 0.2), (0, 0.16, 1.3), armor2, "chest", bevel=0.03, seg=3)
    for x in (1, -1):
        B.cyl(0.035, 0.22, (0.07 * x, 0.2, 1.3), metal, "chest", seg=16)
        B.cyl(0.026, 0.02, (0.07 * x, 0.2, 1.185), glow, "chest", seg=12)
    # Gürtel mit Taschen
    B.cyl(0.165, 0.05, (0, 0, 1.0), armor2, "hips", seg=28, scale=(1, 0.78, 1))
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

