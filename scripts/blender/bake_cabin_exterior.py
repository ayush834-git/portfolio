"""
Blender 4.x / 5.x Cycles Pure UV1 Lightmap Baker for Cabin Exterior Shell (Phase 3B)
- Exact 1:1 Three.js Y-up local coordinates relative to `cabin-root`
  (Three.js (x, y, z) -> Blender (x, -z, y); glTF export_yup=True maps back 1:1!)
- Real 3D bevelled clapboard siding with true front door & window cutout openings
- Individual bevelled porch deck boards, bevelled steps, bevelled window/door trim,
  layered roof shingle courses, stone plinth/piers/chimney, and dark-metal gutter & downspout
- Preserves tileable UV0 (TEXCOORD_0) and bakes non-overlapping UV1 (TEXCOORD_1)
- Bakes Night-mood DIFFUSE (direct + indirect, color=False) at 2048x2048, 128 samples + OIDN
  -> public/textures/baked_cabin_ext_2k.webp
- Exports uncompressed blender/cabin_shell_raw.glb (then compressed to Meshopt via gltf-transform)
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
from mathutils import Euler, Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parents[2]
PUBLIC_DIR = REPO_ROOT / "public"
TEXTURES_DIR = PUBLIC_DIR / "textures"
OUTPUT_DIR = REPO_ROOT / "blender"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

RAW_GLB = OUTPUT_DIR / "cabin_shell_raw.glb"
LIGHTMAP_PNG = OUTPUT_DIR / "baked_cabin_ext_2k.png"
LIGHTMAP_WEBP = OUTPUT_DIR / "baked_cabin_ext_2k.webp"
PUBLIC_LIGHTMAP_WEBP = TEXTURES_DIR / "baked_cabin_ext_2k.webp"
BLEND_PATH = OUTPUT_DIR / "cabin_ext_v1.blend"
REPORT_JSON = OUTPUT_DIR / "cabin_ext_report.json"
PROGRESS_LOG = OUTPUT_DIR / "cabin_ext_progress.log"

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


def t2b(x: float, y: float, z: float) -> Vector:
    """Three.js Y-up (x, y, z) -> Blender Z-up (x, -z, y)."""
    return Vector((x, -z, y))


def hex_to_linear(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip("#")
    srgb = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb)  # type: ignore[return-value]


def clear_sel() -> None:
    for o in bpy.context.view_layer.objects:
        o.select_set(False)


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
    scene.cycles.glossy_bounces = 1
    scene.cycles.transparent_max_bounces = 2
    scene.cycles.sample_clamp_indirect = 8.0
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    return info


def make_mat(name: str, hex_col: str, rough: float = 0.85, metal: float = 0.0) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        r, g, b = hex_to_linear(hex_col)
        bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = metal
    return mat


def apply_box_uv_bm(bm: bmesh.types.BMesh, uv_scale: tuple[float, float] = (0.5, 0.5)) -> None:
    uv_layer = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")
    sx, sy = uv_scale
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (co.x * sx, co.y * sy)
            elif ax >= ay:
                loop[uv_layer].uv = (co.y * sx, co.z * sy)
            else:
                loop[uv_layer].uv = (co.x * sx, co.z * sy)


def add_box(
    name: str,
    size_t: tuple[float, float, float],
    pos_t: tuple[float, float, float],
    mat: bpy.types.Material,
    rot_t: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    uv_scale: tuple[float, float] = (0.55, 0.55),
) -> bpy.types.Object:
    sx, sy, sz = size_t
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sz, sy), verts=bm.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel,
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    bm.normal_update()
    apply_box_uv_bm(bm, uv_scale)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    obj.data.materials.append(mat)
    obj.location = t2b(*pos_t)
    # Convert Three.js XYZ small rotations cleanly to Blender Z-up
    rx, ry, rz = rot_t
    obj.rotation_euler = Euler((rx, -rz, ry), "XYZ")
    bpy.context.scene.collection.objects.link(obj)
    return obj


def add_cyl(
    name: str,
    r1: float,
    r2: float,
    length: float,
    segs: int,
    pos_t: tuple[float, float, float],
    mat: bpy.types.Material,
    rot_t: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=length)
    bm.normal_update()
    apply_box_uv_bm(bm, (1.0, 0.5))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    obj.data.materials.append(mat)
    obj.location = t2b(*pos_t)
    rx, ry, rz = rot_t
    obj.rotation_euler = Euler((rx, -rz, ry), "XYZ")
    bpy.context.scene.collection.objects.link(obj)
    return obj


def add_triangle_prism(
    name: str,
    half_w: float,
    height: float,
    depth: float,
    y_base: float,
    z_center: float,
    mat: bpy.types.Material,
    uv_scale: tuple[float, float] = (0.45, 0.45),
) -> bpy.types.Object:
    """Solid triangular gable prism facing +/-Z in Three.js space."""
    bm = bmesh.new()
    hd = depth * 0.5
    v0 = bm.verts.new((-half_w, -hd, -0.04))
    v1 = bm.verts.new((half_w, -hd, -0.04))
    v2 = bm.verts.new((0.0, -hd, height))
    v3 = bm.verts.new((-half_w, hd, -0.04))
    v4 = bm.verts.new((half_w, hd, -0.04))
    v5 = bm.verts.new((0.0, hd, height))
    bm.faces.new((v0, v1, v2))
    bm.faces.new((v4, v3, v5))
    bm.faces.new((v0, v3, v4, v1))
    bm.faces.new((v1, v4, v5, v2))
    bm.faces.new((v2, v5, v3, v0))
    bm.normal_update()
    apply_box_uv_bm(bm, uv_scale)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    obj.data.materials.append(mat)
    obj.location = t2b(0.0, y_base, z_center)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def build_clapboard_wall_with_openings(
    name: str,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_plane: float,
    normal_sign: float,
    openings: list[tuple[float, float, float, float]],
    mat: bpy.types.Material,
    courses: int = 19,
    rot_axis_y: bool = False,
) -> bpy.types.Object:
    """
    Builds a solid backing wall plus real 3D overlapped horizontal bevelled clapboard siding
    clipped cleanly around rectangular cutout openings: (u_min, u_max, y_min, y_max).
    When rot_axis_y is True, u runs along Z and z_plane is the fixed X coordinate.
    """
    bm = bmesh.new()
    course_h = (y1 - y0) / courses
    board_t = 0.026
    thick_back = 0.09

    def add_seg_box(u_a: float, u_b: float, v_a: float, v_b: float, off_in: float, off_out: float, tilt_out: float = 0.0) -> None:
        if u_b - u_a < 0.01 or v_b - v_a < 0.01:
            return
        # Map (u, v, n_off) -> Blender Z-up
        def pt(u: float, v: float, noff: float) -> Vector:
            p_n = z_plane + normal_sign * noff
            if not rot_axis_y:
                return t2b(u, v, p_n)
            return t2b(p_n, v, u)

        # Slightly tilted clapboard bottom lip sticks out further (real siding shadow line!)
        vs = [
            bm.verts.new(pt(u_a, v_a, off_in)),
            bm.verts.new(pt(u_b, v_a, off_in)),
            bm.verts.new(pt(u_b, v_b, off_in)),
            bm.verts.new(pt(u_a, v_b, off_in)),
            bm.verts.new(pt(u_a, v_a, off_out + tilt_out)),
            bm.verts.new(pt(u_b, v_a, off_out + tilt_out)),
            bm.verts.new(pt(u_b, v_b, off_out)),
            bm.verts.new(pt(u_a, v_b, off_out)),
        ]
        # Consistent outward winding
        bm.faces.new((vs[4], vs[5], vs[6], vs[7]))
        bm.faces.new((vs[1], vs[0], vs[3], vs[2]))
        bm.faces.new((vs[0], vs[1], vs[5], vs[4]))
        bm.faces.new((vs[2], vs[3], vs[7], vs[6]))
        bm.faces.new((vs[0], vs[4], vs[7], vs[3]))
        bm.faces.new((vs[1], vs[2], vs[6], vs[5]))

    def subtract_openings(u_min: float, u_max: float, v_min: float, v_max: float) -> list[tuple[float, float]]:
        segs = [(u_min, u_max)]
        for oa, ob, va, vb in openings:
            if v_max <= va or v_min >= vb:
                continue
            nxt = []
            for sa, sb in segs:
                if ob <= sa or oa >= sb:
                    nxt.append((sa, sb))
                else:
                    if sa < oa:
                        nxt.append((sa, oa))
                    if ob < sb:
                        nxt.append((ob, sb))
            segs = nxt
        return segs

    for i in range(courses):
        va = y0 + i * course_h
        vb = va + course_h * 1.04
        segs = subtract_openings(x0, x1, va, vb)
        for sa, sb in segs:
            # Structural backing + angled clapboard plank face
            add_seg_box(sa, sb, va, va + course_h, -thick_back, 0.0, 0.0)
            add_seg_box(sa, sb, va, vb, -0.004, 0.008, board_t)

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.normal_update()
    apply_box_uv_bm(bm, (0.55, 0.55))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    obj.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def build_bevelled_window_frame(
    name: str,
    x: float,
    y: float,
    z: float,
    rot_y_t: float,
    width: float,
    height: float,
    mat: bpy.types.Material,
    out_list: list[bpy.types.Object],
) -> None:
    """Bevelled textured window casing, sloped sill, drip cap & cross mullions (0.008 m bevels)."""
    t = 0.095
    d = 0.165
    z_c = 0.092
    bev = 0.008
    parts = [
        (f"{name}_top", (width + t * 2 + 0.04, t, d + 0.02), (0, height / 2 + t / 2, z_c + 0.01), (0, 0, 0)),
        (f"{name}_cap", (width + t * 2 + 0.09, 0.036, d + 0.055), (0, height / 2 + t + 0.012, z_c + 0.025), (0, 0, 0)),
        (f"{name}_sill", (width + t * 2.8, t * 1.15, d + 0.09), (0, -height / 2 - t / 2, z_c + 0.045), (0.07, 0, 0)),
        (f"{name}_left", (t, height, d), (-width / 2 - t / 2, 0, z_c), (0, 0, 0)),
        (f"{name}_right", (t, height, d), (width / 2 + t / 2, 0, z_c), (0, 0, 0)),
        (f"{name}_mv", (0.05, height, 0.045), (0, 0, 0.145), (0, 0, 0)),
        (f"{name}_mh", (width, 0.056, 0.045), (0, 0, 0.145), (0, 0, 0)),
    ]
    cos_y = math.cos(rot_y_t)
    sin_y = math.sin(rot_y_t)
    for pn, sz, (lx, ly, lz), (lrx, lry, lrz) in parts:
        wx = x + lx * cos_y + lz * sin_y
        wy = y + ly
        wz = z - lx * sin_y + lz * cos_y
        out_list.append(add_box(pn, sz, (wx, wy, wz), mat, rot_t=(lrx, rot_y_t + lry, lrz), bevel=bev, uv_scale=(1.1, 1.1)))


def build_cabin_exterior() -> tuple[list[bpy.types.Object], list[bpy.types.Object]]:
    mat_clap = make_mat("ext_clapboard", "#8a684b", rough=0.86)
    mat_deck = make_mat("ext_deck_planks", "#7d5e43", rough=0.82)
    mat_trim = make_mat("ext_timber_trim", "#583d29", rough=0.78)
    mat_win = make_mat("ext_window_trim", "#3d2b1f", rough=0.68)
    mat_roof = make_mat("ext_shingles", "#3b3530", rough=0.90)
    mat_stone = make_mat("ext_stone", "#6d6861", rough=0.92)
    mat_iron = make_mat("ext_iron", "#202326", rough=0.45, metal=0.82)

    export_objs: list[bpy.types.Object] = []
    blockers: list[bpy.types.Object] = []

    plinth_h = 0.62
    deck_y = 0.68
    body_w = 6.60
    body_d = 5.40
    wall_h = 2.95
    ridge_extra = 2.35
    body_z = -1.0
    front_z = body_z + body_d * 0.5   # +1.70
    rear_z = body_z - body_d * 0.5    # -3.70
    porch_d = 2.50
    porch_z_c = front_z + porch_d * 0.5  # +2.95
    truss_z = porch_z_c + porch_d * 0.5 - 0.22  # +3.98

    # 1. Foundation plinth + porch stone piers + chimney breast
    export_objs.append(add_box("foundation_plinth", (body_w + 0.28, plinth_h + 0.30, body_d + 0.22), (0, plinth_h * 0.5 - 0.15, body_z), mat_stone, bevel=0.012, uv_scale=(0.5, 0.5)))
    for px in (-3.15, -1.05, 1.05, 3.15):
        export_objs.append(add_box(f"porch_pier_{px:.2f}", (0.46, plinth_h + 0.25, 0.46), (px, plinth_h * 0.5 - 0.14, porch_z_c + porch_d * 0.5 - 0.28), mat_stone, bevel=0.01, uv_scale=(0.75, 0.75)))

    chimney_h = wall_h + ridge_extra + 2.10
    export_objs.append(add_box("chimney_breast", (1.02, chimney_h, 1.12), (body_w * 0.5 - 0.15, deck_y + (wall_h + ridge_extra + 1.25) * 0.5, body_z - 0.9), mat_stone, bevel=0.015, uv_scale=(0.45, 0.45)))
    export_objs.append(add_box("chimney_shoulder", (1.16, 2.25, 1.28), (body_w * 0.5 - 0.15, deck_y + 1.10, body_z - 0.9), mat_stone, bevel=0.015, uv_scale=(0.45, 0.45)))
    export_objs.append(add_box("chimney_cap", (1.22, 0.18, 1.32), (body_w * 0.5 - 0.15, deck_y + wall_h + ridge_extra + 1.66, body_z - 0.9), mat_stone, bevel=0.01, uv_scale=(0.6, 0.6)))
    export_objs.append(add_cyl("chimney_flue", 0.24, 0.20, 0.42, 12, (body_w * 0.5 - 0.15, deck_y + wall_h + ridge_extra + 1.92, body_z - 0.9), mat_iron))
    # Weathered dark-metal rain cap above flue on 4 iron corner struts
    cap_x, cap_z = body_w * 0.5 - 0.15, body_z - 0.9
    cap_y = deck_y + wall_h + ridge_extra + 2.28
    for sx in (-0.22, 0.22):
        for sz in (-0.22, 0.22):
            export_objs.append(add_box(f"chimney_strut_{sx:.2f}_{sz:.2f}", (0.032, 0.28, 0.032), (cap_x + sx, cap_y - 0.12, cap_z + sz), mat_iron))
    export_objs.append(add_cyl("chimney_rain_cap", 0.46, 0.06, 0.16, 4, (cap_x, cap_y + 0.08, cap_z), mat_iron, rot_t=(0, math.pi * 0.25, 0)))

    # 1b. Left-side Asymmetric Lean-To Woodshed Wing (X in [-5.15, -3.30], Z in [-2.80, +0.90])
    shed_x0, shed_x1 = -5.15, -3.30
    shed_z0, shed_z1 = -2.80, 0.90
    shed_w = shed_x1 - shed_x0          # 1.85m
    shed_d = shed_z1 - shed_z0          # 3.70m
    shed_zc = (shed_z0 + shed_z1) * 0.5 # -0.95
    shed_y_hi, shed_y_lo = 3.15, 2.15
    shed_slope = math.atan2(shed_y_hi - shed_y_lo, shed_w)
    shed_len = (shed_w + 0.34) / math.cos(shed_slope)
    shed_mid_x = (shed_x0 + shed_x1) * 0.5 - 0.11
    shed_mid_y = (shed_y_hi + shed_y_lo) * 0.5 + 0.02

    # Base skids & floor planks
    export_objs.append(add_box("shed_floor", (shed_w, 0.10, shed_d), ((shed_x0 + shed_x1) * 0.5, 0.24, shed_zc), mat_deck, bevel=0.008, uv_scale=(0.6, 0.6)))
    for sz in (shed_z0 + 0.16, shed_zc, shed_z1 - 0.16):
        export_objs.append(add_box(f"shed_pier_{sz:.2f}", (0.34, 0.44, 0.34), (shed_x0 + 0.14, 0.02, sz), mat_stone, bevel=0.01))
        export_objs.append(add_box(f"shed_post_{sz:.2f}", (0.18, 2.02, 0.18), (shed_x0 + 0.14, 1.24, sz), mat_trim, bevel=0.01))
        # Knee braces from outer posts to beam & rafter
        export_objs.append(add_box(f"shed_brace_x_{sz:.2f}", (0.10, 0.68, 0.12), (shed_x0 + 0.38, 1.98, sz), mat_trim, rot_t=(0, 0, -0.78), bevel=0.005))
        if sz < shed_zc + 0.5:
            export_objs.append(add_box(f"shed_brace_zr_{sz:.2f}", (0.12, 0.64, 0.10), (shed_x0 + 0.14, 1.92, sz + 0.26), mat_trim, rot_t=(0.76, 0, 0), bevel=0.005))
        if sz > shed_zc - 0.5:
            export_objs.append(add_box(f"shed_brace_zl_{sz:.2f}", (0.12, 0.64, 0.10), (shed_x0 + 0.14, 1.92, sz - 0.26), mat_trim, rot_t=(-0.76, 0, 0), bevel=0.005))
        # Sloped roof rafters
        export_objs.append(add_box(f"shed_rafter_{sz:.2f}", (shed_len - 0.06, 0.12, 0.10), (shed_mid_x, shed_mid_y - 0.08, sz), mat_trim, rot_t=(0, 0, shed_slope)))

    # Outer header beam, rear slatted wind-break wall, and overhanging shingle lean-to roof
    export_objs.append(add_box("shed_beam", (0.18, 0.18, shed_d + 0.12), (shed_x0 + 0.14, shed_y_lo + 0.02, shed_zc), mat_trim, bevel=0.008))
    for i in range(9):
        py = 0.42 + i * 0.24
        export_objs.append(add_box(f"shed_rear_slat_{i}", (shed_w - 0.04, 0.19, 0.045), ((shed_x0 + shed_x1) * 0.5, py, shed_z0 + 0.06), mat_clap, bevel=0.004))
    export_objs.append(add_box("shed_roof_slab", (shed_len, 0.11, shed_d + 0.44), (shed_mid_x, shed_mid_y + 0.04, shed_zc), mat_roof, rot_t=(0, 0, shed_slope), uv_scale=(0.55, 0.55)))
    export_objs.append(add_box("shed_roof_fascia", (0.09, 0.20, shed_d + 0.46), (shed_x0 - 0.26, shed_y_lo - 0.08, shed_zc), mat_trim, bevel=0.006))

    # Stacked split firewood tucked tightly underneath lean-to wing
    mat_firewood = make_mat("ext_deck_planks_fw", "#876342", rough=0.88)
    for row in range(6):
        cnt = 13 - (row % 2)
        for j in range(cnt):
            lz = shed_z0 + 0.34 + j * 0.25 + (row % 2) * 0.11
            ly = 0.39 + row * 0.19
            export_objs.append(add_cyl(f"shed_log_{row}_{j}", 0.088 + (j % 3) * 0.008, 0.082, 0.62, 7, (-4.12 + ((row + j) % 3 - 1) * 0.05, ly, lz), mat_deck, rot_t=(0, 0, math.pi * 0.5)))

    # 2. Clapboard exterior walls with TRUE cutouts on front door & windows
    front_openings = [
        (-1.07, -0.03, 0.74, 2.82),  # Front door opening (center -0.55, 1.04 x 2.08)
        (-2.61, -1.49, 1.47, 2.85),  # Front-left window (-2.05, 2.16, 1.12 x 1.38)
        (0.89, 2.21, 1.47, 2.85),    # Front-right window (1.55, 2.16, 1.32 x 1.38)
    ]
    export_objs.append(build_clapboard_wall_with_openings("wall_front", -3.30, 3.30, deck_y, deck_y + wall_h, front_z, 1.0, front_openings, mat_clap, courses=20))
    export_objs.append(build_clapboard_wall_with_openings("wall_rear", -3.30, 3.30, deck_y, deck_y + wall_h, rear_z, -1.0, [], mat_clap, courses=20))
    export_objs.append(build_clapboard_wall_with_openings("wall_right", rear_z, front_z, deck_y, deck_y + wall_h, 3.30, 1.0, [], mat_clap, courses=20, rot_axis_y=True))
    export_objs.append(build_clapboard_wall_with_openings("wall_left", rear_z, front_z, deck_y, deck_y + wall_h, -3.30, -1.0, [], mat_clap, courses=20, rot_axis_y=True))

    # Corner timber pilasters
    for sx in (-1, 1):
        for sz in (-1, 1):
            export_objs.append(add_box(f"pilaster_{sx}_{sz}", (0.18, wall_h + 0.08, 0.18), (sx * (body_w * 0.5 - 0.02), deck_y + wall_h * 0.5, body_z + sz * (body_d * 0.5 - 0.02)), mat_trim, bevel=0.008))

    # Gable triangles (front porch attic, front body, rear body)
    export_objs.append(add_triangle_prism("gable_front", body_w * 0.5 + 0.02, ridge_extra + 0.02, 0.14, deck_y + wall_h, front_z - 0.07, mat_clap))
    export_objs.append(add_triangle_prism("gable_rear", body_w * 0.5 + 0.02, ridge_extra + 0.02, 0.14, deck_y + wall_h, rear_z + 0.07, mat_clap))
    export_objs.append(add_triangle_prism("gable_porch_attic", body_w * 0.5 + 0.04, ridge_extra + 0.04, 0.14, deck_y + wall_h, truss_z - 0.17, mat_clap))

    # 3. Bevelled door jambs & 5 bevelled textured window casings (0.008 m bevels)
    door_w, door_h = 1.04, 2.08
    export_objs.append(add_box("door_jamb_top", (door_w + 0.22, 0.12, 0.16), (-0.55, deck_y + door_h + 0.10, front_z + 0.05), mat_win, bevel=0.008, uv_scale=(1.0, 1.0)))
    export_objs.append(add_box("door_jamb_l", (0.11, door_h + 0.08, 0.16), (-0.55 - door_w * 0.5 - 0.055, deck_y + door_h * 0.5 + 0.05, front_z + 0.05), mat_win, bevel=0.008, uv_scale=(1.0, 1.0)))
    export_objs.append(add_box("door_jamb_r", (0.11, door_h + 0.08, 0.16), (-0.55 + door_w * 0.5 + 0.055, deck_y + door_h * 0.5 + 0.05, front_z + 0.05), mat_win, bevel=0.008, uv_scale=(1.0, 1.0)))

    build_bevelled_window_frame("win_fl", -2.05, deck_y + 1.48, front_z, 0.0, 1.12, 1.38, mat_win, export_objs)
    build_bevelled_window_frame("win_fr", 1.55, deck_y + 1.48, front_z, 0.0, 1.32, 1.38, mat_win, export_objs)
    build_bevelled_window_frame("win_r", body_w * 0.5, deck_y + 1.50, body_z + 0.95, math.pi * 0.5, 1.72, 1.26, mat_win, export_objs)
    build_bevelled_window_frame("win_l", -body_w * 0.5, deck_y + 1.50, body_z + 0.40, -math.pi * 0.5, 1.20, 1.15, mat_win, export_objs)
    build_bevelled_window_frame("win_bk", -1.10, deck_y + 1.55, rear_z, math.pi, 1.35, 1.15, mat_win, export_objs)

    # 4. Porch deck with 16 individual bevelled plank boards (Z in [1.58, 4.32], w = 7.06)
    num_planks = 16
    deck_d = 2.74
    plank_pitch = deck_d / num_planks
    for i in range(num_planks):
        pz = 1.58 + (i + 0.5) * plank_pitch
        export_objs.append(add_box(f"deck_plank_{i}", (body_w + 0.46, 0.055, plank_pitch - 0.009), (0, deck_y + 0.042, pz), mat_deck, bevel=0.005, uv_scale=(0.6, 0.6)))
    export_objs.append(add_box("deck_subframe", (body_w + 0.44, 0.11, deck_d - 0.04), (0, deck_y - 0.035, porch_z_c), mat_trim))
    export_objs.append(add_box("porch_rim_fascia", (body_w + 0.50, 0.16, deck_d + 0.02), (0, deck_y - 0.13, porch_z_c), mat_trim, bevel=0.006))

    # 3 bevelled front steps + rustic stone masonry cheek-walls flanking both sides
    for s in range(3):
        export_objs.append(add_box(f"step_{s}", (2.25 + s * 0.10, 0.16, 0.38), (-0.55, deck_y - 0.15 - s * 0.19, 4.48 + s * 0.34), mat_deck, bevel=0.008, uv_scale=(0.65, 0.65)))
    for side_name, cx in (("l", -1.86), ("r", 0.76)):
        export_objs.append(add_box(f"cheek_wall_hi_{side_name}", (0.34, 0.98, 0.64), (cx, 0.34, 4.54), mat_stone, bevel=0.014, uv_scale=(0.65, 0.65)))
        export_objs.append(add_box(f"cheek_cap_hi_{side_name}", (0.42, 0.11, 0.72), (cx, 0.86, 4.54), mat_stone, bevel=0.012, uv_scale=(0.65, 0.65)))
        export_objs.append(add_box(f"cheek_wall_lo_{side_name}", (0.36, 0.66, 0.62), (cx, 0.18, 5.14), mat_stone, bevel=0.014, uv_scale=(0.65, 0.65)))
        export_objs.append(add_box(f"cheek_cap_lo_{side_name}", (0.44, 0.10, 0.70), (cx, 0.53, 5.14), mat_stone, bevel=0.012, uv_scale=(0.65, 0.65)))

    # Porch ceiling soffit, king-post truss, chamfered posts, knee braces & railings
    export_objs.append(add_box("porch_soffit", (body_w + 0.22, 0.14, porch_d + 0.20), (0, deck_y + wall_h - 0.04, porch_z_c - 0.08), mat_trim))
    export_objs.append(add_box("tie_beam", (body_w + 0.45, 0.24, 0.24), (0, deck_y + wall_h + 0.05, truss_z), mat_trim, bevel=0.008))
    export_objs.append(add_box("king_post", (0.22, ridge_extra - 0.18, 0.22), (0, deck_y + wall_h + ridge_extra * 0.48, truss_z), mat_trim, bevel=0.008))
    for side in (-1, 1):
        export_objs.append(add_box(f"truss_strut_{side}", (0.16, 1.58, 0.18), (side * 0.72, deck_y + wall_h + 0.65, truss_z), mat_trim, rot_t=(0, 0, -side * 0.82), bevel=0.006))

    for px in (-3.15, 0.65, 3.15):
        export_objs.append(add_box(f"porch_post_{px:.2f}", (0.24, wall_h + 0.08, 0.24), (px, deck_y + wall_h * 0.5 + 0.02, truss_z), mat_trim, bevel=0.014))
        # Bolder angled timber knee-braces at all porch posts (front + side return!)
        if px < 2.5:
            export_objs.append(add_box(f"brace_r_{px:.2f}", (0.14, 0.98, 0.16), (px + 0.34, deck_y + wall_h - 0.28, truss_z), mat_trim, rot_t=(0, 0, -math.pi * 0.25), bevel=0.008))
        if px > -2.5:
            export_objs.append(add_box(f"brace_l_{px:.2f}", (0.14, 0.98, 0.16), (px - 0.34, deck_y + wall_h - 0.28, truss_z), mat_trim, rot_t=(0, 0, math.pi * 0.25), bevel=0.008))
        if abs(px) > 2.5:
            export_objs.append(add_box(f"brace_side_{px:.2f}", (0.16, 0.94, 0.14), (px, deck_y + wall_h - 0.28, truss_z - 0.34), mat_trim, rot_t=(-math.pi * 0.25, 0, 0), bevel=0.008))

    def add_railing(rn: str, x1: float, z1: float, x2: float, z2: float) -> None:
        dx, dz = x2 - x1, z2 - z1
        length = math.hypot(dx, dz)
        ang = -math.atan2(dz, dx)
        cx, cz = (x1 + x2) * 0.5, (z1 + z2) * 0.5
        export_objs.append(add_box(f"{rn}_top", (length, 0.09, 0.12), (cx, deck_y + 0.88, cz), mat_trim, rot_t=(0, ang, 0), bevel=0.006))
        export_objs.append(add_box(f"{rn}_bot", (length, 0.07, 0.09), (cx, deck_y + 0.18, cz), mat_trim, rot_t=(0, ang, 0), bevel=0.004))
        cnt = max(2, int(math.floor(length / 0.22)))
        for i in range(1, cnt):
            u = i / cnt
            bx = x1 + dx * u
            bz = z1 + dz * u
            export_objs.append(add_box(f"{rn}_bal_{i}", (0.048, 0.68, 0.048), (bx, deck_y + 0.53, bz), mat_trim, rot_t=(0, ang, 0), bevel=0.004))

    add_railing("rail_fr", 0.65, truss_z, 3.15, truss_z)
    add_railing("rail_fl", -3.15, truss_z, -1.72, truss_z)
    add_railing("rail_sl", -3.15, front_z, -3.15, truss_z)
    add_railing("rail_sr", 3.15, front_z, 3.15, truss_z)

    # 5. Pitched shingle roof (35.46°, ridge 5.98) with layered shingle course relief + fascia + rafters
    roof_start_z = rear_z - 0.55  # -4.25
    roof_end_z = porch_z_c + porch_d * 0.5 + 0.62  # +4.82
    roof_len_z = roof_end_z - roof_start_z  # 9.07
    roof_mid_z = (roof_start_z + roof_end_z) * 0.5  # 0.285
    half_span_x = body_w * 0.5 + 0.72  # 4.02
    roof_slope = math.atan2(ridge_extra, body_w * 0.5)  # 35.46°
    slope_len = half_span_x / math.cos(roof_slope)  # 4.935

    courses_r = 7
    cw = slope_len / courses_r
    for side in (-1, 1):
        # Base watertight roof slab
        export_objs.append(add_box(f"roof_base_{side}", (slope_len, 0.14, roof_len_z), (side * math.cos(roof_slope) * slope_len * 0.5, deck_y + wall_h + ridge_extra - math.sin(roof_slope) * slope_len * 0.5 + 0.08, roof_mid_z), mat_roof, rot_t=(0, 0, -side * roof_slope), uv_scale=(0.55, 0.55)))
        # Layered shingle course strips for physical overhang silhouette
        for ci in range(courses_r):
            dist = (ci + 0.5) * cw
            sx_c = side * math.cos(roof_slope) * dist
            sy_c = deck_y + wall_h + ridge_extra - math.sin(roof_slope) * dist + 0.165
            export_objs.append(add_box(f"roof_course_{side}_{ci}", (cw * 1.08, 0.032, roof_len_z + 0.02), (sx_c, sy_c, roof_mid_z), mat_roof, rot_t=(0, 0, -side * roof_slope), uv_scale=(0.55, 0.55)))
        # Front & rear dark fascia trim boards
        for fn, fz in (("front", roof_end_z - 0.03), ("rear", roof_start_z + 0.03)):
            export_objs.append(add_box(f"fascia_{side}_{fn}", (slope_len + 0.08, 0.28, 0.11), (side * math.cos(roof_slope) * slope_len * 0.5, deck_y + wall_h + ridge_extra - math.sin(roof_slope) * slope_len * 0.5 + 0.06, fz), mat_trim, rot_t=(0, 0, -side * roof_slope), bevel=0.008))

    export_objs.append(add_box("ridge_cap", (0.34, 0.28, roof_len_z + 0.14), (0, deck_y + wall_h + ridge_extra + 0.16, roof_mid_z), mat_trim, bevel=0.01))

    # Exposed porch ceiling rafters
    for i in range(6):
        rz = front_z + 0.25 + i * 0.52
        for side in (-1, 1):
            rlen = slope_len - 0.15
            export_objs.append(add_box(f"rafter_{i}_{side}", (rlen, 0.12, 0.10), (side * math.cos(roof_slope) * rlen * 0.5, deck_y + wall_h + ridge_extra - math.sin(roof_slope) * rlen * 0.5 - 0.02, rz), mat_trim, rot_t=(0, 0, -side * roof_slope)))

    # 6. Weathered dark-metal gutter & downspout pipe on right front corner (x=+3.36, z=+1.66)
    eave_y = deck_y + wall_h + ridge_extra - math.sin(roof_slope) * slope_len + 0.02
    export_objs.append(add_box("gutter_right", (0.14, 0.11, roof_len_z + 0.06), (half_span_x + 0.02, eave_y, roof_mid_z), mat_iron, bevel=0.006))
    export_objs.append(add_cyl("downspout_vert", 0.048, 0.048, 3.12, 12, (3.36, 1.62, 1.66), mat_iron))
    export_objs.append(add_cyl("downspout_elbow_top", 0.052, 0.048, 0.72, 10, (3.69, 3.16, 1.66), mat_iron, rot_t=(0, 0, math.pi * 0.44)))
    export_objs.append(add_cyl("downspout_splash", 0.05, 0.05, 0.28, 10, (3.44, 0.12, 1.76), mat_iron, rot_t=(0.95, 0, -0.4)))
    for sy in (0.75, 1.85, 2.85):
        export_objs.append(add_box(f"downspout_strap_{sy:.2f}", (0.12, 0.04, 0.12), (3.35, sy, 1.66), mat_iron))

    # 7. Ground bounce blocker (excluded from export!)
    blockers.append(add_box("ground_blocker", (28.0, 0.1, 28.0), (0, -0.05, 2.0), make_mat("ground_bounce", "#25211c", rough=0.95)))

    return export_objs, blockers


def setup_night_lights() -> None:
    world = bpy.data.worlds.new("NightExterior")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        r, g, b = hex_to_linear("#0d1a2e")
        bg.inputs["Color"].default_value = (r, g, b, 1.0)
        bg.inputs["Strength"].default_value = 0.35

    def add_point(name: str, pos_t: tuple[float, float, float], energy: float, hex_c: str, radius: float = 0.16) -> None:
        ld = bpy.data.lights.new(name=name, type="POINT")
        ld.energy = energy
        ld.color = hex_to_linear(hex_c)
        ld.shadow_soft_size = radius
        o = bpy.data.objects.new(name=name, object_data=ld)
        o.location = t2b(*pos_t)
        bpy.context.scene.collection.objects.link(o)

    def add_area(name: str, pos_t: tuple[float, float, float], energy: float, hex_c: str, sx: float, sy: float, aim_t: tuple[float, float, float]) -> None:
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.energy = energy
        ld.color = hex_to_linear(hex_c)
        ld.shape = "RECTANGLE"
        ld.size = sx
        ld.size_y = sy
        o = bpy.data.objects.new(name=name, object_data=ld)
        p = t2b(*pos_t)
        o.location = p
        o.rotation_euler = (t2b(*aim_t) - p).normalized().to_track_quat("-Z", "Y").to_euler()
        bpy.context.scene.collection.objects.link(o)

    # Warm 2500K hanging porch lantern emitter
    add_point("porch_lantern", (0.18, 2.91, 2.85), 95.0, "#ff9944", radius=0.14)
    # Warm 2600K soft interior area lights recessed behind front-left & front-right windows
    add_area("win_spill_fl", (-2.05, 2.16, 1.52), 85.0, "#ffa048", 1.05, 1.25, (-2.05, 1.78, 3.60))
    add_area("win_spill_fr", (1.55, 2.16, 1.52), 95.0, "#ffa048", 1.22, 1.25, (1.55, 1.78, 3.60))
    # Subtle warm doorway spill from slightly ajar door opening
    add_area("door_spill", (-0.55, 1.78, 1.48), 55.0, "#ff9a42", 0.90, 1.90, (-0.30, 1.35, 3.80))
    # Subtle warm 2200K campfire bounce from right clearing
    add_point("campfire_bounce", (3.2, 0.75, 5.4), 70.0, "#ff7830", radius=0.45)


def bake_and_export(scene: bpy.types.Scene, export_objs: list[bpy.types.Object]) -> dict:
    # Join into ONE clean static shell object per material preserved via material slots
    t0 = time.perf_counter()
    clear_sel()
    for o in export_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = export_objs[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = "CabinExteriorShell"

    # Keep UV0 ("UVMap") intact; create non-overlapping BakeUV ("UV1")
    mesh = joined.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    else:
        mesh.uv_layers[0].name = "UVMap"
    bake_uv = mesh.uv_layers.get("BakeUV") or mesh.uv_layers.new(name="BakeUV")
    mesh.uv_layers.active = bake_uv
    bake_uv.active_render = True

    log_step(f"Unwrapping non-overlapping BakeUV across {len(mesh.polygons)} polygons (island_margin=0.008)")
    clear_sel()
    joined.select_set(True)
    bpy.context.view_layer.objects.active = joined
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

    bake_img = bpy.data.images.new("BakedCabinExt2K", width=LIGHTMAP_RES, height=LIGHTMAP_RES, alpha=False, float_buffer=True)
    for slot in joined.material_slots:
        m = slot.material
        if not m:
            continue
        m.use_nodes = True
        nt = m.node_tree
        for n in nt.nodes:
            n.select = False
        tgt = nt.nodes.get("BakeTarget") or nt.nodes.new("ShaderNodeTexImage")
        tgt.name = "BakeTarget"
        tgt.image = bake_img
        tgt.select = True
        nt.nodes.active = tgt

    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    scene.render.bake.margin = 10
    scene.render.bake.margin_type = "EXTEND"
    scene.render.bake.use_clear = True

    log_step(f"Baking 2048x2048 DIFFUSE pure lightmap (samples={SAMPLES}, device={scene.cycles.device})")
    bpy.ops.object.bake(type="DIFFUSE", margin=10, margin_type="EXTEND", use_clear=True, uv_layer="BakeUV")
    t_bake = time.perf_counter() - t0
    log_step(f"Bake finished in {t_bake:.2f}s")

    # Save Standard sRGB PNG -> libwebp q=88 -> public/textures/baked_cabin_ext_2k.webp
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    bake_img.save_render(str(LIGHTMAP_PNG), scene=scene)

    ff = shutil.which("ffmpeg")
    if not ff:
        matches = list((Path.home() / "AppData/Local/Microsoft/WinGet/Packages").glob("**/ffmpeg.exe"))
        if matches:
            ff = str(matches[0])
    if ff:
        subprocess.run(
            [ff, "-y", "-i", str(LIGHTMAP_PNG), "-c:v", "libwebp", "-quality", "88", "-compression_level", "6", str(LIGHTMAP_WEBP)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        shutil.copy2(LIGHTMAP_WEBP, PUBLIC_LIGHTMAP_WEBP)
        log_step(f"Encoded {PUBLIC_LIGHTMAP_WEBP.name} ({PUBLIC_LIGHTMAP_WEBP.stat().st_size / 1024:.1f} KB)")

    # Export clean uncompressed glTF with UVMap -> TEXCOORD_0 & BakeUV -> TEXCOORD_1
    mesh.uv_layers["UVMap"].active = True
    mesh.uv_layers["UVMap"].active_render = True
    for slot in joined.material_slots:
        m = slot.material
        if m and m.use_nodes:
            tgt = m.node_tree.nodes.get("BakeTarget")
            if tgt:
                m.node_tree.nodes.remove(tgt)

    clear_sel()
    joined.select_set(True)
    bpy.context.view_layer.objects.active = joined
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
        export_lights=False,
        export_cameras=False,
        export_animations=False,
    )
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    log_step(f"Exported {RAW_GLB.name} ({RAW_GLB.stat().st_size / 1024:.1f} KB) and {BLEND_PATH.name}")
    return {
        "bake_sec": round(t_bake, 2),
        "raw_glb_kb": round(RAW_GLB.stat().st_size / 1024, 1),
        "lightmap_webp_kb": round(LIGHTMAP_WEBP.stat().st_size / 1024, 1) if LIGHTMAP_WEBP.exists() else 0,
        "polys": len(mesh.polygons),
    }


def main() -> None:
    if PROGRESS_LOG.exists():
        PROGRESS_LOG.unlink()
    log_step("Starting headless Blender Cycles cabin exterior bake")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    dev_info = setup_cycles(scene)
    log_step(f"Cycles device: {dev_info}")
    export_objs, _blockers = build_cabin_exterior()
    setup_night_lights()
    stats = bake_and_export(scene, export_objs)
    REPORT_JSON.write_text(json.dumps({"blender_version": bpy.app.version_string, "device": dev_info, **stats}, indent=2), encoding="utf-8")
    log_step("Done.")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        (OUTPUT_DIR / "cabin_ext_error.log").write_text(traceback.format_exc(), encoding="utf-8")
        raise
