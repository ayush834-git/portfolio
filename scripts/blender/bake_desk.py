"""
Blender 4.x / 5.x Cycles GPU Baking Pipeline for `04 Desk` (branch: v2-blender-baked).

Matches exact transforms, asset scales, procedural leather books, journal/resume shadow-caster
proxies, East cabin wall + window opening, and camera framing from:
  - src/scene/world/interior.ts
  - src/scene/cameraMath.ts (Stop 04 Desk dwell pose: t=0.54, fov=56 deg vertical)

Run via:
  blender --background --factory-startup --python scripts/blender/bake_desk.py
Or on Microsoft Store Blender WindowsApps install:
  Start-Process "$env:LOCALAPPDATA\Microsoft\WindowsApps\blender-launcher.exe" `
    -ArgumentList @('--background','--factory-startup','--python','scripts/blender/bake_desk.py') -Wait
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parents[2]
PUBLIC_DIR = REPO_ROOT / "public"
MODELS_DIR = PUBLIC_DIR / "models"
TEXTURES_DIR = PUBLIC_DIR / "textures"
OUT_DIR = REPO_ROOT / "blender"
OUT_DIR.mkdir(parents=True, exist_ok=True)

OUT_PNG = OUT_DIR / "baked_desk_2k.png"
OUT_WEBP = OUT_DIR / "baked_desk_2k.webp"
OUT_PREVIEW = OUT_DIR / "desk_cycles_preview.png"
OUT_BLEND = OUT_DIR / "desk_v2.blend"
OUT_REPORT = OUT_DIR / "bake_report.json"
OUT_LOG = OUT_DIR / "bake_progress.log"
OUT_GLB = PUBLIC_DIR / "models" / "desk_baked.glb"
PUBLIC_BAKED_WEBP = PUBLIC_DIR / "textures" / "baked_desk_2k.webp"


def log_step(msg: str) -> None:
    line = f"[{time.strftime('%H:%M:%S')}] {msg}\n"
    try:
        with OUT_LOG.open("a", encoding="utf-8") as fh:
            fh.write(line)
            fh.flush()
    except Exception:
        pass
    print(line.rstrip(), flush=True)

# Proper rigid rotation from Three.js Y-up (x, y, z) to Blender Z-up (x, -z, y)
def t2b(x: float, y: float, z: float) -> Vector:
    return Vector((x, -z, y))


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


def clear_selection() -> None:
    for obj in bpy.context.view_layer.objects:
        obj.select_set(False)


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


def make_simple_mat(
    name: str,
    hex_color: str,
    roughness: float = 0.75,
    metallic: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF") or nt.nodes.new("ShaderNodeBsdfPrincipled")
    r, g, b = hex_to_linear_rgb(hex_color)
    set_bsdf_input(bsdf, ["Base Color"], (r, g, b, 1.0))
    set_bsdf_input(bsdf, ["Roughness"], roughness)
    set_bsdf_input(bsdf, ["Metallic"], metallic)
    return mat


def load_image_cached(path: Path, colorspace: str = "sRGB") -> bpy.types.Image | None:
    if not path.exists():
        return None
    img = bpy.data.images.load(str(path), check_existing=True)
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    return img


def make_textured_pbr_mat(
    name: str,
    tint_hex: str,
    diff_path: Path | None,
    nor_path: Path | None,
    arm_path: Path | None,
    fallback_roughness: float = 0.72,
    metallic: float = 0.04,
    normal_strength: float = 0.55,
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

    diff_img = load_image_cached(diff_path, "sRGB") if diff_path else None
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

    arm_img = load_image_cached(arm_path, "Non-Color") if arm_path else None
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
        set_bsdf_input(bsdf, ["Roughness"], fallback_roughness)

    nor_img = load_image_cached(nor_path, "Non-Color") if nor_path else None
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


def ensure_box_uv(obj: bpy.types.Object, uv_name: str = "UVMap") -> None:
    if obj.type != "MESH":
        return
    me = obj.data
    if not me.uv_layers:
        me.uv_layers.new(name=uv_name)
    else:
        me.uv_layers[0].name = uv_name


def make_box(
    name: str,
    size_xyz_three: tuple[float, float, float],
    pos_xyz_three: tuple[float, float, float],
    mat: bpy.types.Material,
    parent: bpy.types.Object | None = None,
    rot_z_blender: float = 0.0,
    exclude_export: bool = False,
) -> bpy.types.Object:
    sx, sy, sz = size_xyz_three
    # Three.js (W, H, D) -> Blender (W, D, H)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sz, sy), verts=bm.verts)
    # Simple box-projected UVMap so textures wrap cleanly
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        n = face.normal
        for loop in face.loops:
            co = loop.vert.co
            if abs(n.x) >= abs(n.y) and abs(n.x) >= abs(n.z):
                loop[uv_layer].uv = (co.y * 2.0 + 0.5, co.z * 2.0 + 0.5)
            elif abs(n.y) >= abs(n.x) and abs(n.y) >= abs(n.z):
                loop[uv_layer].uv = (co.x * 2.0 + 0.5, co.z * 2.0 + 0.5)
            else:
                loop[uv_layer].uv = (co.x * 2.0 + 0.5, co.y * 2.0 + 0.5)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
        obj.location = t2b(*pos_xyz_three)
    else:
        obj.location = t2b(*pos_xyz_three)
    obj.rotation_euler = Euler((0.0, 0.0, rot_z_blender), "XYZ")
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
    theta_start: float = 0.0,
    theta_len: float = math.tau,
    exclude_export: bool = False,
) -> bpy.types.Object:
    bm = bmesh.new()
    if abs(theta_len - math.tau) < 1e-4:
        bmesh.ops.create_cone(
            bm,
            cap_ends=True,
            cap_tris=False,
            segments=segments,
            radius1=r_bot,
            radius2=r_top,
            depth=height,
        )
    else:
        # Partial curved cylindrical shell (matches Three.js CylinderGeometry thetaStart/thetaLength)
        # Three angle alpha around +Y maps to Blender (sin(alpha), -cos(alpha), z)
        half_h = height * 0.5
        rings_b = []
        rings_t = []
        for i in range(segments + 1):
            a = theta_start + (theta_len * i) / segments
            cx = math.sin(a)
            cy = -math.cos(a)
            rings_b.append(bm.verts.new((cx * r_bot, cy * r_bot, -half_h)))
            rings_t.append(bm.verts.new((cx * r_top, cy * r_top, half_h)))
        for i in range(segments):
            bm.faces.new((rings_b[i], rings_b[i + 1], rings_t[i + 1], rings_t[i]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        # Ensure open curved book-spine shells always face radially outward
        for f in bm.faces:
            c = f.calc_center_median()
            if f.normal.x * c.x + f.normal.y * c.y < 0.0:
                f.normal_flip()

    uv_layer = bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        for loop in face.loops:
            co = loop.vert.co
            u = (math.atan2(co.y, co.x) / math.tau) + 0.5
            v = (co.z / max(height, 1e-4)) + 0.5
            loop[uv_layer].uv = (u, v)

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
    if exclude_export:
        obj["exclude_export"] = True
    return obj


def import_glb_fit_height(
    glb_path: Path,
    name: str,
    target_height: float,
    extra_scale_three: tuple[float, float, float] | None = None,
) -> tuple[bpy.types.Object, list[bpy.types.Object], tuple[Vector, Vector]]:
    """Imports a GLB (Y-up auto-converted by Blender to Z-up), scales to target_height, centers XY at 0 & rests min.z at 0."""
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
    # Shift roots so holder origin sits at bottom-center (exact Three.js fitToHeight contract)
    for r in roots:
        r.location.x -= cx / s
        r.location.y -= cy / s
        r.location.z -= mn.z / s
    bpy.context.view_layer.update()
    if extra_scale_three is not None:
        sx, sy, sz = extra_scale_three
        holder.scale = (s * sx, s * sz, s * sy)
        bpy.context.view_layer.update()

    mn2, mx2 = world_bbox(meshes)
    return holder, meshes, (mn2, mx2)


def make_leather_book_group(
    name: str,
    height: float,
    depth: float,
    thickness: float,
    leather_mat: bpy.types.Material,
    page_mat: bpy.types.Material,
    brass_mat: bpy.types.Material,
) -> bpy.types.Object:
    """Exact replica of createLeatherBook() in src/scene/world/interior.ts."""
    grp = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(grp)
    board_t = 0.0055
    make_box(f"{name}_front", (depth, height, board_t), (0, 0, thickness / 2 - board_t / 2), leather_mat, grp)
    make_box(f"{name}_back", (depth, height, board_t), (0, 0, -thickness / 2 + board_t / 2), leather_mat, grp)
    make_box(f"{name}_pages", (depth - 0.012, height - 0.014, thickness - board_t * 2 + 0.001), (0.005, 0, 0), page_mat, grp)
    make_cylinder(
        f"{name}_spine",
        thickness / 2,
        thickness / 2,
        height,
        10,
        (-depth / 2 + 0.004, 0, 0),
        leather_mat,
        grp,
        theta_start=math.pi,
        theta_len=math.pi,
    )
    for idx, frac in enumerate([-0.34, -0.14, 0.14, 0.34]):
        mat_b = brass_mat if abs(frac) > 0.2 else leather_mat
        make_cylinder(
            f"{name}_band_{idx}",
            thickness / 2 + 0.0018,
            thickness / 2 + 0.0018,
            0.0055,
            10,
            (-depth / 2 + 0.004, height * frac, 0),
            mat_b,
            grp,
            theta_start=math.pi,
            theta_len=math.pi,
        )
    make_cylinder(
        f"{name}_title",
        thickness / 2 + 0.0012,
        thickness / 2 + 0.0012,
        height * 0.14,
        10,
        (-depth / 2 + 0.004, height * 0.24, 0),
        brass_mat,
        grp,
        theta_start=math.pi * 1.15,
        theta_len=math.pi * 0.7,
    )
    return grp


def sample_open_page_y(local_x: float, width: float, arch_h: float = 0.025) -> float:
    abs_x = min(1.0, abs(local_x) / (width * 0.5))
    return math.sin(abs_x * math.pi * 0.88) * arch_h


def make_curved_open_pages(
    name: str,
    width: float,
    depth: float,
    arch_h: float,
    mat: bpy.types.Material,
    parent: bpy.types.Object,
) -> bpy.types.Object:
    bm = bmesh.new()
    segs_x = 24
    segs_z = 2
    grid = []
    for iz in range(segs_z + 1):
        row = []
        lz = -depth * 0.5 + (depth * iz) / segs_z
        for ix in range(segs_x + 1):
            lx = -width * 0.5 + (width * ix) / segs_x
            ly = sample_open_page_y(lx, width, arch_h)
            v = bm.verts.new(t2b(lx, ly, lz))
            row.append(v)
        grid.append(row)
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for iz in range(segs_z):
        for ix in range(segs_x):
            f = bm.faces.new((grid[iz][ix], grid[iz][ix + 1], grid[iz + 1][ix + 1], grid[iz + 1][ix]))
            for loop in f.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.x / width + 0.5, co.y / depth + 0.5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    obj.parent = parent
    obj.location = t2b(0, 0.011, 0)
    obj["exclude_export"] = True
    return obj


def make_fountain_pen(
    parent: bpy.types.Object,
    brass_mat: bpy.types.Material,
    lacquer_mat: bpy.types.Material,
    journal_w: float,
) -> bpy.types.Object:
    pen = bpy.data.objects.new("fountain_pen_proxy", None)
    bpy.context.scene.collection.objects.link(pen)
    pen.parent = parent
    pen_x = 0.105
    pen.location = t2b(pen_x, 0.017 + sample_open_page_y(pen_x, journal_w, 0.025), 0.034)
    # Lie flat along local X axis (nib pointing toward +X / south-east across right page), rotated -0.62 around vertical Z
    pen.rotation_mode = "XYZ"
    pen.rotation_euler = Euler((0.0, math.pi / 2, -0.62), "XYZ")
    pen["exclude_export"] = True
    # bmesh create_cone builds cylinders centered along local Z -> stack cleanly along local Z inside pen parent!
    parts = [
        ("pen_barrel", 0.0052, 0.0038, 0.095, 0.025, lacquer_mat),
        ("pen_finial", 0.0038, 0.0022, 0.012, 0.078, brass_mat),
        ("pen_ring", 0.0059, 0.0059, 0.008, -0.022, brass_mat),
        ("pen_section", 0.0044, 0.0032, 0.026, -0.038, brass_mat),
        ("pen_nib", 0.0004, 0.0032, 0.018, -0.058, brass_mat),
    ]
    for pname, rt, rb, h, pz, pmat in parts:
        c = make_cylinder(pname, rt, rb, h, 10, (0, 0, 0), pmat, pen, exclude_export=True)
        c.location = Vector((0.0, 0.0, pz))
        c.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
    return pen


def remap_desk_wood_roughness(meshes: list[bpy.types.Object]) -> None:
    """Matches interior.ts onBeforeCompile matte wood roughness clamp: mix(0.58, 0.72, roughnessFactor)."""
    seen = set()
    for obj in meshes:
        for slot in obj.material_slots:
            mat = slot.material
            if not mat or not mat.use_nodes or mat in seen:
                continue
            seen.add(mat)
            nt = mat.node_tree
            bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if not bsdf:
                continue
            r_in = bsdf.inputs.get("Roughness")
            m_in = bsdf.inputs.get("Metallic")
            if m_in:
                m_in.default_value = 0.0
            if r_in and r_in.is_linked:
                src = r_in.links[0].from_socket
                nt.links.remove(r_in.links[0])
                mr = nt.nodes.new("ShaderNodeMapRange")
                mr.clamp = True
                mr.inputs["From Min"].default_value = 0.0
                mr.inputs["From Max"].default_value = 1.0
                mr.inputs["To Min"].default_value = 0.58
                mr.inputs["To Max"].default_value = 0.72
                mr.location = (bsdf.location.x - 180, bsdf.location.y - 120)
                nt.links.new(src, mr.inputs["Value"])
                nt.links.new(mr.outputs["Result"], r_in)
            elif r_in:
                r_in.default_value = 0.65


def tune_lamp_materials(meshes: list[bpy.types.Object]) -> None:
    seen = set()
    warm_bulb_rgb = kelvin_to_linear_rgb(2700.0)
    for obj in meshes:
        for slot in obj.material_slots:
            mat = slot.material
            if not mat or not mat.use_nodes or mat in seen:
                continue
            seen.add(mat)
            nt = mat.node_tree
            bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if not bsdf:
                continue
            em_s = bsdf.inputs.get("Emission Strength")
            if "light" in mat.name.lower() or (em_s and em_s.default_value > 0.4):
                set_bsdf_input(bsdf, ["Base Color"], (warm_bulb_rgb[0], warm_bulb_rgb[1], warm_bulb_rgb[2], 1.0))
                set_bsdf_input(bsdf, ["Roughness"], 0.25)
                set_bsdf_input(bsdf, ["Emission Color", "Emission"], (warm_bulb_rgb[0], warm_bulb_rgb[1], warm_bulb_rgb[2], 1.0))
                if em_s:
                    em_s.default_value = 6.0


def rotate_lamp_head_toward(
    lamp_meshes: list[bpy.types.Object],
    target_world_three: tuple[float, float, float],
    max_angle_deg: float = 30.0,
) -> tuple[float, float, float]:
    """
    Rotates ONLY the lamp shade + bulb assembly (~30 deg) around its swivel neck pivot
    so the shade visibly aims toward the open journal. Returns new bulb world pos (Three.js Y-up).
    """
    target_b = t2b(*target_world_three)
    for obj in lamp_meshes:
        me = obj.data
        bulb_vset = {vi for p in me.polygons if p.material_index == 1 for vi in p.vertices}
        if not bulb_vset:
            continue
        mw = obj.matrix_world
        mwi = mw.inverted()
        bulb_world = [mw @ me.vertices[vi].co for vi in bulb_vset]
        bulb_ctr = sum(bulb_world, Vector((0, 0, 0))) / len(bulb_world)

        adj: dict[int, list[int]] = {}
        for e in me.edges:
            a, b = e.vertices
            adj.setdefault(a, []).append(b)
            adj.setdefault(b, []).append(a)
        visited: set[int] = set()
        head_verts: set[int] = set()
        cap_pts: list[Vector] = []
        for i in range(len(me.vertices)):
            if i in visited:
                continue
            stack = [i]
            comp = []
            visited.add(i)
            while stack:
                u = stack.pop()
                comp.append(u)
                for v in adj.get(u, []):
                    if v not in visited:
                        visited.add(v)
                        stack.append(v)
            pts = [mw @ me.vertices[vi].co for vi in comp]
            min_z = min(p.z for p in pts)
            max_z = max(p.z for p in pts)
            has_bulb = any(vi in bulb_vset for vi in comp)
            if has_bulb or (min_z > 1.085 and max_z > 1.115):
                head_verts.update(comp)
                if max_z > 1.195 and len(comp) > 40:
                    cap_pts.extend(pts)

        if not head_verts:
            continue

        all_head_pts = [mw @ me.vertices[vi].co for vi in head_verts]
        pivot_b = Vector((
            min(p.x for p in all_head_pts) * 0.65 + bulb_ctr.x * 0.35,
            min(p.y for p in all_head_pts) * 0.65 + bulb_ctr.y * 0.35,
            1.168,
        ))
        cap_ctr = (sum(cap_pts, Vector((0, 0, 0))) / len(cap_pts)) if cap_pts else Vector((pivot_b.x, pivot_b.y, bulb_ctr.z + 0.04))
        cur_dir = (bulb_ctr - cap_ctr).normalized()
        tgt_dir = (target_b - pivot_b).normalized()
        rot_q = cur_dir.rotation_difference(tgt_dir)
        axis, angle = rot_q.to_axis_angle()
        clamped_angle = min(abs(angle), math.radians(max_angle_deg))
        if clamped_angle > 0.01 and axis.length > 1e-4:
            rot_mat = Matrix.Rotation(clamped_angle if angle >= 0 else -clamped_angle, 4, axis.normalized())
            for vi in head_verts:
                wp = mw @ me.vertices[vi].co
                wp_rot = pivot_b + (rot_mat @ (wp - pivot_b))
                me.vertices[vi].co = mwi @ wp_rot
            me.update()

        new_bulb_world = [mw @ me.vertices[vi].co for vi in bulb_vset]
        nb = sum(new_bulb_world, Vector((0, 0, 0))) / len(new_bulb_world)
        log_step(f"Rotated desk lamp head {math.degrees(clamped_angle):.1f} deg toward journal; new bulb=({nb.x:.3f},{nb.z:.3f},{-nb.y:.3f})")
        return (nb.x, nb.z, -nb.y)
    return target_world_three


def tune_cup_materials(meshes: list[bpy.types.Object]) -> None:
    seen = set()
    for obj in meshes:
        for slot in obj.material_slots:
            mat = slot.material
            if not mat or not mat.use_nodes or mat in seen:
                continue
            seen.add(mat)
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf and not bsdf.inputs["Roughness"].is_linked:
                bsdf.inputs["Roughness"].default_value = max(0.28, bsdf.inputs["Roughness"].default_value)


def wire_explicit_uv_maps_for_materials(export_meshes: list[bpy.types.Object]) -> list[bpy.types.Material]:
    """
    Pins every existing ShaderNodeTexImage and ShaderNodeNormalMap to each mesh's original UVMap
    BEFORE setting BakeUV active, so Cycles reads PBR inputs from UVMap while baking into BakeUV.
    """
    mats: list[bpy.types.Material] = []
    mat_uv_name: dict[bpy.types.Material, str] = {}
    for obj in export_meshes:
        orig_uv = obj.data.uv_layers[0].name if obj.data.uv_layers else "UVMap"
        for slot in obj.material_slots:
            mat = slot.material
            if mat and mat.use_nodes and mat not in mat_uv_name:
                mat_uv_name[mat] = orig_uv
                mats.append(mat)

    for mat in mats:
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
    return mats


def configure_cycles_gpu(scene: bpy.types.Scene) -> dict:
    scene.render.engine = "CYCLES"
    device_info = {"mode": "CPU", "selected": [], "all_devices": []}
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.get_devices()
        # Activate Intel ONEAPI if available (Arc 130T)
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

    scene.cycles.samples = 64
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 2
    scene.cycles.transmission_bounces = 2
    scene.cycles.transparent_max_bounces = 4
    scene.cycles.sample_clamp_indirect = 8.0

    # Color management: AgX + Medium High Contrast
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
    spread_deg: float = 95.0,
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
    direction = (tgt - pos).normalized()
    lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return lobj


def kelvin_to_linear_rgb(kelvin: float) -> tuple[float, float, float]:
    # Tanner Helland approx converted from sRGB to linear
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
    # Fallback via Blender image save_render
    img = bpy.data.images.load(str(png_path), check_existing=False)
    scene = bpy.context.scene
    prev_vt = scene.view_settings.view_transform
    prev_lk = scene.view_settings.look
    prev_fmt = scene.render.image_settings.file_format
    prev_q = scene.render.image_settings.quality
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.quality = quality
    img.save_render(str(webp_path), scene=scene)
    scene.view_settings.view_transform = prev_vt
    scene.view_settings.look = prev_lk
    scene.render.image_settings.file_format = prev_fmt
    scene.render.image_settings.quality = prev_q
    bpy.data.images.remove(img)
    return "blender-webp"


def main() -> None:
    t_start = time.perf_counter()
    if OUT_LOG.exists():
        OUT_LOG.unlink()
    log_step("Starting Blender Cycles bake_desk.py")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    device_info = configure_cycles_gpu(scene)
    log_step(f"Cycles configured: {device_info['mode']} selected={device_info.get('selected')}")

    # Low warm ambient world fill (strength <= 0.08) so crevices & contact shadows stay deep
    world = bpy.data.worlds.new("NightHearthWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.09, 0.08, 0.11, 1.0)
        bg.inputs["Strength"].default_value = 0.065

    export_meshes: list[bpy.types.Object] = []

    # ── 1. Study Desk (wooden_table_02.glb) ─────────────────────────────────
    desk_cx, desk_cz = 3.72, 0.30
    desk_holder, desk_meshes, _ = import_glb_fit_height(MODELS_DIR / "wooden_table_02.glb", "study_desk", 0.78)
    desk_holder.location = t2b(desk_cx, 0.0, desk_cz)
    desk_holder.rotation_euler = Euler((0.0, 0.0, math.pi / 2), "XYZ")
    bpy.context.view_layer.update()
    d_mn, d_mx = world_bbox(desk_meshes)
    pre_size_x = d_mx.x - d_mn.x
    pre_size_z = d_mx.y - d_mn.y  # Blender Y corresponds to Three -Z
    scale_z = min(1.55, 2.28 / max(0.5, pre_size_z)) if pre_size_z < 2.24 else 1.0
    scale_x = min(1.3, 1.0 / max(0.4, pre_size_x)) if pre_size_x < 0.94 else 1.0
    # Match interior.ts: tableGlb.scale.multiply(new Vector3(scaleZ, 1.0, scaleX))
    # Inside rotated holder (+90° around Z), Blender local X maps to world Y (Three -Z), local Y maps to world -X.
    for child in desk_holder.children:
        child.scale.x *= scale_z
        child.scale.y *= scale_x
    bpy.context.view_layer.update()
    t_mn, t_mx = world_bbox(desk_meshes)
    remap_desk_wood_roughness(desk_meshes)
    export_meshes.extend(desk_meshes)

    # Convert Blender world bbox back to Three.js world coordinates for exact parity math
    desk_top_y = t_mx.z
    t_min_x, t_max_x = t_mn.x, t_mx.x
    t_min_z, t_max_z = -t_mx.y, -t_mn.y
    t_cx = 0.5 * (t_min_x + t_max_x)
    t_cz = 0.5 * (t_min_z + t_max_z)

    def place_on_table(
        holder: bpy.types.Object,
        meshes: list[bpy.types.Object],
        desired_x: float,
        desired_z: float,
        rot_y_three: float,
        embed: float = 0.004,
    ) -> tuple[Vector, Vector]:
        holder.rotation_euler = Euler((0.0, 0.0, rot_y_three), "XYZ")
        holder.location = t2b(desired_x, desk_top_y - embed, desired_z)
        bpy.context.view_layer.update()
        pmn, pmx = world_bbox(meshes)
        # Convert to Three XZ margins
        pb_min_x, pb_max_x = pmn.x, pmx.x
        pb_min_z, pb_max_z = -pmx.y, -pmn.y
        mx, mz = 0.045, 0.06
        dx = dz = 0.0
        if pb_min_x < t_min_x + mx:
            dx += (t_min_x + mx) - pb_min_x
        if pb_max_x > t_max_x - mx:
            dx -= pb_max_x - (t_max_x - mx)
        if pb_min_z < t_min_z + mz:
            dz += (t_min_z + mz) - pb_min_z
        if pb_max_z > t_max_z - mz:
            dz -= pb_max_z - (t_max_z - mz)
        holder.location = t2b(desired_x + dx, desk_top_y - embed, desired_z + dz)
        bpy.context.view_layer.update()
        return world_bbox(meshes)

    # ── 2. Shared Desk Prop Materials (real Poly Haven book_leather PBR) ────
    leather_dir = TEXTURES_DIR / "book_leather"
    palette_hex = ["#6b2428", "#224533", "#23344f", "#8d5e32", "#4d2e22", "#6b4d29"]
    leather_mats = [
        make_textured_pbr_mat(
            f"book_leather_{i}",
            hx,
            leather_dir / "diffuse.webp",
            leather_dir / "nor_gl.webp",
            leather_dir / "arm.webp",
            fallback_roughness=0.72,
            metallic=0.04,
            normal_strength=0.55,
        )
        for i, hx in enumerate(palette_hex)
    ]
    cream_page_mat = make_simple_mat("cream_page", "#b59760", roughness=0.88, metallic=0.0)
    brass_mat = make_simple_mat("aged_brass", "#cf9b52", roughness=0.30, metallic=0.88)
    lacquer_mat = make_simple_mat("pen_lacquer", "#261412", roughness=0.25, metallic=0.15)
    walnut_mat = make_simple_mat("walnut_trim", "#2c1e15", roughness=0.66, metallic=0.08)
    coffee_mat = make_simple_mat("espresso_meniscus", "#1b110b", roughness=0.16, metallic=0.05)

    # ── 3. Standing Row of 8 Leather Books ──────────────────────────────────
    row_grp = bpy.data.objects.new("books_standing_row", None)
    bpy.context.scene.collection.objects.link(row_grp)
    row_specs = [
        (0.215, 0.16, 0.036, 0, 0.0),
        (0.238, 0.172, 0.044, 1, 0.0),
        (0.205, 0.155, 0.030, 3, 0.0),
        (0.232, 0.168, 0.040, 2, 0.0),
        (0.218, 0.162, 0.034, 4, 0.0),
        (0.244, 0.175, 0.042, 5, 0.0),
        (0.212, 0.158, 0.032, 0, 0.0),
        (0.228, 0.165, 0.038, 1, -0.14),
    ]
    cur_z = 0.0
    for i, (bh, bd, bt, idx, tilt) in enumerate(row_specs):
        b = make_leather_book_group(f"book_row_{i}", bh, bd, bt, leather_mats[idx], cream_page_mat, brass_mat)
        b.parent = row_grp
        cur_z += bt * 0.5 + 0.002
        b.location = t2b(0.0, bh * 0.5, cur_z + (0.018 if tilt else 0.0))
        if tilt:
            b.rotation_euler = Euler((tilt, 0.0, 0.0), "XYZ")
        cur_z += bt * 0.5 + 0.003
        export_meshes.extend(mesh_children(b))
    row_grp.location = t2b(t_cx + 0.22, desk_top_y, t_min_z + 0.08)
    row_grp.rotation_euler = Euler((0.0, 0.0, 0.14), "XYZ")

    # ── 4. Horizontal Stack of 4 Leather Books ──────────────────────────────
    stack_specs = [
        (0.23, 0.036, 0.175, 0, -0.06),
        (0.215, 0.032, 0.16, 1, 0.08),
        (0.195, 0.030, 0.15, 2, -0.03),
        (0.18, 0.028, 0.138, 3, 0.12),
    ]
    stack_y = desk_top_y
    for i, (bw, bh, bd, idx, rot) in enumerate(stack_specs):
        b = make_leather_book_group(f"book_stack_{i}", bd, bw, bh, leather_mats[idx], cream_page_mat, brass_mat)
        b.location = t2b(t_cx - 0.14, stack_y + bh * 0.5, t_min_z + 0.34)
        # Three.js Euler(PI/2, PI/2 + rot, 0, 'YXZ') = Ry(PI/2+rot) * Rx(PI/2)
        # Under rigid map M -> Blender Rz(PI/2+rot) * Rx(PI/2) = Euler((PI/2, 0, PI/2+rot), 'XYZ')
        b.rotation_mode = "XYZ"
        b.rotation_euler = Euler((math.pi / 2, 0.0, math.pi / 2 + rot), "XYZ")
        stack_y += bh
        export_meshes.extend(mesh_children(b))

    # ── 5. Desk Lamp (desk_lamp_arm_01.glb) ─────────────────────────────────
    lamp_holder, lamp_meshes, _ = import_glb_fit_height(MODELS_DIR / "desk_lamp_arm_01.glb", "desk_lamp", 0.44)
    tune_lamp_materials(lamp_meshes)
    lb_mn, lb_mx = place_on_table(lamp_holder, lamp_meshes, t_cx + 0.22, t_min_z + 0.48, -math.pi * 0.3, embed=0.004)
    # Rotate lamp head/shade ~30 deg so it visibly aims right onto the open journal
    journal_center_three = (t_cx - 0.08, desk_top_y + 0.02, t_cz - 0.16)
    bulb_pos_three = rotate_lamp_head_toward(lamp_meshes, journal_center_three, max_angle_deg=30.0)
    export_meshes.extend(lamp_meshes)
    lc_b = 0.5 * (lb_mn + lb_mx)
    lc_three = (lc_b.x, lc_b.z, -lc_b.y)
    lamp_top_y = lb_mx.z

    # ── 6. Ceramic Coffee Mug + Walnut/Leather Coaster + Espresso Meniscus ──
    coaster_x = t_cx + 0.16
    coaster_z = t_max_z - 0.28
    coaster_h = 0.009
    coaster_inlay_mat = make_textured_pbr_mat(
        "coaster_leather",
        "#3c241b",
        leather_dir / "diffuse.webp",
        leather_dir / "nor_gl.webp",
        leather_dir / "arm.webp",
        fallback_roughness=0.78,
        metallic=0.02,
    )
    coaster_rim = make_cylinder("coaster_rim", 0.068, 0.065, coaster_h, 28, (coaster_x, desk_top_y + coaster_h * 0.5, coaster_z), walnut_mat)
    coaster_inlay = make_cylinder("coaster_inlay", 0.056, 0.056, 0.002, 24, (coaster_x, desk_top_y + coaster_h + 0.001, coaster_z), coaster_inlay_mat)
    export_meshes.extend([coaster_rim, coaster_inlay])

    cup_holder, cup_meshes, (c_mn, c_mx) = import_glb_fit_height(MODELS_DIR / "ceramic_cup_01.glb", "ceramic_cup", 0.082)
    cup_h = c_mx.z - c_mn.z
    tune_cup_materials(cup_meshes)
    cup_holder.rotation_euler = Euler((0.0, 0.0, -0.68), "XYZ")
    cup_holder.location = t2b(coaster_x, desk_top_y + coaster_h + 0.002, coaster_z)
    export_meshes.extend(cup_meshes)

    coffee_disc = make_cylinder(
        "coffee_meniscus",
        0.036,
        0.036,
        0.002,
        24,
        (coaster_x, desk_top_y + coaster_h + cup_h * 0.78, coaster_z),
        coffee_mat,
    )
    export_meshes.append(coffee_disc)

    # ── 7. Exclude-Export Shadow-Caster Proxies: Journal, Pen, Resume Folio ─
    journal_w, journal_d = 0.42, 0.29
    j_grp = bpy.data.objects.new("journal_proxy_group", None)
    bpy.context.scene.collection.objects.link(j_grp)
    j_grp.location = t2b(t_cx - 0.08, desk_top_y + 0.009, t_cz - 0.16)
    j_grp.rotation_euler = Euler((0.0, 0.0, -math.pi / 2 + 0.06), "XYZ")
    j_grp["exclude_export"] = True
    j_cover_mat = make_simple_mat("journal_cover_proxy", "#3a1e13", roughness=0.78, metallic=0.02)
    j_page_mat = make_simple_mat("journal_page_proxy", "#d0bea0", roughness=0.94, metallic=0.0)
    make_box("journal_cover_proxy", (journal_w + 0.036, 0.016, journal_d + 0.026), (0, 0, 0), j_cover_mat, j_grp, exclude_export=True)
    make_box("journal_spine_proxy", (0.044, 0.018, journal_d + 0.028), (0, -0.002, 0), j_cover_mat, j_grp, exclude_export=True)
    make_curved_open_pages("journal_pages_proxy", journal_w, journal_d, 0.025, j_page_mat, j_grp)
    make_fountain_pen(j_grp, brass_mat, lacquer_mat, journal_w)

    r_grp = bpy.data.objects.new("resume_proxy_group", None)
    bpy.context.scene.collection.objects.link(r_grp)
    r_grp.location = t2b(t_cx - 0.06, desk_top_y + 0.008, t_cz + 0.34)
    r_grp.rotation_euler = Euler((0.0, 0.0, -math.pi / 2 - 0.10), "XYZ")
    r_grp["exclude_export"] = True
    r_page_mat = make_simple_mat("resume_page_proxy", "#d6c8ae", roughness=0.94, metallic=0.0)
    make_box("resume_board_proxy", (0.24, 0.012, 0.33), (0, 0, 0), walnut_mat, r_grp, exclude_export=True)
    make_box("resume_clip_proxy", (0.11, 0.022, 0.034), (0, 0.013, -0.14), brass_mat, r_grp, exclude_export=True)
    make_box("resume_sheet_proxy", (0.21, 0.002, 0.29), (0, 0.009, 0.01), r_page_mat, r_grp, exclude_export=True)

    # ── 8. Cabin Back Wall, East Window Opening & Floor Blocker (exclude_export) ─
    plank_dir = TEXTURES_DIR / "weathered_brown_planks"
    wall_mat = make_textured_pbr_mat(
        "cabin_wall_blocker",
        "#5b4534",
        plank_dir / "diffuse.webp",
        plank_dir / "nor_gl.webp",
        plank_dir / "arm.webp",
        fallback_roughness=0.88,
        metallic=0.0,
        normal_strength=0.65,
        uv_scale=(0.5, 0.5),
    )
    trim_mat = make_simple_mat("window_trim_blocker", "#1d1612", roughness=0.78, metallic=0.04)
    floor_mat = make_simple_mat("cabin_floor_blocker", "#312318", roughness=0.84, metallic=0.0)

    room_w, room_d, wall_h = 9.2, 7.8, 3.1
    # East wall split around East Study Desk window: z in [-0.85, +1.45], y in [0.85, 2.70]
    make_box("wall_east_north", (0.14, wall_h, 3.05), (room_w / 2, wall_h / 2, -2.375), wall_mat, exclude_export=True)
    make_box("wall_east_south", (0.14, wall_h, 2.45), (room_w / 2, wall_h / 2, 2.675), wall_mat, exclude_export=True)
    make_box("wall_east_sill", (0.14, 0.85, 2.30), (room_w / 2, 0.425, 0.30), wall_mat, exclude_export=True)
    make_box("wall_east_lintel", (0.14, 0.40, 2.30), (room_w / 2, 2.90, 0.30), wall_mat, exclude_export=True)

    # Window frame + mullions at (4.56, 1.775, 0.30), width=2.3, height=1.85, rotY=-PI/2
    win_grp = bpy.data.objects.new("east_window_frame_blocker", None)
    bpy.context.scene.collection.objects.link(win_grp)
    win_grp.location = t2b(4.56, 1.775, 0.30)
    win_grp.rotation_euler = Euler((0.0, 0.0, -math.pi / 2), "XYZ")
    win_grp["exclude_export"] = True
    ww, wh = 2.3, 1.85
    make_box("win_head", (ww + 0.16, 0.09, 0.16), (0, wh / 2 + 0.04, 0), trim_mat, win_grp, exclude_export=True)
    make_box("win_sill", (ww + 0.22, 0.10, 0.22), (0, -wh / 2 - 0.04, 0.02), trim_mat, win_grp, exclude_export=True)
    make_box("win_left", (0.09, wh, 0.16), (-ww / 2 - 0.04, 0, 0), trim_mat, win_grp, exclude_export=True)
    make_box("win_right", (0.09, wh, 0.16), (ww / 2 + 0.04, 0, 0), trim_mat, win_grp, exclude_export=True)
    make_box("win_mullion_v", (0.045, wh, 0.055), (0, 0, 0), trim_mat, win_grp, exclude_export=True)
    make_box("win_mullion_h", (ww, 0.045, 0.055), (0, 0, 0), trim_mat, win_grp, exclude_export=True)

    # Dark floor slab & subtle north wall corner blocker for realistic indirect bounce
    make_box("floor_blocker", (room_w, 0.10, room_d), (0.0, -0.05, 0.0), floor_mat, exclude_export=True)
    make_box("wall_north_corner", (3.2, wall_h, 0.14), (3.0, wall_h / 2, -room_d / 2), wall_mat, exclude_export=True)
    make_box("ceiling_blocker", (room_w, 0.10, room_d), (0.0, wall_h + 0.05, 0.0), floor_mat, exclude_export=True)

    # ── 9. Night Hearth Lighting ────────────────────────────────────────────
    # Warm 2700K soft Area light tucked under rotated desk lamp shade aimed across journal & wood grain
    lamp_pos_three = (bulb_pos_three[0] - 0.07, bulb_pos_three[1] - 0.04, bulb_pos_three[2] + 0.04)
    lamp_tgt_three = (t_cx - 0.08, desk_top_y + 0.01, t_cz - 0.08)
    make_area_light(
        "DeskLamp_2700K",
        lamp_pos_three,
        lamp_tgt_three,
        energy=11.5,
        color_rgb=kelvin_to_linear_rgb(2700.0),
        size_x=0.28,
        spread_deg=105.0,
    )

    # Subtle cool-blue Area light (#6b8cc7) outside the East window for crisp moonlit rim highlights
    make_area_light(
        "Moonlight_EastWindow",
        (6.4, 2.35, -0.25),
        (t_cx, desk_top_y + 0.08, t_cz + 0.05),
        energy=38.0,
        color_rgb=hex_to_linear_rgb("#6b8cc7"),
        size_x=2.1,
        size_y=1.55,
        spread_deg=72.0,
    )

    # Subtle warm hearth bounce across opposite room side so leather colors stay rich & readable
    make_area_light(
        "CabinHearthBounce",
        (0.6, 1.85, -0.35),
        (t_cx, desk_top_y + 0.05, t_cz),
        energy=10.5,
        color_rgb=hex_to_linear_rgb("#ff9a4a"),
        size_x=1.4,
        spread_deg=110.0,
    )

    # Soft low-energy warm room-bounce Area light slightly in front-left of the desk so standing
    # & stacked leather book spines + gold bands read with rich dark-brown leather detail (never black!)
    make_area_light(
        "BookSpine_RoomBounce",
        (2.65, 1.38, -0.75),
        (3.82, 0.88, -0.26),
        energy=16.0,
        color_rgb=(1.0, 0.80, 0.58),
        size_x=1.2,
        spread_deg=100.0,
    )

    # ── 10. Camera Matching Three.js `04 Desk` (t=0.54, fov=56° vertical) ──
    cam_data = bpy.data.cameras.new("DeskCamera_04")
    cam_data.lens_unit = "FOV"
    cam_data.sensor_fit = "VERTICAL"
    cam_data.angle = math.radians(56.0)
    cam_data.clip_start = 0.05
    cam_data.clip_end = 100.0
    cam_obj = bpy.data.objects.new("DeskCamera_04", cam_data)
    bpy.context.scene.collection.objects.link(cam_obj)
    cam_pos = t2b(2.72, 1.82, 0.30)
    cam_tgt = t2b(3.72, 0.78, 0.28)
    cam_obj.location = cam_pos
    cam_obj.rotation_euler = (cam_tgt - cam_pos).normalized().to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    # ── 11. UV & Bake Setup (Zero-Crash Contract) ───────────────────────────
    # Deduplicate any shared mesh datablocks and clear parent keeping world transform + apply scale
    # so Smart UV Project packs true world-space texel density across one shared 2048x2048 atlas.
    dedup_meshes = []
    seen_ids = set()
    for obj in export_meshes:
        if obj.name in seen_ids:
            continue
        seen_ids.add(obj.name)
        if obj.data.users > 1:
            obj.data = obj.data.copy()
        ensure_box_uv(obj, "UVMap")
        dedup_meshes.append(obj)
    export_meshes = dedup_meshes
    log_step(f"Exportable meshes prepared: {len(export_meshes)}")

    clear_selection()
    for obj in export_meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = export_meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # Pin every existing PBR texture & Normal Map node to original UVMap BEFORE creating BakeUV
    bake_mats = wire_explicit_uv_maps_for_materials(export_meshes)

    # Create second UV layer named 'BakeUV' on every exportable mesh and set active
    for obj in export_meshes:
        uvs = obj.data.uv_layers
        bake_uv = uvs.get("BakeUV") or uvs.new(name="BakeUV")
        bake_uv.active = True
        bake_uv.active_render = True

    # Smart UV Project + Average Islands Scale + Pack Islands across ALL exportable meshes together
    # Tight 0.002 scaled margin prevents tiny lamp/book trim pieces from starving the hero tabletop!
    clear_selection()
    for obj in export_meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = export_meshes[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(
        angle_limit=1.15,
        island_margin=0.002,
        area_weight=0.0,
        correct_aspect=True,
        scale_to_bounds=False,
    )
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="SCALED", margin=0.002)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Create one 2048x2048 float image 'BakedDesk2K' and select unconnected BakeTarget in EVERY material
    bake_img = bpy.data.images.new("BakedDesk2K", width=2048, height=2048, alpha=False, float_buffer=True)
    for mat in bake_mats:
        nt = mat.node_tree
        for n in nt.nodes:
            n.select = False
        target = nt.nodes.get("BakeTarget") or nt.nodes.new("ShaderNodeTexImage")
        target.name = "BakeTarget"
        target.label = "BakeTarget"
        target.image = bake_img
        target.location = (380, -360)
        target.select = True
        nt.nodes.active = target

    # Ensure exclude_export objects stay visible to Cycles rays (for real shadows/bounce), NOT selected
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

    # ── 12. Single-Pass Joined Proxy Bake (prevents N-object OIDN/margin slowdown!) ──
    log_step(f"UV packed across {len(export_meshes)} meshes / {len(bake_mats)} mats; building single BakeAtlasProxy")
    t_bake0 = time.perf_counter()

    # Duplicate every exportable mesh (preserving exact BakeUV, UVMap, materials & world transform)
    proxy_copies: list[bpy.types.Object] = []
    for obj in export_meshes:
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
    bake_proxy = bpy.context.view_layer.objects.active
    bake_proxy.name = "BakeAtlasProxy"
    bake_proxy.data.uv_layers["BakeUV"].active = True
    bake_proxy.data.uv_layers["BakeUV"].active_render = True

    # Ensure every material slot on the joined proxy has BakeTarget selected & active
    for slot in bake_proxy.material_slots:
        mat = slot.material
        if mat and mat.use_nodes:
            for n in mat.node_tree.nodes:
                n.select = False
            tgt = mat.node_tree.nodes.get("BakeTarget")
            if tgt:
                tgt.select = True
                mat.node_tree.nodes.active = tgt

    # Bake ONCE onto the single 2048x2048 atlas (all exclude_export occluders remain visible!)
    log_step(f"Starting single-pass 2048x2048 COMBINED bake (samples={scene.cycles.samples}, device={scene.cycles.device})")
    bpy.ops.object.bake(
        type="COMBINED",
        margin=12,
        margin_type="EXTEND",
        use_clear=True,
        uv_layer="BakeUV",
    )
    t_bake1 = time.perf_counter()
    log_step(f"Bake complete in {t_bake1 - t_bake0:.2f}s")

    # Save AgX tone-mapped sRGB PNG via save_render, then convert PNG -> WebP (quality 88)
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    bake_img.save_render(str(OUT_PNG), scene=scene)
    log_step(f"Saved {OUT_PNG.name}")
    webp_tool = convert_png_to_webp(OUT_PNG, OUT_WEBP, quality=88)
    shutil.copy2(OUT_WEBP, PUBLIC_BAKED_WEBP)
    log_step(f"Saved {OUT_WEBP.name} via {webp_tool} and copied to public/textures/{PUBLIC_BAKED_WEBP.name}")

    # Export ONLY static baked desk meshes via BakeAtlasProxy:
    #  - BakeUV promoted to sole primary UV channel (TEXCOORD_0)
    #  - Single texture-less BakedDeskMat (zero redundant PBR maps embedded!)
    #  - Draco compressed, glTF Y-up matching Three.js 1:1
    OUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    export_uvs = bake_proxy.data.uv_layers
    for uvn in [u.name for u in list(export_uvs) if u.name != "BakeUV"]:
        export_uvs.remove(export_uvs[uvn])
    if "BakeUV" in export_uvs:
        export_uvs["BakeUV"].active = True
        export_uvs["BakeUV"].active_render = True
    empty_mat = bpy.data.materials.new("BakedDeskMat")
    empty_mat.use_nodes = True
    bake_proxy.data.materials.clear()
    bake_proxy.data.materials.append(empty_mat)
    for p in bake_proxy.data.polygons:
        p.material_index = 0
    clear_selection()
    bake_proxy.select_set(True)
    bpy.context.view_layer.objects.active = bake_proxy
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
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
    log_step(f"Exported Draco GLB -> {OUT_GLB.name} ({OUT_GLB.stat().st_size / 1024:.1f} KB)")

    # Remove temporary proxy & restore original per-object visibility for desk_v2.blend + preview render
    proxy_mesh = bake_proxy.data
    bpy.data.objects.remove(bake_proxy, do_unlink=True)
    bpy.data.meshes.remove(proxy_mesh, do_unlink=True)
    bpy.data.materials.remove(empty_mat, do_unlink=True)
    for obj in export_meshes:
        obj.hide_render = False

    # Save packed .blend so user can open & inspect blender/desk_v2.blend directly
    try:
        bpy.ops.file.pack_all()
    except Exception:
        pass
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND))
    log_step(f"Saved {OUT_BLEND.name}")

    # ── 13. Render 1440x900 Cycles Camera Preview Matching 04 Desk ──────────
    scene.render.resolution_x = 1440
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.render.filepath = str(OUT_PREVIEW)
    t_ren0 = time.perf_counter()
    log_step("Starting 1440x900 Cycles preview render")
    bpy.ops.render.render(write_still=True)
    t_ren1 = time.perf_counter()
    log_step(f"Preview render complete in {t_ren1 - t_ren0:.2f}s")

    t_end = time.perf_counter()
    report = {
        "blender_version": bpy.app.version_string,
        "device": device_info,
        "exportable_meshes": len(export_meshes),
        "materials_baked": len(bake_mats),
        "desk_top_y_m": round(desk_top_y, 4),
        "desk_bbox_three": {
            "min": [round(t_min_x, 4), round(t_mn.z, 4), round(t_min_z, 4)],
            "max": [round(t_max_x, 4), round(t_mx.z, 4), round(t_max_z, 4)],
        },
        "lamp_pos_three": [round(v, 4) for v in lamp_pos_three],
        "camera_three": {
            "pos": [2.72, 1.82, 0.30],
            "target": [3.72, 0.78, 0.28],
            "vertical_fov_deg": 56.0,
        },
        "timings_sec": {
            "bake": round(t_bake1 - t_bake0, 2),
            "preview_render": round(t_ren1 - t_ren0, 2),
            "total": round(t_end - t_start, 2),
        },
        "outputs": {
            "png_kb": round(OUT_PNG.stat().st_size / 1024, 1) if OUT_PNG.exists() else 0,
            "webp_kb": round(OUT_WEBP.stat().st_size / 1024, 1) if OUT_WEBP.exists() else 0,
            "preview_kb": round(OUT_PREVIEW.stat().st_size / 1024, 1) if OUT_PREVIEW.exists() else 0,
            "blend_kb": round(OUT_BLEND.stat().st_size / 1024, 1) if OUT_BLEND.exists() else 0,
            "glb_kb": round(OUT_GLB.stat().st_size / 1024, 1) if OUT_GLB.exists() else 0,
            "webp_encoder": webp_tool,
        },
    }
    OUT_REPORT.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    import traceback

    try:
        main()
    except Exception:
        err_path = OUT_DIR / "bake_error.log"
        err_path.write_text(traceback.format_exc(), encoding="utf-8")
        raise
