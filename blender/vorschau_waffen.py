import sys, os, math, bpy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import modelle
from mathutils import Vector
out = sys.argv[sys.argv.index("--") + 1]
modelle.build_props()
sc = bpy.context.scene
names = ["W_Pistol", "W_SMG", "W_Rifle", "W_Shotgun", "W_Sniper", "W_Hammer"]
for o in list(sc.objects):
    if o.name not in names: o.hide_render = True
for i, n in enumerate(names):
    o = bpy.data.objects[n]; o.location = (0, 0, -i * 0.45); o.rotation_euler = (0, 0, 0)
    if n == "W_Hammer": o.rotation_euler = (0, math.radians(90), 0); o.location = (0, 0.3, -i * 0.45 + 0.1)
sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'MATERIAL'; sc.display.shading.show_cavity = True; sc.display.shading.cavity_type = 'BOTH'; sc.display.shading.show_shadows = True
world = bpy.data.worlds.new("W"); world.use_nodes = True; world.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.55, 0.65, 1); world.node_tree.nodes["Background"].inputs[1].default_value = 1.0; sc.world = world
sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", 'SUN')); sun.data.energy = 3; sun.rotation_euler = (math.radians(40), math.radians(20), math.radians(30)); sc.collection.objects.link(sun)
cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); sc.collection.objects.link(cam); sc.camera = cam
cam.location = (2.6, 0.2, -1.1); cam.rotation_euler = (Vector((0, 0.05, -1.12)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.lens = 50
sc.render.resolution_x = 900; sc.render.resolution_y = 1100
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
print("RENDER", sc.render.engine)
