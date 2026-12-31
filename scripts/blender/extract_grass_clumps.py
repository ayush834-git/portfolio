"""
Extract 3 distinct meadow grass clumps (2 from grass_medium_01 + 1 from grass_medium_02),
decimate EACH to <= 150 triangles, pack clean 512px RGBA diffuse + normal + rough maps,
re-center at [0, 0, 0] with base at Z=0 (Three.js Y=0), and export GLB for meshopt compression.
"""
import json
import os
import bpy
import numpy as np
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BLEND_01 = os.path.join(ROOT, "blender", "raw", "polyhaven", "grass_medium_01", "grass_medium_01_1k.blend")
TEX_01 = os.path.join(ROOT, "blender", "raw", "polyhaven", "grass_medium_01", "textures")
BLEND_02 = os.path.join(ROOT, "blender", "raw", "polyhaven", "grass_medium_02", "grass_medium_02_1k.blend")
TEX_02 = os.path.join(ROOT, "blender", "raw", "polyhaven", "grass_medium_02", "textures")
WORK_DIR = os.path.join(ROOT, "blender", "grass_tex_512")
OUT_GLB = os.path.join(ROOT, "blender", "grass_clump_raw.glb")
REPORT_JSON = os.path.join(ROOT, "blender", "grass_extract_report.json")

TEX_SIZE = 512
MAX_TRIS = 148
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
    return out_path


def pack_tex_set(prefix, tex_dir, diff_name, alpha_name, nor_name, rough_name):
    diff_px = load_resized_rgba(os.path.join(tex_dir, diff_name), "sRGB")
    alpha_px = load_resized_rgba(os.path.join(tex_dir, alpha_name), "Non-Color")
    diff_rgba = diff_px.copy()
    diff_rgba[:, :, 3] = alpha_px[:, :, 0]
    diff_out = save_rgba_png(diff_rgba, os.path.join(WORK_DIR, f"{prefix}_diff_512.png"), "sRGB")

    nor_px = load_resized_rgba(os.path.join(tex_dir, nor_name), "Non-Color")
    nor_px[:, :, 3] = 1.0
    nor_out = save_rgba_png(nor_px, os.path.join(WORK_DIR, f"{prefix}_nor_512.png"), "Non-Color")

    rough_px = load_resized_rgba(os.path.join(tex_dir, rough_name), "Non-Color")
    orm = np.zeros((TEX_SIZE, TEX_SIZE, 4), dtype=np.float32)
    orm[:, :, 0] = 1.0
    orm[:, :, 1] = np.clip(rough_px[:, :, 0], 0.45, 1.0)
    orm[:, :, 2] = 0.0
    orm[:, :, 3] = 1.0
    orm_out = save_rgba_png(orm, os.path.join(WORK_DIR, f"{prefix}_rough_512.png"), "Non-Color")
    return diff_out, nor_out, orm_out


def make_gltf_material(mat_name, diff_out, nor_out, orm_out):
    img_diff = bpy.data.images.load(diff_out, check_existing=False)
    img_diff.colorspace_settings.name = "sRGB"
    img_nor = bpy.data.images.load(nor_out, check_existing=False)
    img_nor.colorspace_settings.name = "Non-Color"
    img_orm = bpy.data.images.load(orm_out, check_existing=False)
    img_orm.colorspace_settings.name = "Non-Color"

    mat = bpy.data.materials.new(mat_name)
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
    return mat


def process_clump(obj, scale_xyz, new_name, mat, target_max_tris=MAX_TRIS):
    obj.parent = None
    obj.matrix_world.identity()
    obj.scale = scale_xyz
    bpy.context.view_layer.update()

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Triangulate first so Decimate ratio hits exact triangle budget
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.object.mode_set(mode="OBJECT")

    cur_tris = len(obj.data.polygons)
    if cur_tris > target_max_tris:
        ratio = max(0.05, min(0.95, (target_max_tris - 6) / cur_tris))
        mod = obj.modifiers.new("Decimate", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.quads_convert_to_tris()
        bpy.ops.object.mode_set(mode="OBJECT")

    # Re-center XY to 0, base min Z strictly to 0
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

    obj.name = new_name
    obj.data.name = f"{new_name}_mesh"
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    return {
        "name": obj.name,
        "tris": len(obj.data.polygons),
        "verts": len(obj.data.vertices),
        "dims": [round(d, 3) for d in obj.dimensions],
        "min_z": round(min(v.co.z for v in obj.data.vertices), 4),
    }


# Pack both 512px texture sets first
t01 = pack_tex_set(
    "gm01", TEX_01,
    "grass_medium_01_diff_1k.jpg",
    "grass_medium_01_alpha_1k.png",
    "grass_medium_01_nor_gl_1k.exr",
    "grass_medium_01_rough_1k.exr",
)
t02 = pack_tex_set(
    "gm02", TEX_02,
    "grass_medium_02_diff_1k.jpg",
    "grass_medium_02_alpha_1k.png",
    "grass_medium_02_nor_gl_1k.exr",
    "grass_medium_02_rough_1k.exr",
)

# Open grass_medium_01_1k.blend and grab mid_b_LOD2 + mid_c_LOD2
bpy.ops.wm.open_mainfile(filepath=BLEND_01)
mat01 = make_gltf_material("grass_medium_01_clean", *t01)
mat02 = make_gltf_material("grass_medium_02_clean", *t02)

# Append grass_medium_02_c from grass_medium_02_1k.blend
with bpy.data.libraries.load(BLEND_02, link=False) as (data_from, data_to):
    if "grass_medium_02_c" in data_from.objects:
        data_to.objects = ["grass_medium_02_c"]
    else:
        raise RuntimeError(f"grass_medium_02_c not found in {data_from.objects}")

gm02_obj = data_to.objects[0]
bpy.context.scene.collection.objects.link(gm02_obj)

specs = [
    (bpy.data.objects["grass_medium_01_mid_b_LOD2"], (2.25, 2.25, 1.75), "grass_clump_0", mat01),
    (bpy.data.objects["grass_medium_01_mid_c_LOD2"], (2.35, 2.35, 1.90), "grass_clump_1", mat01),
    (gm02_obj, (1.95, 1.95, 1.40), "grass_clump_2", mat02),
]

kept = []
report = []
for obj, sxyz, nm, mt in specs:
    info = process_clump(obj, sxyz, nm, mt, MAX_TRIS)
    kept.append(obj)
    report.append(info)

bpy.ops.object.select_all(action="DESELECT")
for obj in kept:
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
