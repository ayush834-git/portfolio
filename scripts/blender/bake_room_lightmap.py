"""
Blender 4.x / 5.x Cycles Pure Lightmap Baker for Cabin Interior (05 Hearth & Room Shell)
- Keeps Three.js tiled PBR diffuse/normal/roughness sharp on UV0 (`UVMap` -> TEXCOORD_0)
- Bakes ONLY Cycles direct + indirect GI lighting & soft contact shadows to UV1 (`BakeUV` -> TEXCOORD_1 / lightMap)
- Balanced 4-point rig (Chandelier Down + Ceiling Bounce + Fireplace + Moonlight + Soft Fill)
  eliminates dark ceiling & monochrome orange wash.

Outputs:
  - blender/room_cycles_preview.png             (1440x900 AgX preview rendered BEFORE baking)
  - blender/baked_room_lightmap_2k.png          (2048x2048 pure diffuse GI lightmap, Standard sRGB)
  - blender/baked_room_lightmap_2k.webp         (quality 88 via ffmpeg)
  - public/textures/baked_room_lightmap_2k.webp (ready for Three.js material.lightMap)
  - public/models/room_shell_uv1.glb            (Draco GLB with UV0 + BakeUV as UV1, zero embedded PBR maps)
  - blender/room_lightmap_v2.blend              (packed editable Blender scene)
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import time
import traceback
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Vector

# ==============================================================================
# 1. SCENE CONFIG
# ==============================================================================
REPO_ROOT = Path(__file__).resolve().parents[2]
PUBLIC_DIR = REPO_ROOT / "public"
MODELS_DIR = PUBLIC_DIR / "models"
TEXTURES_DIR = PUBLIC_DIR / "textures"
OUTPUT_DIR = REPO_ROOT / "blender"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

EXPORT_GLB = PUBLIC_DIR / "models" / "room_shell_uv1.glb"
LIGHTMAP_PNG = OUTPUT_DIR / "baked_room_lightmap_2k.png"
LIGHTMAP_WEBP = OUTPUT_DIR / "baked_room_lightmap_2k.webp"
PUBLIC_LIGHTMAP_WEBP = PUBLIC_DIR / "textures" / "baked_room_lightmap_2k.webp"
PREVIEW_PNG = OUTPUT_DIR / "room_cycles_preview.png"
BLEND_PATH = OUTPUT_DIR / "room_lightmap_v2.blend"
REPORT_JSON = OUTPUT_DIR / "room_lightmap_report.json"
PROGRESS_LOG = OUTPUT_DIR / "room_lightmap_progress.log"

SAMPLES = 96
LIGHTMAP_RES = 2048


def log_step(msg: str) -> None:
    line = f"[{time.strftime('%H:%M:%S')}] {msg}\n"
    try:
        with PROGRESS_LOG.open("a", encoding="utf-8") as fh:
            fh.write(line)
            fh.flush()
    except Exception:
        pass
    print(line.rstrip(), flush=True)


# Proper rigid rotation: Three.js Y-up (x, y, z) -> Blender Z-up (x, -z, y)
def y_up_pos(x: float, y: float, z: float) -> Vector:
    return Vector((x, -z, y))


def y_up_rot(rx: float, ry: float, rz: float) -> Euler:
    return Euler((rx + math.pi / 2.0, -rz, ry), "XYZ")


def hex_to_linear_rgb(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip("#")
    srgb = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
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
    return (mins, maxs) if found else (Vector((0, 0, 0)), Vector((0, 0, 0)))


def mesh_children(root: bpy.types.Object) -> list[bpy.types.Object]:
    out: list[bpy.types.Object] = []
    stack = [root]
    while stack:
        cur = stack.pop()
        if cur.type == "MESH":
            out.append(cur)
        stack.extend(list(cur.children))
    return out


# ==============================================================================
# 2. CYCLES + INTEL ARC ONEAPI SETUP
# ==============================================================================
def setup_cycles(scene: bpy.types.Scene) -> dict:
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.get_devices()

    info = {"mode": "CPU", "selected": []}
    for dev_type in ("ONEAPI", "CUDA", "OPTIX", "HIP"):
        try:
            prefs.compute_device_type = dev_type
            prefs.get_devices()
            matched = [d for d in prefs.devices if d.type == dev_type]
            if matched:
                for d in prefs.devices:
                    d.use = d.type == dev_type
                info = {"mode": f"GPU ({dev_type})", "selected": [d.name for d in matched]}
                break
        except Exception:
            continue

    scene.cycles.device = "GPU" if info["selected"] else "CPU"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 2
    scene.cycles.transparent_max_bounces = 4
    scene.cycles.sample_clamp_indirect = 8.0

    # Rich, natural contrast for preview
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = 0.25
    scene.view_settings.gamma = 1.0
    return info


# ==============================================================================
# 3. BALANCED 4-POINT CABIN LIGHTING RIG (Fixes dark ceiling & muddy orange)
# ==============================================================================
def add_area_light(
    name: str,
    location: Vector,
    energy: float,
    color: tuple[float, float, float],
    size_x: float,
    size_y: float | None = None,
    rotation_deg: tuple[float, float, float] | None = None,
    aim_at: Vector | None = None,
    spread_deg: float = 115.0,
) -> bpy.types.Object:
    light_data = bpy.data.lights.new(name=name, type="AREA")
    light_data.energy = energy
    light_data.color = color
    light_data.shape = "RECTANGLE" if size_y else "DISK"
    light_data.size = size_x
    if size_y:
        light_data.size_y = size_y
    if hasattr(light_data, "spread"):
        light_data.spread = math.radians(spread_deg)
    obj = bpy.data.objects.new(name=name, object_data=light_data)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = location
    if aim_at is not None:
        obj.rotation_euler = (aim_at - location).normalized().to_track_quat("-Z", "Y").to_euler()
    elif rotation_deg is not None:
        obj.rotation_euler = Euler([math.radians(a) for a in rotation_deg], "XYZ")
    return obj


def add_point_light(
    name: str,
    location: Vector,
    energy: float,
    color: tuple[float, float, float],
    radius: float = 0.2,
) -> bpy.types.Object:
    light_data = bpy.data.lights.new(name=name, type="POINT")
    light_data.energy = energy
    light_data.color = color
    light_data.shadow_soft_size = radius
    obj = bpy.data.objects.new(name=name, object_data=light_data)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = location
    return obj


def build_lighting(
    scene: bpy.types.Scene,
    room_center: Vector,
    fireplace_pos: Vector,
    chandelier_pos: Vector,
    window_pos: Vector,
) -> None:
    # Low warm-cool neutral world fill so corners never crush to pure black
    world = bpy.data.worlds.new("CabinWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.14, 0.16, 0.22, 1.0)
        bg.inputs[1].default_value = 0.18

    # 1) Chandelier: warm-neutral 3200K downward + gentle upward ceiling bounce
    add_point_light(
        "Chandelier_Down",
        chandelier_pos - Vector((0.0, 0.0, 0.22)),
        energy=140.0,
        color=(1.0, 0.84, 0.66),
        radius=0.35,
    )
    add_area_light(
        "Chandelier_CeilingBounce",
        chandelier_pos + Vector((0.0, 0.0, 0.08)),
        energy=55.0,
        color=(1.0, 0.82, 0.62),
        size_x=1.4,
        rotation_deg=(180.0, 0.0, 0.0),  # Aims UP at wood beams & ceiling
        spread_deg=135.0,
    )

    # 2) Fireplace: rich warm 2200K firelight inside firebox (positioned slightly forward to wash arch & rug)
    add_point_light(
        "Fireplace_Core",
        fireplace_pos + Vector((0.26, 0.0, 0.34)),
        energy=115.0,
        color=(1.0, 0.54, 0.20),
        radius=0.28,
    )

    # 3) Subtle cool moonlight grazing from East window into room for depth & warm-cool contrast
    add_area_light(
        "Window_Moonlight",
        window_pos,
        energy=35.0,
        color=(0.45, 0.62, 0.92),
        size_x=2.2,
        size_y=1.4,
        aim_at=y_up_pos(-1.8, 0.85, -0.25),
        spread_deg=88.0,
    )

    # 4) Soft neutral room fill aimed across the stone chimney & walls
    add_area_light(
        "Room_SoftFill",
        room_center + Vector((0.0, -1.2, 1.6)),
        energy=40.0,
        color=(1.0, 0.88, 0.76),
        size_x=2.5,
        aim_at=y_up_pos(-3.8, 1.35, -0.25),
        spread_deg=125.0,
    )


# ==============================================================================
# 4. PBR + GEOMETRY BUILDERS (Matches src/scene/world/interior.ts 1:1)
# ==============================================================================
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
        set_bsdf_input(bsdf, ["Emission Color", "Emission"], (*emission_rgb, 1.0))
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
    uv_node.name = "Pinned_UV0"
    uv_node.uv_map = "UVMap"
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
        nmap.uv_map = "UVMap"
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
    rot_z_three: float = 0.0,
    uv_scale: tuple[float, float] = (1.0, 1.0),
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
    obj.location = y_up_pos(*pos_xyz_three)
    # Three.js rotY -> Blender rotZ; Three.js rotZ -> Blender rotY (sign flipped across Y->-Z, Z->Y)
    obj.rotation_euler = Euler((0.0, -rot_z_three, rot_y_three), "XYZ")
    return obj


def make_plane_xz(
    name: str,
    width_x: float,
    depth_z: float,
    pos_xyz_three: tuple[float, float, float],
    mat: bpy.types.Material,
    uv_repeat: tuple[float, float] = (1.0, 1.0),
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
    obj.location = y_up_pos(*pos_xyz_three)
    return obj


def make_gable_tri(
    name: str,
    room_w: float,
    wall_h: float,
    ridge_h: float,
    z_three: float,
    mat: bpy.types.Material,
    face_north: bool,
) -> bpy.types.Object:
    bm = bmesh.new()
    v0 = bm.verts.new((-room_w / 2, 0.0, wall_h))
    v1 = bm.verts.new((room_w / 2, 0.0, wall_h))
    v2 = bm.verts.new((0.0, 0.0, ridge_h))
    f = bm.faces.new((v0, v1, v2) if face_north else (v1, v0, v2))
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for loop, uv in zip(f.loops, [(0.0, 0.0), (2.0, 0.0), (1.0, 1.0)]):
        loop[uv_layer].uv = uv
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    obj.location = y_up_pos(0.0, 0.0, z_three)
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
    obj.location = y_up_pos(*pos_xyz_three)
    obj.rotation_euler = Euler(rot_euler_xyz, "XYZ")
    return obj


def make_stone_arch_extruded(mat: bpy.types.Material) -> bpy.types.Object:
    curve = bpy.data.curves.new("hearth_arch_curve", type="CURVE")
    curve.dimensions = "2D"
    curve.fill_mode = "BOTH"
    curve.extrude = 0.12
    curve.bevel_depth = 0.02
    curve.bevel_resolution = 3
    curve.resolution_u = 16
    curve.splines.remove(curve.splines.new("BEZIER"))
    pts_2d: list[tuple[float, float]] = [(-0.74, 0.16), (-0.50, 0.16), (-0.50, 0.72)]
    for i in range(1, 13):
        t = i / 12.0
        omt = 1.0 - t
        pts_2d.append((omt * omt * (-0.50) + 2 * omt * t * (-0.48), omt * omt * 0.72 + 2 * omt * t * 0.92 + t * t * 0.96))
    for i in range(1, 13):
        t = i / 12.0
        omt = 1.0 - t
        pts_2d.append((2 * omt * t * 0.48 + t * t * 0.50, omt * omt * 0.96 + 2 * omt * t * 0.92 + t * t * 0.72))
    pts_2d.extend([(0.50, 0.16), (0.74, 0.16), (0.74, 1.12), (-0.74, 1.12)])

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
    arch_obj.rotation_euler = Euler((math.pi / 2, 0.0, math.pi / 2), "XYZ")
    arch_obj.location = y_up_pos(-3.83, 0.0, -0.55)
    arch_obj.data.materials.append(mat)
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
    center_y: bool = False,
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
    cz = 0.5 * (mn.z + mx.z) if center_y else mn.z
    for r in roots:
        r.location.x -= cx / s
        r.location.y -= cy / s
        r.location.z -= cz / s
    bpy.context.view_layer.update()
    return holder, meshes, world_bbox(meshes)


# ==============================================================================
# 5. ZERO-CRASH UV1 + PURE LIGHTMAP BAKER (Single-Pass Joined Proxy)
# ==============================================================================
def ensure_uv1_and_bake_nodes(target_meshes: list[bpy.types.Object], bake_img: bpy.types.Image) -> list[bpy.types.Material]:
    clear_selection()
    used_mats: dict[bpy.types.Material, str] = {}

    for obj in target_meshes:
        if obj.type != "MESH":
            continue
        if obj.data.users > 1:
            obj.data = obj.data.copy()
        mesh = obj.data
        uv0_name = mesh.uv_layers[0].name if len(mesh.uv_layers) > 0 else "UVMap"
        if len(mesh.uv_layers) == 0:
            mesh.uv_layers.new(name=uv0_name)
        else:
            mesh.uv_layers[0].name = "UVMap"
            uv0_name = "UVMap"

        # Create/reset dedicated BakeUV (becomes UV1 / TEXCOORD_1 in glTF / Three.js)
        bake_uv = mesh.uv_layers.get("BakeUV") or mesh.uv_layers.new(name="BakeUV")
        mesh.uv_layers.active = bake_uv
        bake_uv.active_render = True

        if len(mesh.materials) == 0:
            mat = bpy.data.materials.new(name=f"{obj.name}_Mat")
            mat.use_nodes = True
            mesh.materials.append(mat)

        for slot in obj.material_slots:
            mat = slot.material
            if not mat:
                continue
            mat.use_nodes = True
            if mat not in used_mats:
                used_mats[mat] = uv0_name
        obj.select_set(True)

    for mat, uv0_name in used_mats.items():
        nt = mat.node_tree
        nodes = nt.nodes
        uv0_node = nodes.get("Pinned_UV0") or nodes.new("ShaderNodeUVMap")
        uv0_node.name = "Pinned_UV0"
        uv0_node.uv_map = uv0_name
        for n in list(nodes):
            if n.type == "NORMAL_MAP":
                n.uv_map = uv0_name
            elif n.type == "TEX_IMAGE" and n.name != "BakeTarget" and not n.inputs["Vector"].is_linked:
                nt.links.new(uv0_node.outputs["UV"], n.inputs["Vector"])
            elif n.type == "UVMAP" and not n.uv_map:
                n.uv_map = uv0_name

        for n in nodes:
            n.select = False
        bake_node = nodes.get("BakeTarget") or nodes.new("ShaderNodeTexImage")
        bake_node.name = "BakeTarget"
        bake_node.image = bake_img
        bake_node.select = True
        nodes.active = bake_node

    # Multi-object Smart UV unwrap + scaled pack across all room shell surfaces
    bpy.context.view_layer.objects.active = target_meshes[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(
        angle_limit=1.15,
        island_margin=0.0025,
        area_weight=0.0,
        correct_aspect=True,
        scale_to_bounds=False,
    )
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="SCALED", margin=0.0025)
    bpy.ops.object.mode_set(mode="OBJECT")
    return list(used_mats.keys())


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


def bake_pure_lightmap(scene: bpy.types.Scene, target_meshes: list[bpy.types.Object]) -> tuple[float, str]:
    t0 = time.perf_counter()
    bake_img = bpy.data.images.new(
        name="BakedRoomLightmap2K",
        width=LIGHTMAP_RES,
        height=LIGHTMAP_RES,
        alpha=False,
        float_buffer=True,
    )
    used_mats = ensure_uv1_and_bake_nodes(target_meshes, bake_img)

    # Pure incoming light + GI bounce + soft shadows (NO surface albedo color baked!)
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    scene.render.bake.margin = 12
    scene.render.bake.margin_type = "EXTEND"
    scene.render.bake.use_clear = True

    # Bake ONCE via temporary joined proxy (avoids N-object OIDN loop; keeps originals intact for GLB/blend)
    proxies: list[bpy.types.Object] = []
    for obj in target_meshes:
        dup = obj.copy()
        dup.data = obj.data.copy()
        dup.data.uv_layers["BakeUV"].active = True
        dup.data.uv_layers["BakeUV"].active_render = True
        bpy.context.scene.collection.objects.link(dup)
        proxies.append(dup)
        obj.hide_render = True

    clear_selection()
    for d in proxies:
        d.select_set(True)
    bpy.context.view_layer.objects.active = proxies[0]
    bpy.ops.object.join()
    proxy = bpy.context.view_layer.objects.active
    proxy.name = "RoomLightmapBakeProxy"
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

    log_step(f"[Bake] Baking 2K pure Cycles lightmap across {len(target_meshes)} meshes / {len(used_mats)} mats (color=False, samples={scene.cycles.samples})")
    bpy.ops.object.bake(type="DIFFUSE", margin=12, margin_type="EXTEND", use_clear=True, uv_layer="BakeUV")

    p_mesh = proxy.data
    bpy.data.objects.remove(proxy, do_unlink=True)
    bpy.data.meshes.remove(p_mesh, do_unlink=True)
    for obj in target_meshes:
        obj.hide_render = False

    os.makedirs(OUTPUT_DIR, exist_ok=True)
    # Save with Standard sRGB transform + Look=None so Three.js lightMap multiplies predictably
    prev_vt = scene.view_settings.view_transform
    prev_lk = scene.view_settings.look
    prev_exp = scene.view_settings.exposure
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    bake_img.save_render(str(LIGHTMAP_PNG), scene=scene)
    scene.view_settings.view_transform = prev_vt
    scene.view_settings.look = prev_lk
    scene.view_settings.exposure = prev_exp

    enc = convert_png_to_webp(LIGHTMAP_PNG, LIGHTMAP_WEBP, quality=88)
    shutil.copy2(LIGHTMAP_WEBP, PUBLIC_LIGHTMAP_WEBP)
    dt = time.perf_counter() - t0
    log_step(f"[Bake] Saved pure lightmap -> {LIGHTMAP_PNG.name} & {LIGHTMAP_WEBP.name} ({LIGHTMAP_WEBP.stat().st_size / 1024:.1f} KB, {dt:.2f}s)")
    return dt, enc


def export_room_shell_glb(target_meshes: list[bpy.types.Object]) -> float:
    """Exports room_shell_meshes to Draco GLB preserving UVMap (TEXCOORD_0) + BakeUV (TEXCOORD_1), zero embedded PBR images."""
    EXPORT_GLB.parent.mkdir(parents=True, exist_ok=True)
    # Swap materials on temporary export clones to clean texture-less named materials so GLB carries zero bloated PNGs
    clones: list[bpy.types.Object] = []
    temp_mats: dict[str, bpy.types.Material] = {}
    for obj in target_meshes:
        dup = obj.copy()
        dup.data = obj.data.copy()
        dup.data.uv_layers["UVMap"].active = True
        dup.data.uv_layers["UVMap"].active_render = True
        bpy.context.scene.collection.objects.link(dup)
        for slot in dup.material_slots:
            if slot.material:
                mname = slot.material.name
                if mname not in temp_mats:
                    em = bpy.data.materials.new(name=f"shell_{mname}")
                    em.use_nodes = True
                    temp_mats[mname] = em
                slot.material = temp_mats[mname]
        clones.append(dup)

    clear_selection()
    for c in clones:
        c.select_set(True)
    bpy.context.view_layer.objects.active = clones[0]
    bpy.ops.export_scene.gltf(
        filepath=str(EXPORT_GLB),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_lights=False,
        export_cameras=False,
        export_animations=False,
    )

    for c in clones:
        md = c.data
        bpy.data.objects.remove(c, do_unlink=True)
        bpy.data.meshes.remove(md, do_unlink=True)
    for em in temp_mats.values():
        bpy.data.materials.remove(em, do_unlink=True)

    kb = EXPORT_GLB.stat().st_size / 1024.0
    log_step(f"[Export] Saved Draco room shell GLB (UV0+UV1) -> {EXPORT_GLB.name} ({kb:.1f} KB)")
    return kb


# ==============================================================================
# 6. MAIN ENTRY
# ==============================================================================
def main() -> None:
    t_start = time.perf_counter()
    if PROGRESS_LOG.exists():
        PROGRESS_LOG.unlink()
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    dev_info = setup_cycles(scene)
    log_step(f"Cycles initialized: {dev_info['mode']} selected={dev_info['selected']}")

    # ── Shared Poly Haven PBR Materials (matched to interior.ts) ────────────
    floor_mat = make_textured_pbr_mat("floor_planks", "#967a62", TEXTURES_DIR / "weathered_brown_planks", roughness_fallback=0.68, normal_strength=1.0)
    wall_mat = make_textured_pbr_mat("wall_planks", "#a08368", TEXTURES_DIR / "weathered_brown_planks", roughness_fallback=0.90, normal_strength=1.08)
    beam_mat = make_textured_pbr_mat("timber_beams", "#735b49", TEXTURES_DIR / "knotted_pine_bark", roughness_fallback=0.92, normal_strength=1.15)
    stone_mat = make_textured_pbr_mat("stone_hearth", "#ffffff", TEXTURES_DIR / "rock_wall_02", roughness_fallback=0.95, normal_strength=1.35)
    rug_mat = make_textured_pbr_mat("hearth_rug", "#ffffff", TEXTURES_DIR / "hearth_rug", roughness_fallback=0.95, normal_strength=0.85)
    log_bark_mat = make_textured_pbr_mat("firewood_bark", "#8f6b48", TEXTURES_DIR / "knotted_pine_bark", roughness_fallback=0.92, normal_strength=1.0)
    dark_trim_mat = make_simple_mat("dark_trim", "#1d1612", roughness=0.78, metallic=0.05)
    wainscot_mat = make_simple_mat("wainscot", "#2b2019", roughness=0.84, metallic=0.02)
    walnut_mat = make_simple_mat("walnut", "#2c1e15", roughness=0.66, metallic=0.08)
    soot_mat = make_simple_mat("soot", "#110d0a", roughness=0.98, metallic=0.0)
    iron_mat = make_simple_mat("iron", "#1b1d20", roughness=0.42, metallic=0.82)
    brass_mat = make_simple_mat("brass_proxy", "#cf9b52", roughness=0.30, metallic=0.88)
    char_log_mat = make_simple_mat("charred_log", "#1b1410", roughness=0.96, emission_rgb=hex_to_linear_rgb("#ff4a0e"), emission_strength=0.45)
    ember_mat = make_simple_mat("ember_bed", "#ff4e0e", roughness=0.92, emission_rgb=hex_to_linear_rgb("#ff5210"), emission_strength=4.5)
    ct_book_mat = make_simple_mat("ct_book_cover", "#2b3e36", roughness=0.85)
    cream_mat = make_simple_mat("cream_page", "#e6d8be", roughness=0.90)
    jar_mat = make_simple_mat("candle_jar", "#d8cbb8", roughness=0.42, metallic=0.05)
    flame_mat = make_simple_mat("candle_flame", "#ffb454", roughness=0.4, emission_rgb=(1.0, 0.56, 0.22), emission_strength=8.0)

    # ── 1. ROOM SHELL MESHES (receive UV1 + 2K pure Cycles lightmap) ────────
    room_shell_meshes: list[bpy.types.Object] = []
    room_w, room_d, wall_h, ridge_h = 9.2, 7.8, 3.1, 4.35
    roof_rise = ridge_h - wall_h
    half_w = room_w / 2.0 + 0.14
    slope_angle = math.atan2(roof_rise, room_w / 2.0)
    slope_len = half_w / math.cos(slope_angle)

    # Floor planks + woven hearth rug
    room_shell_meshes.append(make_plane_xz("cabin_floor", room_w, room_d, (0.0, 0.0, 0.0), floor_mat, uv_repeat=(4.5, 3.8)))
    room_shell_meshes.append(make_plane_xz("hearth_rug", 3.85, 3.40, (-2.08, 0.012, -0.45), rug_mat, uv_repeat=(1.0, 1.0)))

    # Perimeter walls (with clean NE & East window cutouts)
    room_shell_meshes.append(make_box("wall_west", (0.14, wall_h, room_d), (-room_w / 2, wall_h / 2, 0.0), wall_mat, uv_scale=(3.2, 1.8)))
    room_shell_meshes.append(make_box("wall_south", (room_w, wall_h, 0.14), (0.0, wall_h / 2, room_d / 2), wall_mat, uv_scale=(3.2, 1.8)))
    room_shell_meshes.append(make_box("wall_north_main", (7.75, wall_h, 0.14), (-0.725, wall_h / 2, -room_d / 2), wall_mat, uv_scale=(3.2, 1.8)))
    room_shell_meshes.append(make_box("wall_north_east", (0.35, wall_h, 0.14), (4.425, wall_h / 2, -room_d / 2), wall_mat, uv_scale=(3.2, 1.8)))
    room_shell_meshes.append(make_box("wall_north_sill", (1.1, 0.9, 0.14), (3.7, 0.45, -room_d / 2), wall_mat, uv_scale=(3.2, 1.8)))
    room_shell_meshes.append(make_box("wall_north_lintel", (1.1, 0.55, 0.14), (3.7, 2.825, -room_d / 2), wall_mat, uv_scale=(3.2, 1.8)))
    room_shell_meshes.append(make_box("wall_east_n", (0.14, wall_h, 3.05), (room_w / 2, wall_h / 2, -2.375), wall_mat, uv_scale=(3.2, 1.8)))
    room_shell_meshes.append(make_box("wall_east_s", (0.14, wall_h, 2.45), (room_w / 2, wall_h / 2, 2.675), wall_mat, uv_scale=(3.2, 1.8)))
    room_shell_meshes.append(make_box("wall_east_sill", (0.14, 0.85, 2.3), (room_w / 2, 0.425, 0.3), wall_mat, uv_scale=(3.2, 1.8)))
    room_shell_meshes.append(make_box("wall_east_lintel", (0.14, 0.4, 2.3), (room_w / 2, 2.9, 0.3), wall_mat, uv_scale=(3.2, 1.8)))

    # Vaulted timber ceiling slabs + gable ends
    for side in (-1, 1):
        room_shell_meshes.append(
            make_box(
                f"roof_slab_{side}",
                (slope_len, 0.12, room_d + 0.18),
                (side * math.cos(slope_angle) * (slope_len / 2), ridge_h - math.sin(slope_angle) * (slope_len / 2) + 0.05, 0.0),
                wall_mat,
                rot_z_three=-side * slope_angle,
                uv_scale=(3.2, 1.8),
            )
        )
    room_shell_meshes.append(make_gable_tri("gable_north", room_w, wall_h, ridge_h, -room_d / 2 + 0.05, wall_mat, face_north=True))
    room_shell_meshes.append(make_gable_tri("gable_south", room_w, wall_h, ridge_h, room_d / 2 - 0.05, wall_mat, face_north=False))

    # Ridge beam + 5 exposed timber trusses
    room_shell_meshes.append(make_box("ridge_beam", (0.22, 0.24, room_d + 0.08), (0.0, ridge_h - 0.1, 0.0), beam_mat, uv_scale=(1.5, 3.5)))
    for tz in (-3.1, -1.55, 0.0, 1.55, 3.1):
        room_shell_meshes.append(make_box(f"tie_beam_{tz:.2f}", (room_w - 0.08, 0.18, 0.18), (0.0, 3.06, tz), beam_mat, uv_scale=(1.5, 3.5)))
        room_shell_meshes.append(make_box(f"king_post_{tz:.2f}", (0.16, roof_rise - 0.08, 0.16), (0.0, 3.06 + roof_rise / 2, tz), beam_mat, uv_scale=(1.5, 3.5)))
        for side in (-1, 1):
            r_len = slope_len - 0.08
            room_shell_meshes.append(
                make_box(
                    f"rafter_{tz:.2f}_{side}",
                    (r_len, 0.15, 0.15),
                    (side * math.cos(slope_angle) * (r_len / 2), ridge_h - math.sin(slope_angle) * (r_len / 2) - 0.06, tz),
                    beam_mat,
                    rot_z_three=-side * slope_angle,
                    uv_scale=(1.5, 3.5),
                )
            )

    # Wainscoting & baseboards
    def add_wainscot(x: float, z: float, length: float, rot_y: float) -> None:
        grp = bpy.data.objects.new(f"wainscot_{x:.1f}_{z:.1f}", None)
        bpy.context.scene.collection.objects.link(grp)
        grp.location = y_up_pos(x, 0.0, z)
        grp.rotation_euler = Euler((0.0, 0.0, rot_y), "XYZ")
        room_shell_meshes.append(make_box(f"base_{x:.1f}_{z:.1f}", (length, 0.14, 0.055), (0, 0.07, 0), dark_trim_mat, grp))
        room_shell_meshes.append(make_box(f"panel_{x:.1f}_{z:.1f}", (length, 0.72, 0.032), (0, 0.5, -0.008), wainscot_mat, grp))
        room_shell_meshes.append(make_box(f"rail_{x:.1f}_{z:.1f}", (length, 0.055, 0.068), (0, 0.88, 0.006), walnut_mat, grp))

    add_wainscot(-0.75, -room_d / 2 + 0.065, 7.7, 0.0)
    add_wainscot(-room_w / 2 + 0.065, -2.72, 2.35, math.pi / 2)
    add_wainscot(-room_w / 2 + 0.065, 2.22, 3.35, math.pi / 2)
    add_wainscot(-1.4, room_d / 2 - 0.065, 6.4, math.pi)
    add_wainscot(room_w / 2 - 0.065, -2.38, 3.05, -math.pi / 2)
    add_wainscot(room_w / 2 - 0.065, 2.68, 2.45, -math.pi / 2)

    # Stone fireplace surround, hearth base, carved segmental arch & heavy timber mantel
    room_shell_meshes.append(make_box("hearth_slab", (1.30, 0.16, 2.34), (-3.91, 0.08, -0.55), stone_mat, uv_scale=(1.5, 2.5)))
    room_shell_meshes.append(make_box("hearth_lip", (1.34, 0.04, 2.38), (-3.90, 0.15, -0.55), stone_mat, uv_scale=(1.5, 2.5)))
    room_shell_meshes.append(make_box("chimney_back", (0.16, 0.88, 1.94), (-4.52, 0.58, -0.55), stone_mat, uv_scale=(1.5, 2.5)))
    room_shell_meshes.append(make_box("chimney_pier_n", (0.84, 0.88, 0.48), (-4.14, 0.58, -1.28), stone_mat, uv_scale=(1.5, 2.5)))
    room_shell_meshes.append(make_box("chimney_pier_s", (0.84, 0.88, 0.48), (-4.14, 0.58, 0.18), stone_mat, uv_scale=(1.5, 2.5)))
    room_shell_meshes.append(make_box("chimney_upper", (0.80, ridge_h - 1.0, 1.86), (-4.16, 1.0 + (ridge_h - 1.0) / 2, -0.55), stone_mat, uv_scale=(1.5, 2.5)))
    room_shell_meshes.append(make_stone_arch_extruded(stone_mat))

    room_shell_meshes.append(make_box("firebox_back", (0.05, 0.80, 0.98), (-4.42, 0.56, -0.55), soot_mat))
    room_shell_meshes.append(make_box("firebox_side_n", (0.70, 0.80, 0.05), (-4.08, 0.56, -1.03), soot_mat))
    room_shell_meshes.append(make_box("firebox_side_s", (0.70, 0.80, 0.05), (-4.08, 0.56, -0.07), soot_mat))
    room_shell_meshes.append(make_box("firebox_floor", (0.70, 0.04, 0.98), (-4.08, 0.18, -0.55), soot_mat))
    room_shell_meshes.append(make_box("firebox_top", (0.70, 0.06, 0.98), (-4.08, 0.93, -0.55), soot_mat))

    mantel_top_y = 1.30
    room_shell_meshes.append(make_box("mantel_shelf", (0.38, 0.12, 2.18), (-3.66, mantel_top_y - 0.06, -0.55), walnut_mat))
    room_shell_meshes.append(make_box("mantel_corbel_n", (0.28, 0.14, 0.14), (-3.68, mantel_top_y - 0.18, -1.26), dark_trim_mat))
    room_shell_meshes.append(make_box("mantel_corbel_s", (0.28, 0.14, 0.14), (-3.68, mantel_top_y - 0.18, 0.16), dark_trim_mat))

    # Firebox logs, grate & ember glow (shadow casters only — live GLSL fire stays in Three.js!)
    fb_x, fb_y, fb_z = -4.06, 0.20, -0.55
    for gz in (-0.74, -0.36):
        make_box(f"grate_bar_{gz:.2f}", (0.36, 0.032, 0.032), (fb_x + 0.02, fb_y + 0.05, gz), iron_mat)
        make_box(f"grate_post_{gz:.2f}", (0.032, 0.14, 0.032), (fb_x + 0.20, fb_y + 0.07, gz), iron_mat)
    make_box("grate_cross", (0.032, 0.028, 0.44), (fb_x + 0.18, fb_y + 0.07, fb_z), iron_mat)
    for i, (dx, dy, dz, rx, ry, rz) in enumerate([
        (0.0, 0.075, -0.06, 0.0, 1.38, 0.10), (0.02, 0.075, 0.08, 0.0, 1.72, -0.08),
        (0.0, 0.145, -0.01, 0.16, 0.92, 0.24), (0.03, 0.155, 0.02, -0.14, 2.24, 0.22),
        (-0.04, 0.195, -0.02, 0.10, 1.56, 0.32),
    ]):
        make_cylinder(f"fb_log_caster_{i}", 0.052, 0.058, 0.56, 8, (fb_x + dx, fb_y + dy, fb_z + dz), char_log_mat, rot_euler_xyz=(rx, math.pi / 2 + rz, ry))
    make_cylinder("ember_bed_caster", 0.34, 0.34, 0.03, 18, (fb_x + 0.02, fb_y + 0.02, fb_z), ember_mat)

    # Stacked firewood cradle shadow caster beside hearth
    fw_grp = bpy.data.objects.new("firewood_cradle_caster", None)
    bpy.context.scene.collection.objects.link(fw_grp)
    fw_grp.location = y_up_pos(-4.04, 0.0, -1.86)
    fw_grp.rotation_euler = Euler((0.0, 0.0, 0.08), "XYZ")
    make_box("fw_base", (0.36, 0.024, 0.56), (0, 0.02, 0), iron_mat, fw_grp)
    for bz in (-0.28, 0.28):
        make_box(f"fw_post_{bz:.2f}", (0.36, 0.34, 0.024), (0, 0.19, bz), iron_mat, fw_grp)
        make_box(f"fw_cap_{bz:.2f}", (0.38, 0.028, 0.04), (0, 0.36, bz), iron_mat, fw_grp)
    for i, (lx, ly, lz, sc) in enumerate([
        (-0.12, 0.09, 0.0, 1.0), (0.0, 0.09, 0.01, 0.92), (0.12, 0.09, -0.01, 0.96),
        (-0.07, 0.21, 0.01, 0.94), (0.08, 0.21, -0.01, 0.90), (0.0, 0.32, 0.0, 0.88),
        (-0.22, 0.09, 0.02, 0.84), (0.21, 0.09, -0.02, 0.88),
    ]):
        make_cylinder(f"fw_log_{i}", 0.064 * sc, 0.072 * sc, 0.44 * sc, 7, (lz, ly, lx), log_bark_mat, fw_grp, rot_euler_xyz=(0.0, math.pi / 2, i * 0.1))

    # ── 2. FURNITURE & PROPS AS CYCLES SHADOW CASTERS (keep crisp Three.js PBR!) ──
    sofa_h, _, _ = import_glb_fit_height(MODELS_DIR / "sofa_03.glb", "sofa_caster", 0.88)
    sofa_h.location = y_up_pos(-0.92, 0.012, -0.55)
    sofa_h.rotation_euler = Euler((0.0, 0.0, -math.pi / 2), "XYZ")

    chair_h, _, _ = import_glb_fit_height(MODELS_DIR / "mid_century_lounge_chair.glb", "armchair_caster", 0.84)
    chair_h.location = y_up_pos(-2.68, 0.012, 1.05)
    chair_h.rotation_euler = Euler((0.0, 0.0, 2.48), "XYZ")

    ct_h, ct_m, _ = import_glb_fit_height(MODELS_DIR / "coffee_table_round_01.glb", "coffee_table_caster", 0.45)
    ct_h.location = y_up_pos(-2.18, 0.012, -0.55)
    bpy.context.view_layer.update()
    ct_mn, ct_mx = world_bbox(ct_m)
    ct_top_y, ct_cx, ct_cz = ct_mx.z, 0.5 * (ct_mn.x + ct_mx.x), -0.5 * (ct_mn.y + ct_mx.y)
    make_cylinder("coffee_candle_jar_caster", 0.042, 0.046, 0.088, 14, (ct_cx - 0.14, ct_top_y + 0.044, ct_cz - 0.10), jar_mat)
    make_cylinder("coffee_candle_flame_caster", 0.002, 0.009, 0.028, 8, (ct_cx - 0.14, ct_top_y + 0.104, ct_cz - 0.10), flame_mat)
    make_box("coffee_book_caster", (0.32, 0.012, 0.22), (ct_cx + 0.14, ct_top_y + 0.008, ct_cz + 0.14), ct_book_mat, rot_y_three=-0.82)
    make_box("coffee_pages_caster", (0.29, 0.010, 0.20), (ct_cx + 0.14, ct_top_y + 0.016, ct_cz + 0.14), cream_mat, rot_y_three=-0.82)

    cab_h, cab_m, _ = import_glb_fit_height(MODELS_DIR / "vintage_cabinet_01.glb", "cabinet_caster", 0.82)
    cab_h.location = y_up_pos(-4.10, 0.0, 1.68)
    cab_h.rotation_euler = Euler((0.0, 0.0, math.pi / 2), "XYZ")
    bpy.context.view_layer.update()
    _, cab_mx = world_bbox(cab_m)
    cab_top_y = cab_mx.z

    # Interactive 3D Brass Phonograph shadow caster on walnut cabinet
    ph_grp = bpy.data.objects.new("phonograph_caster", None)
    bpy.context.scene.collection.objects.link(ph_grp)
    ph_grp.location = y_up_pos(-4.04, cab_top_y - 0.015, 1.68)
    ph_grp.rotation_euler = Euler((0.0, 0.0, math.pi * 0.42), "XYZ")
    make_box("phono_plinth", (0.34, 0.13, 0.34), (0, 0.065, 0), walnut_mat, ph_grp)
    make_cylinder("phono_neck", 0.025, 0.03, 0.16, 12, (-0.06, 0.17, -0.02), brass_mat, ph_grp)
    make_cylinder("phono_horn", 0.21, 0.032, 0.34, 16, (-0.04, 0.30, -0.03), brass_mat, ph_grp, rot_euler_xyz=(0.55, 0.35, 0.0))

    # Central chandelier, mantel props, corkboard & wall frame casters
    if (MODELS_DIR / "Chandelier_01.glb").exists():
        ch_h, _, _ = import_glb_fit_height(MODELS_DIR / "Chandelier_01.glb", "chandelier_caster", 0.72, center_y=True)
        ch_h.location = y_up_pos(0.0, 3.05, -0.20)
    if (MODELS_DIR / "brass_candleholders.glb").exists():
        mc_h, _, _ = import_glb_fit_height(MODELS_DIR / "brass_candleholders.glb", "mantel_candles_caster", 0.24)
        mc_h.location = y_up_pos(-3.66, mantel_top_y - 0.004, -1.04)
        mc_h.rotation_euler = Euler((0.0, 0.0, math.pi / 2 + 0.14), "XYZ")
    if (MODELS_DIR / "vintage_oil_lamp.glb").exists():
        ol_h, _, _ = import_glb_fit_height(MODELS_DIR / "vintage_oil_lamp.glb", "oil_lamp_caster", 0.30)
        ol_h.location = y_up_pos(-3.66, mantel_top_y - 0.004, 0.14)
    make_box("mantel_art_caster", (0.04, 0.42, 0.54), (-3.72, mantel_top_y + 0.22, -0.34), walnut_mat)
    make_box("pinboard_caster", (0.06, 1.18, 1.94), (-4.51, 1.88, 1.68), walnut_mat)
    for fx in (-2.16, -0.72, 0.72, 2.16):
        make_box(f"craft_frame_caster_{fx:.1f}", (1.30, 0.96, 0.06), (fx, 2.08, -3.84), walnut_mat)
    for gx in (-2.85, -2.08, -1.32, -0.56):
        make_box(f"gallery_frame_caster_{gx:.1f}", (0.86, 0.68, 0.06), (gx, 1.88, 3.78), walnut_mat)

    # Desk + chair silhouette casters (so East half of cabin casts realistic shadows too)
    make_box("desk_caster", (0.90, 0.78, 1.72), (3.72, 0.39, 0.30), walnut_mat)
    if (MODELS_DIR / "dining_chair_02.glb").exists():
        dc_h, _, _ = import_glb_fit_height(MODELS_DIR / "dining_chair_02.glb", "study_chair_caster", 0.96)
        dc_h.location = y_up_pos(2.94, 0.0, -0.78)
        dc_h.rotation_euler = Euler((0.0, 0.0, 1.05), "XYZ")

    # ── 3. Balanced 4-Point Lighting Rig ────────────────────────────────────
    build_lighting(
        scene,
        room_center=y_up_pos(0.0, 1.55, 0.0),
        fireplace_pos=y_up_pos(-4.06, 0.20, -0.55),
        chandelier_pos=y_up_pos(0.0, 3.05, -0.20),
        window_pos=y_up_pos(4.25, 1.85, 0.30),
    )

    # ── 4. Camera Matching Three.js `05 Hearth` (t=0.68, fov=52.5° vertical) ─
    cam_data = bpy.data.cameras.new("HearthCamera_05")
    cam_data.lens_unit = "FOV"
    cam_data.sensor_fit = "VERTICAL"
    cam_data.angle = math.radians(52.5)
    cam_data.clip_start = 0.05
    cam_data.clip_end = 100.0
    cam_obj = bpy.data.objects.new("HearthCamera_05", cam_data)
    bpy.context.scene.collection.objects.link(cam_obj)
    cam_pos = y_up_pos(0.26, 1.49, 1.81)
    cam_tgt = y_up_pos(-2.76, 1.02, -0.31)
    cam_obj.location = cam_pos
    cam_obj.rotation_euler = (cam_tgt - cam_pos).normalized().to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    # Render 1440x900 Cycles preview BEFORE baking (clean unmodified UV0 PBRs!)
    scene.render.resolution_x = 1440
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.render.filepath = str(PREVIEW_PNG)
    log_step("Starting 1440x900 Cycles preview render (BEFORE baking)")
    t_ren0 = time.perf_counter()
    bpy.ops.render.render(write_still=True)
    t_ren = time.perf_counter() - t_ren0
    log_step(f"Preview render complete in {t_ren:.2f}s -> {PREVIEW_PNG.name}")

    # ── 5. Bake Pure 2K Lightmap (UV1, color=False) -> PNG -> WebP ──────────
    clear_selection()
    for obj in room_shell_meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = room_shell_meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    t_bake, enc = bake_pure_lightmap(scene, room_shell_meshes)

    # ── 6. Export room_shell_uv1.glb (Draco, UV0+UV1) & Save Packed .blend ──
    glb_kb = export_room_shell_glb(room_shell_meshes)
    try:
        bpy.ops.file.pack_all()
    except Exception:
        pass
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    log_step(f"Saved packed blend -> {BLEND_PATH.name}")

    report = {
        "blender_version": bpy.app.version_string,
        "device": dev_info,
        "samples": SAMPLES,
        "lightmap_res": LIGHTMAP_RES,
        "room_shell_meshes": len(room_shell_meshes),
        "timings_sec": {
            "preview_render": round(t_ren, 2),
            "bake_lightmap": round(t_bake, 2),
            "total": round(time.perf_counter() - t_start, 2),
        },
        "outputs": {
            "preview_kb": round(PREVIEW_PNG.stat().st_size / 1024, 1),
            "lightmap_png_kb": round(LIGHTMAP_PNG.stat().st_size / 1024, 1),
            "lightmap_webp_kb": round(LIGHTMAP_WEBP.stat().st_size / 1024, 1),
            "room_shell_glb_kb": round(glb_kb, 1),
            "blend_kb": round(BLEND_PATH.stat().st_size / 1024, 1),
            "webp_encoder": enc,
        },
    }
    REPORT_JSON.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        (OUTPUT_DIR / "room_lightmap_error.log").write_text(traceback.format_exc(), encoding="utf-8")
        raise
