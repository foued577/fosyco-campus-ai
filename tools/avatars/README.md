# Conversion des avatars (Microsoft Rocketbox → GLB web)

1. Récupérer les personnages (dépôt https://github.com/microsoft/Microsoft-Rocketbox, licence MIT), par exemple :
   `git clone --depth 1 --filter=blob:none --sparse https://github.com/microsoft/Microsoft-Rocketbox` puis
   `git sparse-checkout set --no-cone Assets/Avatars/Professions/Business_Male_05/`.
2. `pip install bpy` (Blender en module Python), puis :
   `SRC=…/Business_Male_05 NAME=samuel OUT=out/samuel.glb python3 rb_build.py`
   (ne pas nommer un script `inspect.py` : il masquerait le module standard et ferait planter bpy).
3. Compression : `npx @gltf-transform/cli optimize out/samuel.glb samuel.glb --compress meshopt --texture-compress webp --texture-size 1024 --simplify false --join false`.
4. Contrôle visuel : `GLB=… PNG=… python3 rb_preview.py` (rendu Cycles), puis la page `/qa/avatars` d'une prévisualisation Cloudflare.
