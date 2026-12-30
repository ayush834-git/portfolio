"""
Cabin Portfolio v43 — Full Interior Cycles Multi-Bounce GI Lightmap Baker
- Reconstructs exact 1:1 static interior shell matching src/scene/world/interior.ts
- Places Cycles shadow/bounce blocker proxy boxes (excluded from exported GLB) at exact
  v42/v43 positions for Craft Wall frames, Gallery frames, skills-corkboard, hero_desk,
  hero_lounge, sofa, coffee table, phonograph cabinet, credenza, plants, and firewood.
- Physically motivated lighting rig (NO flat uniform fill):
    * Fireplace 2100K area light + subtle mantel graze
    * 04 Desk twin emerald banker lamps (2700K down pools + subtle emerald upper bounce + corkboard graze)
    * 05 Hearth lounge side-table lamp (2600K) + phonograph cabinet warm accent
    * 03 Craft Wall credenza lamp + 4 tight 2900K museum picture-light bars
    * 06 Gallery 4 tight focused 2850K museum picture-light bars above gallery-01..04
    * Cool 6500K window moonlight spill through East desk & NE craft windows
    * Restrained central chandelier key + upward beam bounce
- Bakes 2048x2048 pure DIFFUSE (direct+indirect, color=False) to UV1 (`BakeUV`),
  exports UNCOMPRESSED blender/cabin_interior_raw.glb (UV0 + UV1 + 9 shell_* materials),
  encodes public/textures/baked_cabin_int_2k.webp (<= 450 KB target).
  Compress afterwards with:
    npx gltf-transform meshopt blender/cabin_interior_raw.glb public/models/cabin_interior_uv1.glb --level high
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

REPO_ROOT = Path(__file__).resolve().parents[2]
PUBLIC_DIR = REPO_ROOT / "public"
TEXTURES_DIR = PUBLIC_DIR / "textures"
OUTPUT_DIR = REPO_ROOT / "blender"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

RAW_GLB = OUTPUT_DIR / "cabin_interior_raw.glb"
LIGHTMAP_PNG = OUTPUT_DIR / "baked_cabin_int_2k.png"
LIGHTMAP_WEBP = OUTPUT_DIR / "baked_cabin_int_2k.webp"
PUBLIC_LIGHTMAP_WEBP = TEXTURES_DIR / "baked_cabin_int_2k.webp"
BLEND_PATH = OUTPUT_DIR / "cabin_interior_gi_v43.blend"
REPORT_JSON = OUTPUT_DIR / "cabin_interior_gi_report.json"
PROGRESS_LOG = OUTPUT_DIR / "cabin_interior_gi_progress.log"

SAMPLES = 128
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


def y_up_pos(x: float, y: float, z: float) -> Vector:
    return Vector((x, -z, y))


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

    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    return info


def add_area_light(
    name: str,
    location: Vector,
    energy: float,
    color: tuple[float, float, float],
    size_x: float,
    size_y: float | None = None,
    rotation_deg: tuple[float, float, float] | None = None,
    aim_at: Vector | None = None,
    spread_deg: float = 110.0,
) -> bpy.types.Object:
    ld = bpy.data.lights.new(name=name, type="AREA")
    ld.energy = energy
    ld.color = color
    ld.shape = "RECTANGLE" if size_y else "DISK"
    ld.size = size_x
    if size_y:
        ld.size_y = size_y
    if hasattr(ld, "spread"):
        ld.spread = math.radians(spread_deg)
    obj = bpy.data.objects.new(name=name, object_data=ld)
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
    radius: float = 0.22,
) -> bpy.types.Object:
    ld = bpy.data.lights.new(name=name, type="POINT")
    ld.energy = energy
    ld.color = color
    ld.shadow_soft_size = radius
    obj = bpy.data.objects.new(name=name, object_data=ld)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = location
    return obj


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
    roughness: float = 0.80,
    metallic: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF") or mat.node_tree.nodes.new("ShaderNodeBsdfPrincipled")
    r, g, b = hex_to_linear_rgb(hex_color)
    set_bsdf_input(bsdf, ["Base Color"], (r, g, b, 1.0))
    set_bsdf_input(bsdf, ["Roughness"], roughness)
    set_bsdf_input(bsdf, ["Metallic"], metallic)
    return mat


def make_textured_pbr_mat(
    name: str,
    tint_hex: str,
    folder: Path,
    roughness_fallback: float = 0.85,
    normal_strength: float = 1.0,
    uv_scale: tuple[float, float] = (1.0, 1.0),
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out_node = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])

    uv_node = nt.nodes.new("ShaderNodeUVMap")
    uv_node.name = "Pinned_UV0"
    uv_node.uv_map = "UVMap"
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    nt.links.new(uv_node.outputs["UV"], mapping.inputs["Vector"])

    tr, tg, tb = hex_to_linear_rgb(tint_hex)
    diff_img = load_image_cached(folder / "diffuse.webp", "sRGB")
    if diff_img:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = diff_img
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs[7].default_value = (tr, tg, tb, 1.0)
        nt.links.new(tex.outputs["Color"], mix.inputs[6])
        nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    else:
        set_bsdf_input(bsdf, ["Base Color"], (tr, tg, tb, 1.0))

    arm_img = load_image_cached(folder / "arm.webp", "Non-Color")
    if arm_img:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = arm_img
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    else:
        set_bsdf_input(bsdf, ["Roughness"], roughness_fallback)

    nor_img = load_image_cached(folder / "nor_gl.webp", "Non-Color")
    if nor_img:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = nor_img
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.uv_map = "UVMap"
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
    rot_euler_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=r_bot,
        radius2=r_top,
        depth=height,
    )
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


def ensure_uv1_and_bake_nodes(target_meshes: list[bpy.types.Object], bake_img: bpy.types.Image) -> list[bpy.types.Material]:
    clear_selection()
    used_mats: dict[bpy.types.Material, str] = {}

    for obj in target_meshes:
        if obj.type != "MESH":
            continue
        if obj.data.users > 1:
            obj.data = obj.data.copy()
        mesh = obj.data
        if len(mesh.uv_layers) == 0:
            mesh.uv_layers.new(name="UVMap")
        else:
            mesh.uv_layers[0].name = "UVMap"

        bake_uv = mesh.uv_layers.get("BakeUV") or mesh.uv_layers.new(name="BakeUV")
        mesh.uv_layers.active = bake_uv
        bake_uv.active_render = True

        for slot in obj.material_slots:
            mat = slot.material
            if not mat:
                continue
            mat.use_nodes = True
            if mat not in used_mats:
                used_mats[mat] = "UVMap"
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

    bpy.context.view_layer.objects.active = target_meshes[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(
        angle_limit=1.15,
        island_margin=0.008,
        area_weight=0.0,
        correct_aspect=True,
        scale_to_bounds=False,
    )
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="SCALED", margin=0.004)
    bpy.ops.object.mode_set(mode="OBJECT")
    return list(used_mats.keys())


def convert_png_to_webp(png_path: Path, webp_path: Path, quality: int = 86) -> int:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        winget_ff = Path.home() / "AppData/Local/Microsoft/WinGet/Packages"
        matches = list(winget_ff.glob("**/ffmpeg.exe"))
        if matches:
            ffmpeg = str(matches[0])
    if not ffmpeg:
        raise RuntimeError("ffmpeg not found for WebP encoding")
    subprocess.run(
        [ffmpeg, "-y", "-i", str(png_path), "-c:v", "libwebp", "-quality", str(quality), "-compression_level", "6", str(webp_path)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return webp_path.stat().st_size


def build_physically_motivated_lighting(scene: bpy.types.Scene) -> None:
    world = bpy.data.worlds.new("CabinNightWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        # Cool dark slate-indigo night exterior bounce (zero flat brown fill!)
        bg.inputs[0].default_value = (0.08, 0.11, 0.18, 1.0)
        bg.inputs[1].default_value = 0.06

    # 1. Fireplace 2100K area light + warm mantel arch graze
    add_area_light(
        "Fireplace_Core_2100K",
        y_up_pos(-3.98, 0.56, -0.55),
        energy=175.0,
        color=(1.0, 0.44, 0.14),
        size_x=0.72,
        size_y=0.58,
        aim_at=y_up_pos(-1.45, 0.46, -0.55),
        spread_deg=108.0,
    )
    add_area_light(
        "Fireplace_Mantel_Graze",
        y_up_pos(-3.68, 0.72, -0.55),
        energy=36.0,
        color=(1.0, 0.50, 0.18),
        size_x=0.65,
        size_y=0.22,
        aim_at=y_up_pos(-3.82, 1.48, -0.55),
        spread_deg=110.0,
    )

    # 2. 04 Desk twin emerald banker lamps (2700K down pools + subtle emerald upper bounce + corkboard graze)
    for label, lz in (("Desk_Lamp_N", 0.02), ("Desk_Lamp_S", 0.56)):
        add_area_light(
            label,
            y_up_pos(3.74, 1.08, lz),
            energy=44.0,
            color=(1.0, 0.76, 0.44),
            size_x=0.24,
            size_y=0.14,
            aim_at=y_up_pos(3.78, 0.78, lz),
            spread_deg=78.0,
        )
    add_area_light(
        "Desk_Emerald_Bounce",
        y_up_pos(3.76, 1.24, 0.30),
        energy=18.0,
        color=(0.28, 0.88, 0.50),
        size_x=0.45,
        rotation_deg=(180.0, 0.0, 0.0),
        spread_deg=122.0,
    )
    add_area_light(
        "Corkboard_Graze",
        y_up_pos(4.02, 1.56, -1.52),
        energy=28.0,
        color=(1.0, 0.72, 0.42),
        size_x=0.58,
        size_y=0.18,
        aim_at=y_up_pos(4.50, 1.38, -1.52),
        spread_deg=74.0,
    )

    # 3. 05 Hearth lounge side-table lamp (2600K) + West phonograph warm accent
    add_point_light(
        "Lounge_Lamp_2600K",
        y_up_pos(-2.68, 1.28, 1.56),
        energy=72.0,
        color=(1.0, 0.68, 0.36),
        radius=0.26,
    )
    add_point_light(
        "Phonograph_Pin_Warm",
        y_up_pos(-3.90, 1.32, 1.68),
        energy=30.0,
        color=(1.0, 0.66, 0.34),
        radius=0.22,
    )

    # 4. Mantel candle accents
    add_point_light("Mantel_Candles_L", y_up_pos(-3.52, 1.56, -1.04), energy=14.0, color=(1.0, 0.68, 0.34), radius=0.12)
    add_point_light("Mantel_OilLamp_R", y_up_pos(-3.56, 1.54, 0.14), energy=16.0, color=(1.0, 0.64, 0.30), radius=0.12)

    # 5. Restrained central chandelier key + upward timber-rafter kiss (relief without flat wash)
    add_point_light(
        "Chandelier_Key",
        y_up_pos(0.0, 2.86, -0.20),
        energy=62.0,
        color=(1.0, 0.78, 0.54),
        radius=0.38,
    )
    add_area_light(
        "Chandelier_Rafter_Bounce",
        y_up_pos(0.0, 3.16, -0.20),
        energy=38.0,
        color=(1.0, 0.76, 0.50),
        size_x=1.25,
        rotation_deg=(180.0, 0.0, 0.0),
        spread_deg=135.0,
    )

    # 6. 03 Craft Wall credenza lamp + 4 tight warm 2900K museum picture-light bars
    add_point_light(
        "Credenza_Lamp",
        y_up_pos(1.62, 0.96, -3.50),
        energy=44.0,
        color=(1.0, 0.68, 0.36),
        radius=0.16,
    )
    for idx, fx in enumerate((-2.16, -0.72, 0.72, 2.16), start=1):
        add_area_light(
            f"Craft_PicLight_{idx}",
            y_up_pos(fx, 2.58, -3.66),
            energy=36.0,
            color=(1.0, 0.84, 0.64),
            size_x=0.48,
            size_y=0.08,
            aim_at=y_up_pos(fx, 2.02, -3.84),
            spread_deg=68.0,
        )

    # 7. 06 Gallery: 4 tight focused warm 2850K museum picture-light bars above gallery-01..04
    gallery_lights = [
        ("Gallery_PicLight_1", -3.52, 1.88),
        ("Gallery_PicLight_2", -2.28, 1.94),
        ("Gallery_PicLight_3", -1.04, 1.88),
        ("Gallery_PicLight_4", 0.14, 1.90),
    ]
    for name, gx, gy in gallery_lights:
        add_area_light(
            name,
            y_up_pos(gx, gy + 0.58, 3.58),
            energy=48.0,
            color=(1.0, 0.82, 0.60),
            size_x=0.44,
            size_y=0.07,
            aim_at=y_up_pos(gx, gy, 3.78),
            spread_deg=58.0,
        )

    # 8. Cool 6500K window moonlight spill through East desk & NE craft windows
    add_area_light(
        "Moon_East_Window",
        y_up_pos(5.05, 1.82, 0.30),
        energy=54.0,
        color=(0.42, 0.60, 0.96),
        size_x=2.1,
        size_y=1.6,
        aim_at=y_up_pos(2.40, 0.82, 0.18),
        spread_deg=76.0,
    )
    add_area_light(
        "Moon_NE_Window",
        y_up_pos(3.70, 1.78, -4.35),
        energy=30.0,
        color=(0.42, 0.60, 0.96),
        size_x=1.0,
        size_y=1.4,
        aim_at=y_up_pos(2.60, 0.88, -2.20),
        spread_deg=74.0,
    )


def main() -> None:
    t_start = time.perf_counter()
    if PROGRESS_LOG.exists():
        PROGRESS_LOG.unlink()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    dev_info = setup_cycles(scene)
    log_step(f"Cycles initialized: {dev_info['mode']} selected={dev_info['selected']} samples={SAMPLES}")

    # Shared PBR Materials matching interior.ts exact shell_* names
    floor_mat = make_textured_pbr_mat("floor_planks", "#967a62", TEXTURES_DIR / "weathered_brown_planks", roughness_fallback=0.68, normal_strength=1.0)
    wall_mat = make_textured_pbr_mat("wall_planks", "#a08368", TEXTURES_DIR / "weathered_brown_planks", roughness_fallback=0.90, normal_strength=1.08)
    beam_mat = make_textured_pbr_mat("timber_beams", "#735b49", TEXTURES_DIR / "knotted_pine_bark", roughness_fallback=0.92, normal_strength=1.15)
    stone_mat = make_textured_pbr_mat("stone_hearth", "#ffffff", TEXTURES_DIR / "rock_wall_02", roughness_fallback=0.95, normal_strength=1.35)
    rug_mat = make_textured_pbr_mat("hearth_rug", "#ffffff", TEXTURES_DIR / "hearth_rug", roughness_fallback=0.95, normal_strength=0.85)
    dark_trim_mat = make_simple_mat("dark_trim", "#1d1612", roughness=0.78, metallic=0.05)
    wainscot_mat = make_simple_mat("wainscot", "#2b2019", roughness=0.84, metallic=0.02)
    walnut_mat = make_simple_mat("walnut", "#2c1e15", roughness=0.66, metallic=0.08)
    soot_mat = make_simple_mat("soot", "#110d0a", roughness=0.98)
    blocker_mat = make_simple_mat("proxy_blocker", "#2b231d", roughness=0.88)
    leather_blk_mat = make_simple_mat("proxy_leather", "#181513", roughness=0.58)

    # ── 1. STATIC ROOM SHELL (receives UV1 + exported to cabin_interior_uv1.glb) ──
    shell: list[bpy.types.Object] = []
    room_w, room_d, wall_h, ridge_h = 9.2, 7.8, 3.1, 4.35
    roof_rise = ridge_h - wall_h
    half_w = room_w / 2.0 + 0.14
    slope_angle = math.atan2(roof_rise, room_w / 2.0)
    slope_len = half_w / math.cos(slope_angle)

    shell.append(make_plane_xz("cabin_floor", room_w, room_d, (0.0, 0.0, 0.0), floor_mat, uv_repeat=(4.5, 3.8)))
    shell.append(make_plane_xz("hearth_rug", 3.85, 3.40, (-2.08, 0.012, -0.45), rug_mat, uv_repeat=(1.0, 1.0)))

    shell.append(make_box("wall_west", (0.14, wall_h, room_d), (-room_w / 2, wall_h / 2, 0.0), wall_mat, uv_scale=(3.2, 1.8)))
    shell.append(make_box("wall_south", (room_w, wall_h, 0.14), (0.0, wall_h / 2, room_d / 2), wall_mat, uv_scale=(3.2, 1.8)))
    shell.append(make_box("wall_north_main", (7.75, wall_h, 0.14), (-0.725, wall_h / 2, -room_d / 2), wall_mat, uv_scale=(3.2, 1.8)))
    shell.append(make_box("wall_north_east", (0.35, wall_h, 0.14), (4.425, wall_h / 2, -room_d / 2), wall_mat, uv_scale=(3.2, 1.8)))
    shell.append(make_box("wall_north_sill", (1.1, 0.9, 0.14), (3.7, 0.45, -room_d / 2), wall_mat, uv_scale=(3.2, 1.8)))
    shell.append(make_box("wall_north_lintel", (1.1, 0.55, 0.14), (3.7, 2.825, -room_d / 2), wall_mat, uv_scale=(3.2, 1.8)))
    shell.append(make_box("wall_east_n", (0.14, wall_h, 3.05), (room_w / 2, wall_h / 2, -2.375), wall_mat, uv_scale=(3.2, 1.8)))
    shell.append(make_box("wall_east_s", (0.14, wall_h, 2.45), (room_w / 2, wall_h / 2, 2.675), wall_mat, uv_scale=(3.2, 1.8)))
    shell.append(make_box("wall_east_sill", (0.14, 0.85, 2.3), (room_w / 2, 0.425, 0.3), wall_mat, uv_scale=(3.2, 1.8)))
    shell.append(make_box("wall_east_lintel", (0.14, 0.4, 2.3), (room_w / 2, 2.9, 0.3), wall_mat, uv_scale=(3.2, 1.8)))

    for side in (-1, 1):
        shell.append(
            make_box(
                f"roof_slab_{side}",
                (slope_len, 0.12, room_d + 0.18),
                (side * math.cos(slope_angle) * (slope_len / 2), ridge_h - math.sin(slope_angle) * (slope_len / 2) + 0.05, 0.0),
                wall_mat,
                rot_z_three=-side * slope_angle,
                uv_scale=(3.2, 1.8),
            )
        )
    shell.append(make_gable_tri("gable_north", room_w, wall_h, ridge_h, -room_d / 2 + 0.05, wall_mat, face_north=True))
    shell.append(make_gable_tri("gable_south", room_w, wall_h, ridge_h, room_d / 2 - 0.05, wall_mat, face_north=False))

    shell.append(make_box("ridge_beam", (0.22, 0.24, room_d + 0.08), (0.0, ridge_h - 0.1, 0.0), beam_mat, uv_scale=(1.5, 3.5)))
    for tz in (-3.1, -1.55, 0.0, 1.55, 3.1):
        shell.append(make_box(f"tie_beam_{tz:.2f}", (room_w - 0.08, 0.18, 0.18), (0.0, 3.06, tz), beam_mat, uv_scale=(1.5, 3.5)))
        shell.append(make_box(f"king_post_{tz:.2f}", (0.16, roof_rise - 0.08, 0.16), (0.0, 3.06 + roof_rise / 2, tz), beam_mat, uv_scale=(1.5, 3.5)))
        for side in (-1, 1):
            r_len = slope_len - 0.08
            shell.append(
                make_box(
                    f"rafter_{tz:.2f}_{side}",
                    (r_len, 0.15, 0.15),
                    (side * math.cos(slope_angle) * (r_len / 2), ridge_h - math.sin(slope_angle) * (r_len / 2) - 0.06, tz),
                    beam_mat,
                    rot_z_three=-side * slope_angle,
                    uv_scale=(1.5, 3.5),
                )
            )

    def add_wainscot(x: float, z: float, length: float, rot_y: float) -> None:
        grp = bpy.data.objects.new(f"wainscot_{x:.1f}_{z:.1f}", None)
        bpy.context.scene.collection.objects.link(grp)
        grp.location = y_up_pos(x, 0.0, z)
        grp.rotation_euler = Euler((0.0, 0.0, rot_y), "XYZ")
        shell.append(make_box(f"base_{x:.1f}_{z:.1f}", (length, 0.14, 0.055), (0, 0.07, 0), dark_trim_mat, grp))
        shell.append(make_box(f"panel_{x:.1f}_{z:.1f}", (length, 0.72, 0.032), (0, 0.5, -0.008), wainscot_mat, grp))
        shell.append(make_box(f"rail_{x:.1f}_{z:.1f}", (length, 0.055, 0.068), (0, 0.88, 0.006), walnut_mat, grp))

    add_wainscot(-0.75, -room_d / 2 + 0.065, 7.7, 0.0)
    add_wainscot(-room_w / 2 + 0.065, -2.72, 2.35, math.pi / 2)
    add_wainscot(-room_w / 2 + 0.065, 2.22, 3.35, math.pi / 2)
    add_wainscot(-1.4, room_d / 2 - 0.065, 6.4, math.pi)
    add_wainscot(room_w / 2 - 0.065, -2.38, 3.05, -math.pi / 2)
    add_wainscot(room_w / 2 - 0.065, 2.68, 2.45, -math.pi / 2)

    shell.append(make_box("hearth_slab", (1.30, 0.16, 2.34), (-3.91, 0.08, -0.55), stone_mat, uv_scale=(1.5, 2.5)))
    shell.append(make_box("hearth_lip", (1.34, 0.04, 2.38), (-3.90, 0.15, -0.55), stone_mat, uv_scale=(1.5, 2.5)))
    shell.append(make_box("chimney_back", (0.16, 0.88, 1.94), (-4.52, 0.58, -0.55), stone_mat, uv_scale=(1.5, 2.5)))
    shell.append(make_box("chimney_pier_n", (0.84, 0.88, 0.48), (-4.14, 0.58, -1.28), stone_mat, uv_scale=(1.5, 2.5)))
    shell.append(make_box("chimney_pier_s", (0.84, 0.88, 0.48), (-4.14, 0.58, 0.18), stone_mat, uv_scale=(1.5, 2.5)))
    shell.append(make_box("chimney_upper", (0.80, ridge_h - 1.0, 1.86), (-4.16, 1.0 + (ridge_h - 1.0) / 2, -0.55), stone_mat, uv_scale=(1.5, 2.5)))
    shell.append(make_stone_arch_extruded(stone_mat))

    shell.append(make_box("firebox_back", (0.05, 0.80, 0.98), (-4.42, 0.56, -0.55), soot_mat))
    shell.append(make_box("firebox_side_n", (0.70, 0.80, 0.05), (-4.08, 0.56, -1.03), soot_mat))
    shell.append(make_box("firebox_side_s", (0.70, 0.80, 0.05), (-4.08, 0.56, -0.07), soot_mat))
    shell.append(make_box("firebox_floor", (0.70, 0.04, 0.98), (-4.08, 0.18, -0.55), soot_mat))
    shell.append(make_box("firebox_top", (0.70, 0.06, 0.98), (-4.08, 0.93, -0.55), soot_mat))

    mantel_top_y = 1.30
    shell.append(make_box("mantel_shelf", (0.38, 0.12, 2.18), (-3.66, mantel_top_y - 0.06, -0.55), walnut_mat))
    shell.append(make_box("mantel_corbel_n", (0.28, 0.14, 0.14), (-3.68, mantel_top_y - 0.18, -1.26), dark_trim_mat))
    shell.append(make_box("mantel_corbel_s", (0.28, 0.14, 0.14), (-3.68, mantel_top_y - 0.18, 0.16), dark_trim_mat))

    # ── 2. CYCLES SHADOW / BOUNCE BLOCKER PROXIES (EXCLUDED FROM EXPORT!) ──
    # 03 Craft Wall frames
    for idx, fx in enumerate((-2.16, -0.72, 0.72, 2.16), start=1):
        make_box(f"blk_craft_frame_{idx}", (1.22, 0.90, 0.06), (fx, 2.08, -3.84), blocker_mat)

    # 06 Gallery frames (exact GALLERY_ITEMS sizes incl. frame margin)
    for idx, (gx, gy, gw, gh) in enumerate([
        (-3.52, 1.88, 0.61, 0.81),
        (-2.28, 1.94, 0.93, 0.72),
        (-1.04, 1.88, 0.61, 0.81),
        (0.14, 1.90, 0.61, 0.81),
    ], start=1):
        make_box(f"blk_gallery_frame_{idx}", (gw, gh, 0.06), (gx, gy, 3.78), blocker_mat)

    # East-wall skills corkboard & West-wall pinboard
    make_box("blk_skills_corkboard", (0.06, 0.82, 1.20), (4.505, 1.38, -1.52), blocker_mat)
    make_box("blk_west_pinboard", (0.06, 1.18, 1.94), (-4.51, 1.88, 1.68), blocker_mat)
    make_box("blk_mantel_art", (0.04, 0.42, 0.54), (-3.72, mantel_top_y + 0.22, -0.34), blocker_mat)

    # Credenza + stacked books beneath Craft Wall
    make_box("blk_credenza_top", (4.20, 0.62, 0.44), (0.0, 0.31, -3.52), blocker_mat)
    make_box("blk_cred_books_l", (0.34, 0.14, 0.26), (-1.42, 0.69, -3.50), blocker_mat)
    make_box("blk_cred_books_r", (0.34, 0.09, 0.25), (0.88, 0.665, -3.53), blocker_mat)

    # 04 Desk: hero roll-top desk + hutch + study chair
    make_box("blk_hero_desk_body", (0.84, 0.785, 1.62), (3.82, 0.3925, 0.30), blocker_mat)
    make_box("blk_hero_desk_hutch", (0.30, 0.54, 1.56), (4.06, 1.055, 0.30), blocker_mat)
    make_box("blk_hero_desk_chair", (0.54, 0.92, 0.54), (3.08, 0.46, 0.28), leather_blk_mat)

    # 05 Hearth: sofa, coffee table, hero_lounge + side table, phonograph cabinet + gramophone
    make_box("blk_sofa", (0.94, 0.86, 2.12), (-0.92, 0.442, -0.55), blocker_mat)
    make_cylinder("blk_coffee_table", 0.46, 0.46, 0.44, 18, (-2.18, 0.232, -0.55), blocker_mat)
    make_box("blk_hero_lounge_chair", (0.96, 0.90, 0.92), (-2.45, 0.462, 1.24), leather_blk_mat, rot_y_three=2.38)
    make_cylinder("blk_hero_lounge_sidetable", 0.26, 0.26, 0.60, 14, (-2.65, 0.312, 1.56), blocker_mat)
    make_box("blk_cabinet", (0.46, 0.82, 1.18), (-4.10, 0.41, 1.68), blocker_mat)
    make_box("blk_phonograph", (0.38, 0.24, 0.38), (-4.04, 0.94, 1.68), blocker_mat)

    # Corner potted plants & firewood cradle
    make_cylinder("blk_plant_desk", 0.22, 0.16, 0.88, 12, (4.02, 0.44, -1.62), blocker_mat)
    make_cylinder("blk_plant_gallery", 0.22, 0.16, 0.88, 12, (-4.04, 0.44, 3.16), blocker_mat)
    make_box("blk_firewood", (0.36, 0.38, 0.56), (-4.04, 0.19, -1.86), blocker_mat)

    # ── 3. Physically Motivated Lighting Rig ──
    build_physically_motivated_lighting(scene)

    # Clear parents & apply scale on shell meshes only
    clear_selection()
    for obj in shell:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = shell[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # ── 4. Unwrap UV1 & Bake 2K Pure GI Lightmap (single-pass joined proxy) ──
    t_bake0 = time.perf_counter()
    bake_img = bpy.data.images.new(
        name="BakedCabinInt2K",
        width=LIGHTMAP_RES,
        height=LIGHTMAP_RES,
        alpha=False,
        float_buffer=True,
    )
    ensure_uv1_and_bake_nodes(shell, bake_img)

    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    scene.render.bake.margin = 12
    scene.render.bake.margin_type = "EXTEND"
    scene.render.bake.use_clear = True

    proxies: list[bpy.types.Object] = []
    for obj in shell:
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
    proxy.name = "CabinIntBakeProxy"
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

    log_step(f"[Bake] Baking {LIGHTMAP_RES}x{LIGHTMAP_RES} DIFFUSE GI (direct+indirect, color=False) across {len(shell)} shell meshes...")
    bpy.ops.object.bake(type="DIFFUSE", margin=12, margin_type="EXTEND", use_clear=True, uv_layer="BakeUV")

    pm = proxy.data
    bpy.data.objects.remove(proxy, do_unlink=True)
    bpy.data.meshes.remove(pm, do_unlink=True)
    for obj in shell:
        obj.hide_render = False

    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    bake_img.save_render(str(LIGHTMAP_PNG), scene=scene)

    # Encode WebP (<= 450 KB target; drop quality gently if larger)
    quality = 88
    webp_bytes = convert_png_to_webp(LIGHTMAP_PNG, LIGHTMAP_WEBP, quality=quality)
    while webp_bytes > 450 * 1024 and quality >= 70:
        quality -= 4
        webp_bytes = convert_png_to_webp(LIGHTMAP_PNG, LIGHTMAP_WEBP, quality=quality)
    shutil.copy2(LIGHTMAP_WEBP, PUBLIC_LIGHTMAP_WEBP)
    t_bake = time.perf_counter() - t_bake0
    log_step(f"[Bake] Complete in {t_bake:.2f}s -> {PUBLIC_LIGHTMAP_WEBP.name} ({webp_bytes / 1024:.1f} KB, q={quality})")

    # ── 5. Export UNCOMPRESSED cabin_interior_raw.glb (UV0 + UV1 + 9 shell_* mats) ──
    clones: list[bpy.types.Object] = []
    temp_mats: dict[str, bpy.types.Material] = {}
    for obj in shell:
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
        filepath=str(RAW_GLB),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=False,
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

    raw_kb = RAW_GLB.stat().st_size / 1024.0
    log_step(f"[Export] Saved uncompressed raw GLB -> {RAW_GLB.name} ({raw_kb:.1f} KB, mats={sorted(temp_mats.keys())})")

    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    report = {
        "blender_version": bpy.app.version_string,
        "device": dev_info,
        "samples": SAMPLES,
        "lightmap_res": LIGHTMAP_RES,
        "shell_meshes": len(shell),
        "materials_exported": sorted(f"shell_{k}" for k in temp_mats.keys()),
        "bake_time_sec": round(t_bake, 2),
        "total_time_sec": round(time.perf_counter() - t_start, 2),
        "lightmap_png_kb": round(LIGHTMAP_PNG.stat().st_size / 1024, 1),
        "lightmap_webp_kb": round(webp_bytes / 1024, 1),
        "lightmap_webp_quality": quality,
        "raw_glb_kb": round(raw_kb, 1),
    }
    REPORT_JSON.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        (OUTPUT_DIR / "cabin_interior_gi_error.log").write_text(traceback.format_exc(), encoding="utf-8")
        raise
