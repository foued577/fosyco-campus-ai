"""Rendu de contrôle d'un GLB (Cycles CPU) : buste, bras baissés, éclairage studio."""
import bpy, os, math
from mathutils import Vector, Euler

GLB, PNG = os.environ["GLB"], os.environ["PNG"]
ARM_DOWN = float(os.environ.get("ARM_DOWN", "70"))  # degrés
AXIS = os.environ.get("AXIS", "Z")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)

arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="POSE")
for side, sign in (("L", 1), ("R", -1)):
    pb = arm.pose.bones.get(f"Bip01 {side} UpperArm")
    if pb:
        pb.rotation_mode = "XYZ"
        rot = [0.0, 0.0, 0.0]; rot["XYZ".index(AXIS)] = math.radians(ARM_DOWN) * sign
        pb.rotation_euler = Euler(rot, "XYZ")
bpy.ops.object.mode_set(mode="OBJECT")
bpy.context.view_layer.update()

head = arm.pose.bones["Bip01 Head"]
hw = arm.matrix_world @ head.head
scene = bpy.context.scene
cam_data = bpy.data.cameras.new("cam"); cam_data.lens = 70
cam = bpy.data.objects.new("cam", cam_data); scene.collection.objects.link(cam)
target = hw + Vector((0, 0, -0.12))
cam.location = target + Vector((0, -float(os.environ.get("DIST","1.6")), 0.02))
cam.rotation_euler = (Vector((0, 0, 0)) - Vector((0, 0, 0))).to_track_quat("Z", "Y").to_euler()
direction = target - cam.location
cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
scene.camera = cam

def light(name, loc, energy, size=1.0, color=(1, 1, 1)):
    ld = bpy.data.lights.new(name, "AREA"); ld.energy = energy; ld.size = size; ld.color = color
    lo = bpy.data.objects.new(name, ld); scene.collection.objects.link(lo)
    lo.location = target + Vector(loc)
    lo.rotation_euler = (target - lo.location).to_track_quat("-Z", "Y").to_euler()
light("key", (0.9, -1.2, 0.6), 120, 1.2, (1, 0.96, 0.9))
light("fill", (-1.1, -0.9, 0.1), 45, 1.5, (0.9, 0.95, 1))
light("rim", (-0.5, 1.0, 0.7), 90, 0.8, (0.85, 0.9, 1))
world = bpy.data.worlds.new("w"); scene.world = world
world.use_nodes = True; world.node_tree.nodes["Background"].inputs[0].default_value = (0.08, 0.11, 0.2, 1)

scene.render.engine = "CYCLES"; scene.cycles.samples = int(os.environ.get("SAMPLES","24")); scene.cycles.device = "CPU"
R=int(os.environ.get("RES","640")); scene.render.resolution_x = R; scene.render.resolution_y = R
scene.render.filepath = PNG
bpy.ops.render.render(write_still=True)
print("RENDU", PNG)
