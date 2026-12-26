"""
Blender 4.x / 5.x Cycles GPU Dual-Atlas Baking Pipeline for `05 Hearth` (branch: v2-blender-baked).

Matches exact transforms, asset scales, stone hearth arch, woven rug PBR, furniture layout,
excluded dynamic/interactive proxies (fire/sparks, brass phonograph, Craft/Gallery frames, corkboard),
and camera framing from:
  - src/scene/world/interior.ts
  - src/scene/cameraMath.ts (Stop 05 Hearth dwell pose: t=0.68, fov=52.5 deg vertical)

Outputs:
  - blender/baked_hearth_furniture_2k.png / .webp (quality 88) — sofa, armchair, coffee table (+book/candle), rug, cabinet
  - blender/baked_hearth_room_2k.png / .webp (quality 88)      — stone fireplace, hearth base, mantel, firewood, floor & walls
  - blender/hearth_v2.blend                                    — packed editable Blender scene
  - blender/hearth_cycles_preview.png                          — 1440x900 Cycles camera preview
  - blender/hearth_bake_report.json                            — timings, device & file sizes
"""

from __future__ import annotations

import json
import math
import shutil
import subprocess
import time
import traceback
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Vector

REPO_ROOT = Path(__file__).resolve().parents[2]
PUBLIC_DIR = REPO_ROOT / "public"
MODELS_DIR = PUBLIC_DIR / "models"
TEXTURES_DIR = PUBLIC_DIR / "textures"
OUT_DIR = REPO_ROOT / "blender"
OUT_DIR.mkdir(parents=True, exist_ok=True)

OUT_FURN_PNG = OUT_DIR / "baked_hearth_furniture_2k.png"
OUT_FURN_WEBP = OUT_DIR / "baked_hearth_furniture_2k.webp"
OUT_ROOM_PNG = OUT_DIR / "baked_hearth_room_2k.png"
OUT_ROOM_WEBP = OUT_DIR / "baked_hearth_room_2k.webp"
OUT_PREVIEW = OUT_DIR / "hearth_cycles_preview.png"
OUT_BLEND = OUT_DIR / "hearth_v2.blend"
OUT_REPORT = OUT_DIR / "hearth_bake_report.json"
OUT_LOG = OUT_DIR / "hearth_bake_progress.log"


def log_step(msg: str) -> None:
    line = f"[{time.strftime('%H:%M:%S')}] {msg}\n"
    try:
        with OUT_LOG.open("a", encoding="utf-8") as fh:
            fh.write(line)
            fh.flush()
    except Exception:
        pass
    print(line.rstrip(), flush=True)


def t2b(x: float, y: float, z: float) -> Vector:
    """Proper rigid rotation from Three.js Y-up (x, y, z) to Blender Z-up (x, -z, y)."""
    return Vector((x, -z, y))


def hex_to_linear_rgb(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip("#")
    srgb = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (lin[0], lin[1], lin[2])


def kelvin_to_linear_rgb(kelvin: float) -> tuple[float, float, float]:
    temp = kelvin / 100.0
    if temp <= 66:
        r = 255.0
        g = 99.4708025861 * math.log(temp) - 161.1195681661
        b = 0.0 if temp <= 19 else 138.5177312231 * math.log(temp - 10.0) - 305.0447927307
    else:
        r = 329.698727446 * ((temp - 60.0) ** -0.1332047592)
        g = 288.1221695283 * ((temp - 60.0) ** -0.0755148492)
        b = 255.0
    srgb = [max(0.0, min(1.0, c / 255.0)) for c in (r, g, b)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (lin[0], lin[1], lin[2])


def set_bsdf_input(bsdf: bpy.types.Node, names: list[str], value) -> None:
    for n in names:
        sock = bsdf.inputs.get(n)
        if sock is not None:
            sock.default_value = value
            return


def clear_selection() -> None:
    for obj in bpy.context.view_layer.objects:
        obj.select_set(False)


def world_bbox(objs: list[bpy.types.Object]) -> tuple[Vector, Vector]:
    bpy.context.view_layer.update()
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    found = False
    for obj in objs:
        if obj.type != "MESH":
            continue
        found = True
        for corner in obj.bound_box:
            wc = obj.matrix_world @ Vector(corner)
            mins.x = min(mins.x, wc.x)
            mins.y = min(mins.y, wc.y)
            mins.z = min(mins.z, wc.z)
            maxs.x = max(maxs.x, wc.x)
            maxs.y = max(maxs.y, wc.y)
            maxs.z = max(maxs.z, wc.z)
    if not found:
        return Vector((0, 0, 0)), Vector((0, 0, 0))
    return mins, maxs


def mesh_children(root: bpy.types.Object) -> list[bpy.types.Object]:
    out: list[bpy.types.Object] = []
    stack = [root]
    while stack:
        cur = stack.pop()
        if cur.type == "MESH":
            out.append(cur)
        stack.extend(list(cur.children))
    return out


def load_image_cached(path: Path | None, colorspace: str = "sRGB") -> bpy.types.Image | None:
    if not path or not path.exists():
        return None
    img = bpy.data.images.load(str(path), check_existing=True)
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    return img


def make_simple_mat(
    name: str,
    hex_color: str,
    roughness: float = 0.78,
    metallic: float = 0.0,
    emission_rgb: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF") or mat.node_tree.nodes.new("ShaderNodeBsdfPrincipled")
    r, g, b = hex_to_linear_rgb(hex_color)
    set_bsdf_input(bsdf, ["Base Color"], (r, g, b, 1.0))
    set_bsdf_input(bsdf, ["Roughness"], roughness)
    set_bsdf_input(bsdf, ["Metallic"], metallic)
    if emission_rgb and emission_strength > 0:
        set_bsdf_input(bsdf, ["Emission Color", "Emission"], (emission_rgb[0], emission_rgb[1], emission_rgb[2], 1.0))
        set_bsdf_input(bsdf, ["Emission Strength"], emission_strength)
    return mat


def make_textured_pbr_mat(
    name: str,
    tint_hex: str,
    folder: Path,
    roughness_fallback: float = 0.85,
    metallic: float = 0.0,
    normal_strength: float = 1.0,
    uv_scale: tuple[float, float] = (1.0, 1.0),
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out_node = nt.nodes.new("ShaderNodeOutputMaterial")
    out_node.location = (650, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (320, 0)
    nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])

    uv_node = nt.nodes.new("ShaderNodeUVMap")
    uv_node.location = (-780, 0)
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.location = (-580, 0)
    mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    nt.links.new(uv_node.outputs["UV"], mapping.inputs["Vector"])

    tr, tg, tb = hex_to_linear_rgb(tint_hex)
    set_bsdf_input(bsdf, ["Metallic"], metallic)

    diff_img = load_image_cached(folder / "diffuse.webp", "sRGB")
    if diff_img:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.location = (-280, 260)
        tex.image = diff_img
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs[7].default_value = (tr, tg, tb, 1.0)
        mix.location = (40, 260)
        nt.links.new(tex.outputs["Color"], mix.inputs[6])
        nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    else:
        set_bsdf_input(bsdf, ["Base Color"], (tr, tg, tb, 1.0))

    arm_img = load_image_cached(folder / "arm.webp", "Non-Color")
    if arm_img:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.location = (-280, -20)
        tex.image = arm_img
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        sep.location = (20, -20)
        nt.links.new(tex.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    else:
        set_bsdf_input(bsdf, ["Roughness"], roughness_fallback)

    nor_img = load_image_cached(folder / "nor_gl.webp", "Non-Color")
    if nor_img:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.location = (-280, -320)
        tex.image = nor_img
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.location = (40, -320)
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def make_box(
    name: str,
    size_xyz_three: tuple[float, float, float],
    pos_xyz_three: tuple[float, float, float],
    mat: bpy.types.Material,
    parent: bpy.types.Object | None = None,
    rot_y_three: float = 0.0,
    uv_scale: tuple[float, float] = (1.0, 1.0),
    exclude_export: bool = False,
) -> bpy.types.Object:
    sx, sy, sz = size_xyz_three
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sz, sy), verts=bm.verts)
    uv_layer = bm.loops.layers.uv.new("UVMap")
    us, vs = uv_scale
    for face in bm.faces:
        n = face.normal
        for loop in face.loops:
            co = loop.vert.co
            if abs(n.x) >= abs(n.y) and abs(n.x) >= abs(n.z):
                loop[uv_layer].uv = (co.y * 0.4 * us + 0.5, co.z * 0.4 * vs + 0.5)
            elif abs(n.y) >= abs(n.x) and abs(n.y) >= abs(n.z):
                loop[uv_layer].uv = (co.x * 0.4 * us + 0.5, co.z * 0.4 * vs + 0.5)
            else:
                loop[uv_layer].uv = (co.x * 0.4 * us + 0.5, co.y * 0.4 * vs + 0.5)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
    obj.location = t2b(*pos_xyz_three)
    obj.rotation_euler = Euler((0.0, 0.0, rot_y_three), "XYZ")
    if exclude_export:
        obj["exclude_export"] = True
    return obj


def make_plane_xz(
    name: str,
    width_x: float,
    depth_z: float,
    pos_xyz_three: tuple[float, float, float],
    mat: bpy.types.Material,
    uv_repeat: tuple[float, float] = (1.0, 1.0),
    exclude_export: bool = False,
) -> bpy.types.Object:
    hw, hd = width_x * 0.5, depth_z * 0.5
    bm = bmesh.new()
    v0 = bm.verts.new((-hw, -hd, 0.0))
    v1 = bm.verts.new((hw, -hd, 0.0))
    v2 = bm.verts.new((hw, hd, 0.0))
    v3 = bm.verts.new((-hw, hd, 0.0))
    f = bm.faces.new((v0, v1, v2, v3))
    uv_layer = bm.loops.layers.uv.new("UVMap")
    uvs = [(0.0, 0.0), (uv_repeat[0], 0.0), (uv_repeat[0], uv_repeat[1]), (0.0, uv_repeat[1])]
    for loop, uv in zip(f.loops, uvs):
        loop[uv_layer].uv = uv
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    obj.location = t2b(*pos_xyz_three)
    if exclude_export:
        obj["exclude_export"] = True
    return obj


def make_cylinder(
    name: str,
    r_top: float,
    r_bot: float,
    height: float,
    segments: int,
    pos_xyz_three: tuple[float, float, float],
    mat: bpy.types.Material,
    parent: bpy.types.Object | None = None,
    rot_euler_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0),
    exclude_export: bool = False,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, radius1=r_bot, radius2=r_top, depth=height)
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for l in f.loops:
            co = l.vert.co
            l[uv_layer].uv = ((math.atan2(co.y, co.x) / math.tau) + 0.5, (co.z / max(height, 1e-4)) + 0.5)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
    obj.location = t2b(*pos_xyz_three)
    obj.rotation_euler = Euler(rot_euler_xyz, "XYZ")
    if exclude_export:
        obj["exclude_export"] = True
    return obj


def make_stone_arch_extruded(mat: bpy.types.Material) -> bpy.types.Object:
    """Exact replica of the segmental carved stone fireplace arch in interior.ts (x=-3.95, z=-0.55)."""
    curve = bpy.data.curves.new("hearth_arch_curve", type="CURVE")
    curve.dimensions = "2D"
    curve.fill_mode = "BOTH"
    curve.extrude = 0.12  # total depth 0.24
    curve.bevel_depth = 0.02
    curve.bevel_resolution = 3
    curve.resolution_u = 16
    sp = curve.splines.new("BEZIER")
    # Build smooth arch using high-density polyline matching interior.ts archShape quadratic curves
    pts_2d: list[tuple[float, float]] = [
        (-0.74, 0.16),
        (-0.50, 0.16),
        (-0.50, 0.72),
    ]
    # Left quadratic curve (-0.5,0.72) -> (-0.48,0.92) -> (0,0.96)
    for i in range(1, 13):
        t = i / 12.0
        omt = 1.0 - t
        px = omt * omt * (-0.50) + 2 * omt * t * (-0.48) + t * t * 0.0
        py = omt * omt * 0.72 + 2 * omt * t * 0.92 + t * t * 0.96
        pts_2d.append((px, py))
    # Right quadratic curve (0,0.96) -> (0.48,0.92) -> (0.5,0.72)
    for i in range(1, 13):
        t = i / 12.0
        omt = 1.0 - t
        px = omt * omt * 0.0 + 2 * omt * t * 0.48 + t * t * 0.50
        py = omt * omt * 0.96 + 2 * omt * t * 0.92 + t * t * 0.72
        pts_2d.append((px, py))
    pts_2d.extend([(0.50, 0.16), (0.74, 0.16), (0.74, 1.12), (-0.74, 1.12)])

    curve.splines.remove(sp)
    poly = curve.splines.new("POLY")
    poly.points.add(len(pts_2d) - 1)
    for i, (px, py) in enumerate(pts_2d):
        poly.points[i].co = (px, py, 0.0, 1.0)
    poly.use_cyclic_u = True

    c_obj = bpy.data.objects.new("hearth_stone_arch_curve", curve)
    bpy.context.scene.collection.objects.link(c_obj)
    clear_selection()
    c_obj.select_set(True)
    bpy.context.view_layer.objects.active = c_obj
    bpy.ops.object.convert(target="MESH")
    arch_obj = bpy.context.view_layer.objects.active
    arch_obj.name = "hearth_stone_arch"
    # Match Three.js archGeo.rotateY(PI/2) + position(-3.95, 0, -0.55)
    # Curve local X->Blender X (width along fireplace Z after rotZ=PI/2), Curve Y->Blender Z (height)
    arch_obj.rotation_euler = Euler((math.pi / 2, 0.0, math.pi / 2), "XYZ")
    arch_obj.location = t2b(-3.83, 0.0, -0.55)
    arch_obj.data.materials.append(mat)
    # Generate clean box UVMap matching rock_wall_02 scale
    me = arch_obj.data
    uv_l = me.uv_layers.new(name="UVMap") if not me.uv_layers else me.uv_layers[0]
    uv_l.name = "UVMap"
    for poly_f in me.polygons:
        for li in poly_f.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv_l.data[li].uv = (co.x * 0.65 + 0.5, co.y * 0.65)
    return arch_obj


def import_glb_fit_height(
    glb_path: Path,
    name: str,
    target_height: float,
) -> tuple[bpy.types.Object, list[bpy.types.Object], tuple[Vector, Vector]]:
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(
        filepath=str(glb_path),
        import_pack_images=True,
        import_webp_texture=True,
        import_select_created_objects=False,
    )
    created = [o for o in bpy.context.scene.objects if o not in before]
    roots = [o for o in created if o.parent not in created]
    holder = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(holder)
    for r in roots:
        r.parent = holder
    meshes = mesh_children(holder)
    bpy.context.view_layer.update()
    mn, mx = world_bbox(meshes)
    raw_h = mx.z - mn.z
    s = target_height / raw_h if raw_h > 1e-4 else 1.0
    holder.scale = (s, s, s)
    bpy.context.view_layer.update()
    mn, mx = world_bbox(meshes)
    cx = 0.5 * (mn.x + mx.x)
    cy = 0.5 * (mn.y + mx.y)
    for r in roots:
        r.location.x -= cx / s
        r.location.y -= cy / s
        r.location.z -= mn.z / s
    bpy.context.view_layer.update()
    return holder, meshes, world_bbox(meshes)


def ensure_uvmap_and_clone_materials_for_atlas(meshes: list[bpy.types.Object], atlas_prefix: str) -> list[bpy.types.Material]:
    """
    Ensures every mesh has unique datablock, primary UVMap, cloned per-atlas materials (so Atlas 1 & Atlas 2
    never collide on shared material names/BakeTarget nodes), and explicit UVMap + NormalMap pins.
    """
    mat_map: dict[bpy.types.Material, bpy.types.Material] = {}
    mat_uv_name: dict[bpy.types.Material, str] = {}
    atlas_mats: list[bpy.types.Material] = []

    for obj in meshes:
        if obj.data.users > 1:
            obj.data = obj.data.copy()
        uvs = obj.data.uv_layers
        if not uvs:
            uvs.new(name="UVMap")
        orig_uv = uvs[0].name
        for slot in obj.material_slots:
            src_mat = slot.material
            if not src_mat:
                continue
            if src_mat not in mat_map:
                cloned = src_mat.copy()
                cloned.name = f"{atlas_prefix}_{src_mat.name}"
                if not cloned.use_nodes:
                    cloned.use_nodes = True
                mat_map[src_mat] = cloned
                mat_uv_name[cloned] = orig_uv
                atlas_mats.append(cloned)
            slot.material = mat_map[src_mat]

    for mat in atlas_mats:
        nt = mat.node_tree
        orig_uv = mat_uv_name[mat]
        for node in list(nt.nodes):
            if node.type == "UVMAP":
                if not node.uv_map:
                    node.uv_map = orig_uv
            elif node.type == "NORMAL_MAP":
                node.uv_map = orig_uv
            elif node.type == "TEX_IMAGE" and node.name != "BakeTarget":
                vec_in = node.inputs.get("Vector")
                if vec_in and not vec_in.is_linked:
                    uv_n = nt.nodes.new("ShaderNodeUVMap")
                    uv_n.uv_map = orig_uv
                    uv_n.location = (node.location.x - 240, node.location.y)
                    nt.links.new(uv_n.outputs["UV"], vec_in)
    return atlas_mats


def prepare_atlas_and_bake(
    label: str,
    meshes: list[bpy.types.Object],
    img_name: str,
    out_png: Path,
    out_webp: Path,
    scene: bpy.types.Scene,
    margin_uv: float = 0.0025,
) -> float:
    t0 = time.perf_counter()
    # Deduplicate object list
    dedup = []
    seen = set()
    for o in meshes:
        if o.name in seen:
            continue
        seen.add(o.name)
        dedup.append(o)
    meshes = dedup

    clear_selection()
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    atlas_mats = ensure_uvmap_and_clone_materials_for_atlas(meshes, label)

    for obj in meshes:
        uvs = obj.data.uv_layers
        bake_uv = uvs.get("BakeUV") or uvs.new(name="BakeUV")
        bake_uv.active = True
        bake_uv.active_render = True

    clear_selection()
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(
        angle_limit=1.15,
        island_margin=margin_uv,
        area_weight=0.0,
        correct_aspect=True,
        scale_to_bounds=False,
    )
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="SCALED", margin=margin_uv)
    bpy.ops.object.mode_set(mode="OBJECT")

    bake_img = bpy.data.images.new(img_name, width=2048, height=2048, alpha=False, float_buffer=True)
    for mat in atlas_mats:
        nt = mat.node_tree
        for n in nt.nodes:
            n.select = False
        tgt = nt.nodes.get("BakeTarget") or nt.nodes.new("ShaderNodeTexImage")
        tgt.name = "BakeTarget"
        tgt.label = "BakeTarget"
        tgt.image = bake_img
        tgt.location = (380, -360)
        tgt.select = True
        nt.nodes.active = tgt

    # Single-pass joined BakeAtlasProxy (keeps all original named objects + BakeUV intact in hearth_v2.blend!)
    proxy_copies: list[bpy.types.Object] = []
    for obj in meshes:
        dup = obj.copy()
        dup.data = obj.data.copy()
        dup.data.uv_layers["BakeUV"].active = True
        dup.data.uv_layers["BakeUV"].active_render = True
        bpy.context.scene.collection.objects.link(dup)
        proxy_copies.append(dup)
        obj.hide_render = True

    clear_selection()
    for dup in proxy_copies:
        dup.select_set(True)
    bpy.context.view_layer.objects.active = proxy_copies[0]
    bpy.ops.object.join()
    proxy = bpy.context.view_layer.objects.active
    proxy.name = f"BakeProxy_{label}"
    proxy.data.uv_layers["BakeUV"].active = True
    proxy.data.uv_layers["BakeUV"].active_render = True

    for slot in proxy.material_slots:
        m = slot.material
        if m and m.use_nodes:
            for n in m.node_tree.nodes:
                n.select = False
            tgt = m.node_tree.nodes.get("BakeTarget")
            if tgt:
                tgt.select = True
                m.node_tree.nodes.active = tgt

    log_step(f"[{label}] Baking 2048x2048 COMBINED across {len(meshes)} meshes / {len(atlas_mats)} mats (samples={scene.cycles.samples})")
    bpy.ops.object.bake(
        type="COMBINED",
        margin=12,
        margin_type="EXTEND",
        use_clear=True,
        uv_layer="BakeUV",
    )

    p_mesh = proxy.data
    bpy.data.objects.remove(proxy, do_unlink=True)
    bpy.data.meshes.remove(p_mesh, do_unlink=True)
    for obj in meshes:
        obj.hide_render = False

    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    bake_img.save_render(str(out_png), scene=scene)
    convert_png_to_webp(out_png, out_webp, quality=88)

    dt = time.perf_counter() - t0
    log_step(f"[{label}] Done in {dt:.2f}s -> {out_webp.name} ({out_webp.stat().st_size / 1024:.1f} KB)")
    return dt


def convert_png_to_webp(png_path: Path, webp_path: Path, quality: int = 88) -> str:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        winget_ff = Path.home() / "AppData/Local/Microsoft/WinGet/Packages"
        matches = list(winget_ff.glob("**/ffmpeg.exe"))
        if matches:
            ffmpeg = str(matches[0])
    if ffmpeg:
        subprocess.run(
            [ffmpeg, "-y", "-i", str(png_path), "-c:v", "libwebp", "-quality", str(quality), "-compression_level", "6", str(webp_path)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return "ffmpeg"
    return "missing-ffmpeg"


def configure_cycles_gpu(scene: bpy.types.Scene) -> dict:
    scene.render.engine = "CYCLES"
    device_info = {"mode": "CPU", "selected": [], "all_devices": []}
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.get_devices()
        has_oneapi = any(d.type == "ONEAPI" for d in prefs.devices)
        if has_oneapi:
            prefs.compute_device_type = "ONEAPI"
            prefs.get_devices()
            selected = []
            for d in prefs.devices:
                use_it = d.type == "ONEAPI"
                d.use = use_it
                if use_it:
                    selected.append(d.name)
            scene.cycles.device = "GPU"
            device_info["mode"] = "GPU (ONEAPI)"
            device_info["selected"] = selected
        else:
            prefs.compute_device_type = "NONE"
            scene.cycles.device = "CPU"
        device_info["all_devices"] = [{"name": d.name, "type": d.type, "use": d.use} for d in prefs.devices]
    except Exception as exc:
        scene.cycles.device = "CPU"
        device_info["error"] = str(exc)

    scene.cycles.samples = 96
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.025
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 2
    scene.cycles.transmission_bounces = 2
    scene.cycles.transparent_max_bounces = 4
    scene.cycles.sample_clamp_indirect = 8.0

    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    return device_info


def make_area_light(
    name: str,
    pos_three: tuple[float, float, float],
    target_three: tuple[float, float, float],
    energy: float,
    color_rgb: tuple[float, float, float],
    size_x: float,
    size_y: float | None = None,
    spread_deg: float = 105.0,
) -> bpy.types.Object:
    ldata = bpy.data.lights.new(name=name, type="AREA")
    ldata.energy = energy
    ldata.color = color_rgb
    ldata.shape = "RECTANGLE" if size_y else "DISK"
    ldata.size = size_x
    if size_y:
        ldata.size_y = size_y
    if hasattr(ldata, "spread"):
        ldata.spread = math.radians(spread_deg)
    lobj = bpy.data.objects.new(name, ldata)
    bpy.context.scene.collection.objects.link(lobj)
    pos = t2b(*pos_three)
    tgt = t2b(*target_three)
    lobj.location = pos
    lobj.rotation_euler = (tgt - pos).normalized().to_track_quat("-Z", "Y").to_euler()
    return lobj


def make_point_light(
    name: str,
    pos_three: tuple[float, float, float],
    energy: float,
    color_rgb: tuple[float, float, float],
    radius: float = 0.22,
) -> bpy.types.Object:
    ldata = bpy.data.lights.new(name=name, type="POINT")
    ldata.energy = energy
    ldata.color = color_rgb
    ldata.shadow_soft_size = radius
    lobj = bpy.data.objects.new(name, ldata)
    bpy.context.scene.collection.objects.link(lobj)
    lobj.location = t2b(*pos_three)
    return lobj


def main() -> None:
    t_start = time.perf_counter()
    if OUT_LOG.exists():
        OUT_LOG.unlink()
    log_step("Starting Blender Cycles bake_hearth.py (dual 2K atlases)")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    device_info = configure_cycles_gpu(scene)
    log_step(f"Cycles configured: {device_info['mode']} selected={device_info.get('selected')}")

    world = bpy.data.worlds.new("NightHearthLoungeWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.08, 0.08, 0.12, 1.0)
        bg.inputs["Strength"].default_value = 0.05

    furn_meshes: list[bpy.types.Object] = []
    room_meshes: list[bpy.types.Object] = []

    # ── Shared PBR Materials ────────────────────────────────────────────────
    floor_mat = make_textured_pbr_mat(
        "floor_planks", "#967a62", TEXTURES_DIR / "weathered_brown_planks", roughness_fallback=0.68, normal_strength=1.0
    )
    wall_mat = make_textured_pbr_mat(
        "wall_planks", "#a08368", TEXTURES_DIR / "weathered_brown_planks", roughness_fallback=0.90, normal_strength=1.08
    )
    beam_mat = make_textured_pbr_mat(
        "timber_beams", "#735b49", TEXTURES_DIR / "knotted_pine_bark", roughness_fallback=0.92, normal_strength=1.15
    )
    stone_mat = make_textured_pbr_mat(
        "stone_hearth", "#ffffff", TEXTURES_DIR / "rock_wall_02", roughness_fallback=0.95, normal_strength=1.35
    )
    rug_mat = make_textured_pbr_mat(
        "hearth_rug_pbr", "#ffffff", TEXTURES_DIR / "hearth_rug", roughness_fallback=0.95, normal_strength=0.85
    )
    dark_trim_mat = make_simple_mat("dark_trim", "#1d1612", roughness=0.78, metallic=0.05)
    wainscot_mat = make_simple_mat("wainscot", "#2b2019", roughness=0.84, metallic=0.02)
    walnut_mat = make_simple_mat("walnut", "#2c1e15", roughness=0.66, metallic=0.08)
    soot_mat = make_simple_mat("soot", "#110d0a", roughness=0.98, metallic=0.0)
    iron_mat = make_simple_mat("iron", "#1b1d20", roughness=0.42, metallic=0.82)
    log_bark_mat = make_textured_pbr_mat(
        "firewood_bark", "#8f6b48", TEXTURES_DIR / "knotted_pine_bark", roughness_fallback=0.92, normal_strength=1.0
    )
    char_log_mat = make_simple_mat(
        "charred_log",
        "#1b1410",
        roughness=0.96,
        emission_rgb=hex_to_linear_rgb("#ff4a0e"),
        emission_strength=0.45,
    )
    brass_mat = make_simple_mat("brass_proxy", "#cf9b52", roughness=0.30, metallic=0.88)
    ct_book_cover_mat = make_simple_mat("ct_book_cover", "#2b3e36", roughness=0.85)
    cream_page_mat = make_simple_mat("cream_page", "#e6d8be", roughness=0.90)
    jar_mat = make_simple_mat("candle_jar", "#d8cbb8", roughness=0.42, metallic=0.05)
    flame_em_mat = make_simple_mat(
        "candle_flame_proxy",
        "#ffb454",
        roughness=0.4,
        emission_rgb=kelvin_to_linear_rgb(2200.0),
        emission_strength=10.0,
    )
    ember_em_mat = make_simple_mat(
        "ember_bed_proxy",
        "#ff4e0e",
        roughness=0.92,
        emission_rgb=hex_to_linear_rgb("#ff5210"),
        emission_strength=4.5,
    )

    # ════════════════════════════════════════════════════════════════════════
    # ATLAS 1 — HEARTH FURNITURE (sofa, armchair, coffee table, rug, cabinet)
    # ════════════════════════════════════════════════════════════════════════
    rug = make_plane_xz("hearth_rug", 3.85, 3.40, (-2.08, 0.012, -0.45), rug_mat, uv_repeat=(1.0, 1.0))
    furn_meshes.append(rug)

    sofa_h, sofa_m, _ = import_glb_fit_height(MODELS_DIR / "sofa_03.glb", "sofa_03", 0.88)
    sofa_h.location = t2b(-0.92, 0.012, -0.55)
    sofa_h.rotation_euler = Euler((0.0, 0.0, -math.pi / 2), "XYZ")
    furn_meshes.extend(sofa_m)

    chair_h, chair_m, _ = import_glb_fit_height(MODELS_DIR / "mid_century_lounge_chair.glb", "lounge_chair", 0.84)
    chair_h.location = t2b(-2.68, 0.012, 1.05)
    chair_h.rotation_euler = Euler((0.0, 0.0, 2.48), "XYZ")
    furn_meshes.extend(chair_m)

    ct_h, ct_m, (ct_mn, ct_mx) = import_glb_fit_height(MODELS_DIR / "coffee_table_round_01.glb", "coffee_table", 0.45)
    ct_h.location = t2b(-2.18, 0.012, -0.55)
    bpy.context.view_layer.update()
    ct_mn, ct_mx = world_bbox(ct_m)
    ct_top_y = ct_mx.z
    ct_cx = 0.5 * (ct_mn.x + ct_mx.x)
    ct_cz = -0.5 * (ct_mn.y + ct_mx.y)
    furn_meshes.extend(ct_m)

    # Ceramic candle jar + open book on coffee table
    jar = make_cylinder("coffee_candle_jar", 0.042, 0.046, 0.088, 16, (ct_cx - 0.14, ct_top_y + 0.044, ct_cz - 0.10), jar_mat)
    furn_meshes.append(jar)
    make_cylinder("coffee_candle_flame_proxy", 0.002, 0.009, 0.028, 8, (ct_cx - 0.14, ct_top_y + 0.104, ct_cz - 0.10), flame_em_mat, exclude_export=True)

    ct_book = make_box("coffee_book_cover", (0.32, 0.012, 0.22), (ct_cx + 0.14, ct_top_y + 0.008, ct_cz + 0.14), ct_book_cover_mat, rot_y_three=-0.82)
    ct_pages = make_box("coffee_book_pages", (0.29, 0.010, 0.20), (ct_cx + 0.14, ct_top_y + 0.016, ct_cz + 0.14), cream_page_mat, rot_y_three=-0.82)
    furn_meshes.extend([ct_book, ct_pages])

    cab_h, cab_m, _ = import_glb_fit_height(MODELS_DIR / "vintage_cabinet_01.glb", "vintage_cabinet", 0.82)
    cab_h.location = t2b(-4.10, 0.0, 1.68)
    cab_h.rotation_euler = Euler((0.0, 0.0, math.pi / 2), "XYZ")
    bpy.context.view_layer.update()
    _, cab_mx = world_bbox(cab_m)
    cab_top_y = cab_mx.z
    furn_meshes.extend(cab_m)

    # ════════════════════════════════════════════════════════════════════════
    # ATLAS 2 — HEARTH ARCHITECTURE (stone fireplace, hearth base, mantel, floor, walls)
    # ════════════════════════════════════════════════════════════════════════
    room_w, room_d, wall_h, ridge_h = 9.2, 7.8, 3.1, 4.35

    # Floor
    room_meshes.append(make_plane_xz("cabin_floor", room_w, room_d, (0.0, 0.0, 0.0), floor_mat, uv_repeat=(4.5, 3.8)))

    # West Wall (hero wall behind hearth & phonograph/corkboard) + North & South Hearth-adjacent walls
    room_meshes.append(make_box("wall_west", (0.14, wall_h, room_d), (-room_w / 2, wall_h / 2, 0.0), wall_mat, uv_scale=(3.2, 1.8)))
    room_meshes.append(make_box("wall_north_main", (7.75, wall_h, 0.14), (-0.725, wall_h / 2, -room_d / 2), wall_mat, uv_scale=(3.2, 1.8)))
    room_meshes.append(make_box("wall_south", (room_w, wall_h, 0.14), (0.0, wall_h / 2, room_d / 2), wall_mat, uv_scale=(3.2, 1.8)))

    # Remaining East wall & ceiling/gable blockers (exclude_export=True so room encloses bounce without starving Atlas 2!)
    make_box("wall_north_east_strip", (0.35, wall_h, 0.14), (4.425, wall_h / 2, -room_d / 2), wall_mat, exclude_export=True)
    make_box("wall_north_sill", (1.1, 0.9, 0.14), (3.7, 0.45, -room_d / 2), wall_mat, exclude_export=True)
    make_box("wall_north_lintel", (1.1, 0.55, 0.14), (3.7, 2.825, -room_d / 2), wall_mat, exclude_export=True)
    make_box("wall_east_n", (0.14, wall_h, 3.05), (room_w / 2, wall_h / 2, -2.375), wall_mat, exclude_export=True)
    make_box("wall_east_s", (0.14, wall_h, 2.45), (room_w / 2, wall_h / 2, 2.675), wall_mat, exclude_export=True)
    make_box("wall_east_sill", (0.14, 0.85, 2.3), (room_w / 2, 0.425, 0.3), wall_mat, exclude_export=True)
    make_box("wall_east_lintel", (0.14, 0.4, 2.3), (room_w / 2, 2.9, 0.3), wall_mat, exclude_export=True)
    make_box("ceiling_blocker", (room_w + 0.4, 0.12, room_d + 0.4), (0.0, wall_h + 0.45, 0.0), beam_mat, exclude_export=True)

    # Wainscoting & baseboards along West/North/South walls
    def add_wainscot(x: float, z: float, length: float, rot_y: float) -> None:
        grp = bpy.data.objects.new("wainscot_span", None)
        bpy.context.scene.collection.objects.link(grp)
        grp.location = t2b(x, 0.0, z)
        grp.rotation_euler = Euler((0.0, 0.0, rot_y), "XYZ")
        room_meshes.append(make_box(f"base_{x:.1f}_{z:.1f}", (length, 0.14, 0.055), (0, 0.07, 0), dark_trim_mat, grp))
        room_meshes.append(make_box(f"panel_{x:.1f}_{z:.1f}", (length, 0.72, 0.032), (0, 0.5, -0.008), wainscot_mat, grp))
        room_meshes.append(make_box(f"rail_{x:.1f}_{z:.1f}", (length, 0.055, 0.068), (0, 0.88, 0.006), walnut_mat, grp))

    add_wainscot(-0.75, -room_d / 2 + 0.065, 7.7, 0.0)
    add_wainscot(-room_w / 2 + 0.065, -2.72, 2.35, math.pi / 2)
    add_wainscot(-room_w / 2 + 0.065, 2.22, 3.35, math.pi / 2)
    add_wainscot(-1.4, room_d / 2 - 0.065, 6.4, math.pi)

    # Built-in Open Stone Hearth Fireplace (West wall z = -0.55)
    room_meshes.append(make_box("hearth_slab", (1.30, 0.16, 2.34), (-3.91, 0.08, -0.55), stone_mat, uv_scale=(1.5, 2.5)))
    room_meshes.append(make_box("hearth_lip", (1.34, 0.04, 2.38), (-3.90, 0.15, -0.55), stone_mat, uv_scale=(1.5, 2.5)))
    room_meshes.append(make_box("chimney_back", (0.16, 0.88, 1.94), (-4.52, 0.58, -0.55), stone_mat, uv_scale=(1.5, 2.5)))
    room_meshes.append(make_box("chimney_pier_n", (0.84, 0.88, 0.48), (-4.14, 0.58, -1.28), stone_mat, uv_scale=(1.5, 2.5)))
    room_meshes.append(make_box("chimney_pier_s", (0.84, 0.88, 0.48), (-4.14, 0.58, 0.18), stone_mat, uv_scale=(1.5, 2.5)))
    room_meshes.append(make_box("chimney_upper", (0.80, ridge_h - 1.0, 1.86), (-4.16, 1.0 + (ridge_h - 1.0) / 2, -0.55), stone_mat, uv_scale=(1.5, 2.5)))
    room_meshes.append(make_stone_arch_extruded(stone_mat))

    # Recessed dark soot firebox walls
    room_meshes.append(make_box("firebox_back", (0.05, 0.80, 0.98), (-4.42, 0.56, -0.55), soot_mat))
    room_meshes.append(make_box("firebox_side_n", (0.70, 0.80, 0.05), (-4.08, 0.56, -1.03), soot_mat))
    room_meshes.append(make_box("firebox_side_s", (0.70, 0.80, 0.05), (-4.08, 0.56, -0.07), soot_mat))
    room_meshes.append(make_box("firebox_floor", (0.70, 0.04, 0.98), (-4.08, 0.18, -0.55), soot_mat))
    room_meshes.append(make_box("firebox_top", (0.70, 0.06, 0.98), (-4.08, 0.93, -0.55), soot_mat))

    # Heavy weathered-timber mantelpiece + 2 corbel brackets
    mantel_top_y = 1.30
    room_meshes.append(make_box("mantel_shelf", (0.38, 0.12, 2.18), (-3.66, mantel_top_y - 0.06, -0.55), walnut_mat))
    room_meshes.append(make_box("mantel_corbel_n", (0.28, 0.14, 0.14), (-3.68, mantel_top_y - 0.18, -1.26), dark_trim_mat))
    room_meshes.append(make_box("mantel_corbel_s", (0.28, 0.14, 0.14), (-3.68, mantel_top_y - 0.18, 0.16), dark_trim_mat))

    # Firebox andiron grate & charred logs (static geometry in room bake)
    fb_x, fb_y, fb_z = -4.06, 0.20, -0.55
    for gz in [-0.74, -0.36]:
        room_meshes.append(make_box(f"grate_bar_{gz:.2f}", (0.36, 0.032, 0.032), (fb_x + 0.02, fb_y + 0.05, gz), iron_mat))
        room_meshes.append(make_box(f"grate_post_{gz:.2f}", (0.032, 0.14, 0.032), (fb_x + 0.20, fb_y + 0.07, gz), iron_mat))
    room_meshes.append(make_box("grate_cross", (0.032, 0.028, 0.44), (fb_x + 0.18, fb_y + 0.07, fb_z), iron_mat))

    fb_log_spots = [
        (0.0, 0.075, -0.06, 0.0, 1.38, 0.10),
        (0.02, 0.075, 0.08, 0.0, 1.72, -0.08),
        (0.0, 0.145, -0.01, 0.16, 0.92, 0.24),
        (0.03, 0.155, 0.02, -0.14, 2.24, 0.22),
        (-0.04, 0.195, -0.02, 0.10, 1.56, 0.32),
    ]
    for i, (dx, dy, dz, rx, ry, rz) in enumerate(fb_log_spots):
        room_meshes.append(
            make_cylinder(
                f"fb_log_{i}",
                0.052,
                0.058,
                0.56,
                8,
                (fb_x + dx, fb_y + dy, fb_z + dz),
                char_log_mat,
                rot_euler_xyz=(rx, math.pi / 2 + rz, ry),
            )
        )

    # Stacked firewood cradle beside hearth (-4.04, 0, -1.86)
    fw_grp = bpy.data.objects.new("firewood_cradle", None)
    bpy.context.scene.collection.objects.link(fw_grp)
    fw_grp.location = t2b(-4.04, 0.0, -1.86)
    fw_grp.rotation_euler = Euler((0.0, 0.0, 0.08), "XYZ")
    room_meshes.append(make_box("fw_base", (0.36, 0.024, 0.56), (0, 0.02, 0), iron_mat, fw_grp))
    for bz in [-0.28, 0.28]:
        room_meshes.append(make_box(f"fw_post_{bz:.2f}", (0.36, 0.34, 0.024), (0, 0.19, bz), iron_mat, fw_grp))
        room_meshes.append(make_box(f"fw_cap_{bz:.2f}", (0.38, 0.028, 0.04), (0, 0.36, bz), iron_mat, fw_grp))
    for bx in [-0.17, 0.17]:
        room_meshes.append(make_box(f"fw_rail_{bx:.2f}", (0.024, 0.024, 0.58), (bx, 0.22, 0), iron_mat, fw_grp))
    for i, (lx, ly, lz, sc) in enumerate([
        (-0.12, 0.09, 0.0, 1.0), (0.0, 0.09, 0.01, 0.92), (0.12, 0.09, -0.01, 0.96),
        (-0.07, 0.21, 0.01, 0.94), (0.08, 0.21, -0.01, 0.90), (0.0, 0.32, 0.0, 0.88),
        (-0.22, 0.09, 0.02, 0.84), (0.21, 0.09, -0.02, 0.88),
    ]):
        room_meshes.append(
            make_cylinder(
                f"fw_log_{i}", 0.064 * sc, 0.072 * sc, 0.44 * sc, 7, (lz, ly, lx), log_bark_mat, fw_grp, rot_euler_xyz=(0.0, math.pi / 2, i * 0.1)
            )
        )

    # ════════════════════════════════════════════════════════════════════════
    # EXCLUDED DYNAMIC / INTERACTIVE PROXIES (cast real shadows & bounce!)
    # ════════════════════════════════════════════════════════════════════════
    # Glowing ember bed proxy inside firebox (excluded from baked mesh, contributes bounce)
    make_cylinder("ember_bed_proxy", 0.34, 0.34, 0.03, 18, (fb_x + 0.02, fb_y + 0.02, fb_z), ember_em_mat, exclude_export=True)

    # Interactive 3D Brass Phonograph shadow proxy on walnut cabinet (-4.04, cab_top_y, 1.68)
    ph_grp = bpy.data.objects.new("phonograph_proxy", None)
    bpy.context.scene.collection.objects.link(ph_grp)
    ph_grp.location = t2b(-4.04, cab_top_y - 0.015, 1.68)
    ph_grp.rotation_euler = Euler((0.0, 0.0, math.pi * 0.42), "XYZ")
    ph_grp["exclude_export"] = True
    make_box("phono_plinth_proxy", (0.34, 0.13, 0.34), (0, 0.065, 0), walnut_mat, ph_grp, exclude_export=True)
    make_cylinder("phono_neck_proxy", 0.025, 0.03, 0.16, 12, (-0.06, 0.17, -0.02), brass_mat, ph_grp, exclude_export=True)
    make_cylinder("phono_horn_proxy", 0.21, 0.032, 0.34, 16, (-0.04, 0.30, -0.03), brass_mat, ph_grp, rot_euler_xyz=(0.55, 0.35, 0.0), exclude_export=True)

    # Corkboard / Pinboard shadow proxy on West wall above cabinet
    make_box("pinboard_proxy", (0.06, 1.18, 1.94), (-4.51, 1.88, 1.68), walnut_mat, exclude_export=True)

    # Mantelpiece brass candleholders, oil lamp & framed art proxies (live props in Three.js!)
    if (MODELS_DIR / "brass_candleholders.glb").exists():
        ch, cm, _ = import_glb_fit_height(MODELS_DIR / "brass_candleholders.glb", "mantel_candles_proxy", 0.24)
        ch.location = t2b(-3.66, mantel_top_y - 0.004, -1.04)
        ch.rotation_euler = Euler((0.0, 0.0, math.pi / 2 + 0.14), "XYZ")
        for o in cm:
            o["exclude_export"] = True
    if (MODELS_DIR / "vintage_oil_lamp.glb").exists():
        oh, om, _ = import_glb_fit_height(MODELS_DIR / "vintage_oil_lamp.glb", "mantel_oil_lamp_proxy", 0.30)
        oh.location = t2b(-3.66, mantel_top_y - 0.004, 0.14)
        for o in om:
            o["exclude_export"] = True
    make_box("mantel_art_proxy", (0.04, 0.42, 0.54), (-3.72, mantel_top_y + 0.22, -0.34), walnut_mat, exclude_export=True)

    # 03 Craft Wall project frame proxies (North wall z=-3.84) + 06 Gallery proxies (South wall z=+3.78)
    for fx in [-2.16, -0.72, 0.72, 2.16]:
        make_box(f"craft_frame_proxy_{fx:.1f}", (1.30, 0.96, 0.06), (fx, 2.08, -3.84), walnut_mat, exclude_export=True)
    for gx in [-2.85, -2.08, -1.32, -0.56]:
        make_box(f"gallery_frame_proxy_{gx:.1f}", (0.86, 0.68, 0.06), (gx, 1.88, 3.78), walnut_mat, exclude_export=True)

    # ── Night Hearth Lighting Rig ───────────────────────────────────────────
    # 1. Rich warm 2200K firelight inside firebox casting real bounced light across arch, rug, coffee table & sofa
    make_point_light("Firebox_2200K_Main", (-3.76, 0.56, -0.55), energy=130.0, color_rgb=kelvin_to_linear_rgb(2200.0), radius=0.30)
    make_point_light("Firebox_2000K_Ember", (-4.05, 0.32, -0.55), energy=36.0, color_rgb=kelvin_to_linear_rgb(2000.0), radius=0.20)

    # 2. Warm 2700K soft overhead chandelier + sconce/cabinet fills so wood, tufting & armchair read richly
    make_area_light("Chandelier_2700K_Fill", (0.0, 2.85, -0.20), (-2.0, 0.55, -0.35), energy=75.0, color_rgb=kelvin_to_linear_rgb(2700.0), size_x=0.95, spread_deg=126.0)
    make_area_light("NorthWall_Sconce_2700K", (-1.85, 2.38, -2.95), (-3.1, 1.35, -3.75), energy=26.0, color_rgb=kelvin_to_linear_rgb(2700.0), size_x=0.65, spread_deg=118.0)
    make_area_light("Cabinet_Sconce_2700K", (-3.62, 2.25, 1.65), (-4.18, 0.92, 1.68), energy=24.0, color_rgb=kelvin_to_linear_rgb(2700.0), size_x=0.58, spread_deg=105.0)
    make_point_light("Mantel_Candles_Warm", (-3.45, 1.56, -1.04), energy=9.0, color_rgb=kelvin_to_linear_rgb(2400.0), radius=0.10)
    make_point_light("Mantel_OilLamp_Warm", (-3.48, 1.52, 0.14), energy=11.0, color_rgb=kelvin_to_linear_rgb(2500.0), radius=0.12)
    make_point_light("CoffeeTable_Candle", (ct_cx - 0.14, ct_top_y + 0.14, ct_cz - 0.10), energy=2.4, color_rgb=kelvin_to_linear_rgb(2300.0), radius=0.06)

    # 3. Subtle cool moonlight bounce from East/NE windows (#5f7eb8) for natural warm-vs-cool contrast
    make_area_light("Moonlight_EastBounce", (4.1, 2.05, 0.30), (-1.9, 0.85, -0.20), energy=48.0, color_rgb=hex_to_linear_rgb("#5f7eb8"), size_x=2.2, size_y=1.6, spread_deg=92.0)

    # ── Camera Matching Three.js `05 Hearth` (t=0.68, fov=52.5° vertical) ───
    cam_data = bpy.data.cameras.new("HearthCamera_05")
    cam_data.lens_unit = "FOV"
    cam_data.sensor_fit = "VERTICAL"
    cam_data.angle = math.radians(52.5)
    cam_data.clip_start = 0.05
    cam_data.clip_end = 100.0
    cam_obj = bpy.data.objects.new("HearthCamera_05", cam_data)
    bpy.context.scene.collection.objects.link(cam_obj)
    cam_pos = t2b(0.26, 1.49, 1.81)
    cam_tgt = t2b(-2.76, 1.02, -0.31)
    cam_obj.location = cam_pos
    cam_obj.rotation_euler = (cam_tgt - cam_pos).normalized().to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    # ── Bake Both 2048x2048 Non-Overlapping Atlases ───────────────────────────
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_diffuse = True
    scene.render.bake.use_pass_color = True
    scene.render.bake.use_pass_emit = True
    scene.render.bake.use_pass_glossy = False
    scene.render.bake.use_pass_transmission = False
    scene.render.bake.margin = 12
    scene.render.bake.margin_type = "EXTEND"
    scene.render.bake.use_clear = True

    t_furn = prepare_atlas_and_bake("hearth_furn", furn_meshes, "BakedHearthFurn2K", OUT_FURN_PNG, OUT_FURN_WEBP, scene, margin_uv=0.0025)
    t_room = prepare_atlas_and_bake("hearth_room", room_meshes, "BakedHearthRoom2K", OUT_ROOM_PNG, OUT_ROOM_WEBP, scene, margin_uv=0.0025)

    try:
        bpy.ops.file.pack_all()
    except Exception:
        pass
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND))
    log_step(f"Saved {OUT_BLEND.name}")

    # ── Render 1440x900 Cycles Camera Preview Matching 05 Hearth ────────────
    scene.render.resolution_x = 1440
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.render.filepath = str(OUT_PREVIEW)
    t_ren0 = time.perf_counter()
    log_step("Starting 1440x900 Cycles preview render for 05 Hearth")
    bpy.ops.render.render(write_still=True)
    t_ren = time.perf_counter() - t_ren0
    log_step(f"Preview render complete in {t_ren:.2f}s")

    report = {
        "blender_version": bpy.app.version_string,
        "device": device_info,
        "samples": scene.cycles.samples,
        "furniture_meshes": len(furn_meshes),
        "room_meshes": len(room_meshes),
        "camera_three": {
            "pos": [0.26, 1.49, 1.81],
            "target": [-2.76, 1.02, -0.31],
            "vertical_fov_deg": 52.5,
        },
        "timings_sec": {
            "bake_furniture": round(t_furn, 2),
            "bake_room": round(t_room, 2),
            "preview_render": round(t_ren, 2),
            "total": round(time.perf_counter() - t_start, 2),
        },
        "outputs": {
            "furniture_webp_kb": round(OUT_FURN_WEBP.stat().st_size / 1024, 1) if OUT_FURN_WEBP.exists() else 0,
            "furniture_png_kb": round(OUT_FURN_PNG.stat().st_size / 1024, 1) if OUT_FURN_PNG.exists() else 0,
            "room_webp_kb": round(OUT_ROOM_WEBP.stat().st_size / 1024, 1) if OUT_ROOM_WEBP.exists() else 0,
            "room_png_kb": round(OUT_ROOM_PNG.stat().st_size / 1024, 1) if OUT_ROOM_PNG.exists() else 0,
            "preview_kb": round(OUT_PREVIEW.stat().st_size / 1024, 1) if OUT_PREVIEW.exists() else 0,
            "blend_kb": round(OUT_BLEND.stat().st_size / 1024, 1) if OUT_BLEND.exists() else 0,
        },
    }
    OUT_REPORT.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        (OUT_DIR / "hearth_bake_error.log").write_text(traceback.format_exc(), encoding="utf-8")
        raise
