import bpy, sys, os
fbx = os.environ["FBX"]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx)
for o in bpy.data.objects:
    info = f"{o.type:9} {o.name}"
    if o.type == 'MESH':
        me = o.data
        info += f" verts={len(me.vertices)} mats={[m.name for m in me.materials]}"
        if me.shape_keys: info += f" shapekeys={len(me.shape_keys.key_blocks)}"
    if o.type == 'ARMATURE':
        info += f" bones={len(o.data.bones)}"
    print(info)
for o in bpy.data.objects:
    if o.type == 'MESH' and o.data.shape_keys:
        print(o.name, [k.name for k in o.data.shape_keys.key_blocks][:120])
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
print([b.name for b in arm.data.bones][:80])
for img in bpy.data.images: print('IMG', img.name, img.filepath, img.size[:], img.has_data)
print('dims', [ (o.name, tuple(round(v,2) for v in o.dimensions)) for o in bpy.data.objects if o.type=='MESH'])
