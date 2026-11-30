"""
Conversion d'un personnage Microsoft Rocketbox (MIT) en GLB pour le web.
Entrée : variables d'environnement SRC (dossier du personnage), NAME (identifiant), OUT (fichier .glb).
- chemins de textures réparés (les FBX pointent vers D:/temp/...)
- textures réduites (1024 px), cartes spéculaires retirées (inutiles en PBR, lourdes)
- seuls les blendshapes utiles sont conservés (visèmes, clignements, regard, sourcils, sourire)
- export GLB : squelette + morph targets, textures JPEG (PNG pour l'opacité)
"""
import bpy, os, glob

SRC, NAME, OUT = os.environ["SRC"], os.environ["NAME"], os.environ["OUT"]
TEX_SIZE = int(os.environ.get("TEX_SIZE", "1024"))
KEEP_PREFIX = ("AA_VI_",)  # 15 visèmes
KEEP_NAMES = {
    "AK_09_EyeBlinkLeft", "AK_10_EyeBlinkRight", "AK_03_BrowInnerUp", "AK_01_BrowDownLeft", "AK_02_BrowDownRight",
    "AK_04_BrowOuterUpLeft", "AK_05_BrowOuterUpRight", "AK_25_JawOpen", "AK_44_MouthSmileLeft", "AK_45_MouthSmileRight",
    "AK_19_EyeSquintLeft", "AK_20_EyeSquintRight", "AK_11_EyeLookDownLeft", "AK_12_EyeLookDownRight",
    "AK_17_EyeLookUpLeft", "AK_18_EyeLookUpRight", "AK_13_EyeLookInLeft", "AK_14_EyeLookInRight",
    "AK_15_EyeLookOutLeft", "AK_16_EyeLookOutRight", "AK_27_MouthClose",
}

bpy.ops.wm.read_factory_settings(use_empty=True)
fbx = glob.glob(os.path.join(SRC, "Export", "*_facial.fbx"))[0]
bpy.ops.import_scene.fbx(filepath=fbx)

# Textures : chemins réparés et taille réduite
tex_dir = os.path.join(SRC, "Textures")
for img in list(bpy.data.images):
    base = os.path.basename(img.filepath.replace("\\", "/"))
    path = os.path.join(tex_dir, base)
    if not os.path.exists(path):
        print("TEXTURE MANQUANTE", base); continue
    img.filepath = path
    img.reload()
    if img.size[0] > TEX_SIZE:
        img.scale(TEX_SIZE, TEX_SIZE)

# Matériaux : spéculaire retiré ; opacité branchée sur l'alpha
for mat in bpy.data.materials:
    if not mat.use_nodes: continue
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf: continue
    for link in list(nt.links):
        if link.to_node == bsdf and "Specular" in link.to_socket.name:
            nt.links.remove(link)
    bsdf.inputs["Roughness"].default_value = 0.62
    if "IOR Level" in bsdf.inputs: bsdf.inputs["IOR Level"].default_value = 0.35
    for n in nt.nodes:
        if n.type == "TEX_IMAGE" and n.image and "opacity" in n.image.name.lower() + os.path.basename(n.image.filepath).lower():
            nt.links.new(n.outputs["Color"], bsdf.inputs["Alpha"])
            mat.blend_method = "HASHED" if hasattr(mat, "blend_method") else None
            try: mat.surface_render_method = "DITHERED"
            except Exception: pass

# Blendshapes : on ne garde que l'utile
for o in bpy.data.objects:
    if o.type != "MESH" or not o.data.shape_keys: continue
    bpy.context.view_layer.objects.active = o
    keys = o.data.shape_keys.key_blocks
    for k in list(keys)[1:]:
        if not (k.name.startswith(KEEP_PREFIX) or k.name in KEEP_NAMES):
            o.shape_key_remove(k)
    print(o.name, "blendshapes conservés :", len(o.data.shape_keys.key_blocks) - 1)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format="GLB",
    export_image_format="AUTO", export_jpeg_quality=82,
    export_morph=True, export_morph_normal=False, export_skins=True,
    export_animations=False, export_apply=False, export_yup=True,
    export_extras=False, export_cameras=False, export_lights=False,
)
print("OK", OUT, os.path.getsize(OUT) // 1024, "Ko")
