"""
Extract 2 distinct medium grass clumps (LOD2, <= 400 tris each, <= 800 combined)
from Poly Haven grass_medium_01_1k.blend, pack clean 512px RGBA diffuse + normal + rough maps,
re-center at [0, 0, 0] with base at Z=0 (Three.js Y=0), and export GLB for meshopt compression.
"""
import json
import os
import bpy
import numpy as np
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BLEND_PATH = os.path.join(ROOT, "blender", "raw", "polyhaven", "grass_medium_01", "grass_medium_01_1k.blend")
TEX_DIR = os.path.join(ROOT, "blender", "raw", "polyhaven", "grass_medium_01", "textures")
WORK_DIR = os.path.join(ROOT, "blender", "grass_tex_512")
OUT_GLB = os.path.join(ROOT, "blender", "grass_clump_raw.glb")
REPORT_JSON = os.path.join(ROOT, "blender", "grass_extract_report.json")

TARGETS = ["grass_medium_01_mid_b_LOD2", "grass_medium_01_mid_c_LOD2"]
TEX_SIZE = 512
SCALE_FACTOR = 1.9  # ~0.34m / 0.25m natural forest-edge tuft height (matches 0.75..1.35 runtime scale)

os.makedirs(WORK_DIR, exist_ok=True)

def load_resized_rgba(path, colorspace="sRGB", size=TEX_SIZE):
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = colorspace
    img.scale(size, size)
    px = np.array(img.pixels[:], dtype=np.float32).reshape((size, size, 4))
    bpy.data.images.remove(img)
    return px

def save_rgba_png(arr, out_path, colorspace="sRGB"):
    h, w, _ = arr.shape
    img = bpy.data.images.new(os.path.basename(out_path), width=w, height=h, alpha=True)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(np.clip(arr, 0.0, 1.0).ravel())
    img.filepath_raw = out_path
    img.file_format = "PNG"
    img.save()
    return img

# Build clean 512px RGBA base color (diff RGB + alpha mask A)
diff_px = load_resized_rgba(os.path.join(TEX_DIR, "grass_medium_01_diff_1k.jpg"), "sRGB")
alpha_px = load_resized_rgba(os.path.join(TEX_DIR, "grass_medium_01_alpha_1k.png"), "Non-Color")
# Alpha-mask diffuse: keep RGB, set A from alpha map
diff_rgba = diff_px.copy()
diff_rgba[:, :, 3] = alpha_px[:, :, 0]
diff_out = os.path.join(WORK_DIR, "grass_basecolor_512.png")
img_diff = save_rgba_png(diff_rgba, diff_out, "sRGB")

# Normal map (EXR -> 512px Non-Color PNG)
nor_px = load_resized_rgba(os.path.join(TEX_DIR, "grass_medium_01_nor_gl_1k.exr"), "Non-Color")
nor_px[:, :, 3] = 1.0
nor_out = os.path.join(WORK_DIR, "grass_normal_512.png")
img_nor = save_rgba_png(nor_px, nor_out, "Non-Color")

# glTF metallicRoughness (R=1.0, G=roughness, B=0.0 metalness, A=1.0)
rough_px = load_resized_rgba(os.path.join(TEX_DIR, "grass_medium_01_rough_1k.exr"), "Non-Color")
orm = np.zeros((TEX_SIZE, TEX_SIZE, 4), dtype=np.float32)
orm[:, :, 0] = 1.0
orm[:, :, 1] = np.clip(rough_px[:, :, 0], 0.45, 1.0)
orm[:, :, 2] = 0.0
orm[:, :, 3] = 1.0
orm_out = os.path.join(WORK_DIR, "grass_rough_512.png")
img_orm = save_rgba_png(orm, orm_out, "Non-Color")

# Reset and open source blend
bpy.ops.wm.open_mainfile(filepath=BLEND_PATH)

# Re-load our 512px packed images into the fresh blend scene
img_diff = bpy.data.images.load(diff_out, check_existing=False)
img_diff.colorspace_settings.name = "sRGB"
img_nor = bpy.data.images.load(nor_out, check_existing=False)
img_nor.colorspace_settings.name = "Non-Color"
img_orm = bpy.data.images.load(orm_out, check_existing=False)
img_orm.colorspace_settings.name = "Non-Color"

# Build clean glTF-compatible Principled BSDF material
mat = bpy.data.materials.new("grass_medium_01_clean")
mat.use_nodes = True
mat.use_backface_culling = False
nt = mat.node_tree
nt.nodes.clear()
out_n = nt.nodes.new("ShaderNodeOutputMaterial")
bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
bsdf.inputs["Roughness"].default_value = 1.0
bsdf.inputs["Metallic"].default_value = 0.0

tex_diff = nt.nodes.new("ShaderNodeTexImage")
tex_diff.image = img_diff
nt.links.new(tex_diff.outputs["Color"], bsdf.inputs["Base Color"])
nt.links.new(tex_diff.outputs["Alpha"], bsdf.inputs["Alpha"])

tex_orm = nt.nodes.new("ShaderNodeTexImage")
tex_orm.image = img_orm
sep = nt.nodes.new("ShaderNodeSeparateColor")
nt.links.new(tex_orm.outputs["Color"], sep.inputs["Color"])
nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

tex_nor = nt.nodes.new("ShaderNodeTexImage")
tex_nor.image = img_nor
nor_node = nt.nodes.new("ShaderNodeNormalMap")
nor_node.inputs["Strength"].default_value = 0.85
nt.links.new(tex_nor.outputs["Color"], nor_node.inputs["Color"])
nt.links.new(nor_node.outputs["Normal"], bsdf.inputs["Normal"])

nt.links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])

# Configure Blender 4+/5+ glTF alpha mask cleanly (blend_method deprecated in 4.2+, use alpha via node + glTF mask)
if hasattr(mat, "blend_method"):
    mat.blend_method = "CLIP"
    mat.alpha_threshold = 0.42

# Collect & center ONLY the 2 target clumps
kept = []
report = []
for idx, name in enumerate(TARGETS):
    obj = bpy.data.objects.get(name)
    if obj is None:
        raise RuntimeError(f"Missing target object: {name}")
    obj.parent = None
    obj.matrix_world.identity()
    obj.scale = (SCALE_FACTOR, SCALE_FACTOR, SCALE_FACTOR)
    bpy.context.view_layer.update()

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Center XY at 0 and place lowest vertex exactly at Z=0
    verts = obj.data.vertices
    xs = [v.co.x for v in verts]
    ys = [v.co.y for v in verts]
    zs = [v.co.z for v in verts]
    cx = (min(xs) + max(xs)) * 0.5
    cy = (min(ys) + max(ys)) * 0.5
    min_z = min(zs)
    for v in verts:
        v.co = Vector((v.co.x - cx, v.co.y - cy, v.co.z - min_z))
    obj.data.update()

    # Triangulate check + assign clean material
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.object.mode_set(mode="OBJECT")

    tris = len(obj.data.polygons)
    obj.name = f"grass_clump_{idx}"
    obj.data.name = f"grass_clump_{idx}_mesh"
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    kept.append(obj)
    report.append({
        "name": obj.name,
        "source": name,
        "tris": tris,
        "verts": len(obj.data.vertices),
        "dims": [round(d, 3) for d in obj.dimensions],
        "min_z": round(min(v.co.z for v in obj.data.vertices), 4),
    })

# Delete everything else so export contains strictly the 2 clumps
bpy.ops.object.select_all(action="DESELECT")
for obj in list(kept):
    obj.select_set(True)
bpy.context.view_layer.objects.active = kept[0]

bpy.ops.export_scene.gltf(
    filepath=OUT_GLB,
    export_format="GLB",
    use_selection=True,
    export_apply=True,
    export_texcoords=True,
    export_normals=True,
    export_materials="EXPORT",
    export_yup=True,
    export_image_format="AUTO",
)

with open(REPORT_JSON, "w", encoding="utf-8") as f:
    json.dump({"clumps": report, "total_tris": sum(r["tris"] for r in report)}, f, indent=2)
print("EXPORT_OK", json.dumps(report))
