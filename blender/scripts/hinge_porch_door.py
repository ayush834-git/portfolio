"""
Cabin Portfolio v44 — Physically Hinged Porch Entry Door Separator (Self-QA Pass 1)
- Opens blender/hero_cabin_v1.blend (scale=0.88, shiftX=0.90, UV0 + UV1 preserved!)
- Removes static fused door slab (annex_porch_and_steps front faces at y_b = -1.619)
- Bisects & deletes the doorway opening out of:
    1) annex_porch_and_steps back wall (y_b = -1.426)
    2) rounded_wall_log_courses horizontal round logs crossing the doorway!
- Verifies ZERO solid faces remain blocking the doorway sightline in Blender!
- Builds solid 0.052m vertical-plank `porch_entry_door` (7 planks + cross-battens + forged-iron
  strap hinges & pull bar) pivoted on LEFT vertical doorpost (Three.js [-4.024, 1.329, 1.619]).
  Three.js overrides `porch_door_timber` with clean weathered_brown_planks PBR (zero atlas stripes!).
"""

from __future__ import annotations

import json
import traceback
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

REPO = Path(__file__).resolve().parents[2]
BLEND_IN = REPO / "blender" / "hero_cabin_v1.blend"
RAW_OUT = REPO / "blender" / "cabin_shell_hinged_raw.glb"
REPORT_OUT = REPO / "blender" / "hinge_porch_door_report.json"

DOOR_X_MIN = -4.024
DOOR_X_MAX = -3.152
DOOR_Z_MIN_B = 0.484
DOOR_Z_MAX_B = 2.174
DOOR_Y_FRONT_B = -1.619
DOOR_WIDTH = DOOR_X_MAX - DOOR_X_MIN
DOOR_HEIGHT = DOOR_Z_MAX_B - DOOR_Z_MIN_B
HINGE_POS_B = Vector((DOOR_X_MIN, DOOR_Y_FRONT_B, (DOOR_Z_MIN_B + DOOR_Z_MAX_B) * 0.5))

CUT_X_MIN = DOOR_X_MIN + 0.012
CUT_X_MAX = DOOR_X_MAX - 0.012
CUT_Z_MIN = DOOR_Z_MIN_B + 0.008
CUT_Z_MAX = DOOR_Z_MAX_B - 0.012
CUT_Y_MIN = -1.70
CUT_Y_MAX = -1.20


def bisect_box_cut_mesh(obj: bpy.types.Object, skip_door_slab: bool = False) -> dict:
    """Bisects faces intersecting the doorway volume along X and Z planes, deleting interior faces cleanly."""
    me = obj.data
    mw = obj.matrix_world
    inv_mw = mw.inverted()

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()

    removed_door = 0
    if skip_door_slab:
        to_del = []
        for f in bm.faces:
            c = mw @ f.calc_center_median()
            n = (mw.to_3x3() @ f.normal).normalized()
            if (
                abs(c.y - (-1.619)) < 0.025
                and -4.06 <= c.x <= -3.12
                and 0.45 <= c.z <= 2.22
                and abs(n.y) > 0.85
                and f.calc_area() > 0.25
            ):
                to_del.append(f)
        if to_del:
            removed_door = len(to_del)
            bmesh.ops.delete(bm, geom=to_del, context="FACES")

    # Select ONLY faces whose bbox overlaps the doorway slab volume in world space
    def face_overlaps_door(f: bmesh.types.BMFace) -> bool:
        pts = [mw @ v.co for v in f.verts]
        if max(p.y for p in pts) < CUT_Y_MIN or min(p.y for p in pts) > CUT_Y_MAX:
            return False
        if max(p.x for p in pts) < CUT_X_MIN or min(p.x for p in pts) > CUT_X_MAX:
            return False
        if max(p.z for p in pts) < CUT_Z_MIN or min(p.z for p in pts) > CUT_Z_MAX:
            return False
        return True

    def bisect_subset(faces_list, plane_co_w, plane_no_w):
        valid = [f for f in faces_list if f.is_valid]
        if not valid:
            return []
        edges = list({e for f in valid for e in f.edges})
        verts = list({v for f in valid for v in f.verts})
        res = bmesh.ops.bisect_plane(
            bm,
            geom=valid + edges + verts,
            dist=0.0005,
            plane_co=inv_mw @ Vector(plane_co_w),
            plane_no=(inv_mw.to_3x3() @ Vector(plane_no_w)).normalized(),
            clear_inner=False,
            clear_outer=False,
        )
        new_faces = [g for g in res["geom"] if isinstance(g, bmesh.types.BMFace) and g.is_valid]
        s = set(valid)
        s.update(new_faces)
        return [f for f in s if f.is_valid]

    sub = [f for f in bm.faces if face_overlaps_door(f)]
    if sub:
        sub = bisect_subset(sub, (CUT_X_MIN, -1.45, 1.3), (1, 0, 0))
        sub = bisect_subset(sub, (CUT_X_MAX, -1.45, 1.3), (1, 0, 0))
        sub = bisect_subset(sub, (-3.6, -1.45, CUT_Z_MIN), (0, 0, 1))
        sub = bisect_subset(sub, (-3.6, -1.45, CUT_Z_MAX), (0, 0, 1))

    hole_faces = []
    for f in bm.faces:
        if not f.is_valid:
            continue
        c = mw @ f.calc_center_median()
        if (
            CUT_X_MIN + 0.003 < c.x < CUT_X_MAX - 0.003
            and CUT_Z_MIN + 0.003 < c.z < CUT_Z_MAX - 0.003
            and CUT_Y_MIN < c.y < CUT_Y_MAX
        ):
            hole_faces.append(f)

    removed_hole = len(hole_faces)
    if hole_faces:
        bmesh.ops.delete(bm, geom=hole_faces, context="FACES")

    bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
    bm.to_mesh(me)
    bm.free()
    me.update()
    return {"obj": obj.name, "removed_door": removed_door, "removed_hole": removed_hole}


def make_door_timber_material() -> bpy.types.Material:
    mat = bpy.data.materials.new(name="porch_door_timber")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.14, 0.085, 0.048, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.78
    bsdf.inputs["Metallic"].default_value = 0.02
    return mat


def make_iron_material() -> bpy.types.Material:
    for m in bpy.data.materials:
        if "weathered_sheet_metal" in m.name.lower():
            return m
    mat = bpy.data.materials.new(name="porch_door_iron")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.04, 0.04, 0.045, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.44
    bsdf.inputs["Metallic"].default_value = 0.85
    return mat


def build_hinged_door_object() -> bpy.types.Object:
    wood_mat = make_door_timber_material()
    iron_mat = make_iron_material()

    bm = bmesh.new()
    uv0 = bm.loops.layers.uv.new("UVMap")
    uv1 = bm.loops.layers.uv.new("BakeUV")

    def add_box(cx, cy, cz, sx, sy, sz, mat_idx=0):
        g = bmesh.ops.create_cube(bm, size=1.0)
        verts = g["verts"]
        for v in verts:
            v.co.x = cx + v.co.x * sx
            v.co.y = cy + v.co.y * sy
            v.co.z = cz + v.co.z * sz
        for f in {fa for v in verts for fa in v.link_faces}:
            f.material_index = mat_idx
            n = f.normal
            for loop in f.loops:
                co = loop.vert.co
                if abs(n.y) >= abs(n.x) and abs(n.y) >= abs(n.z):
                    # Vertical planks mapped cleanly onto weathered_brown_planks (U across width, V vertical!)
                    uv = (co.x * 0.9, (co.z + DOOR_HEIGHT * 0.5) * 0.55)
                elif abs(n.x) >= abs(n.z):
                    uv = (co.y * 2.0, (co.z + DOOR_HEIGHT * 0.5) * 0.55)
                else:
                    uv = (co.x * 0.9, co.y * 2.0)
                loop[uv0].uv = uv
                loop[uv1].uv = uv

    # 7 beveled vertical timber planks
    plank_count = 7
    gap = 0.006
    pw = (DOOR_WIDTH - gap * (plank_count - 1)) / plank_count
    thick = 0.052
    for i in range(plank_count):
        px = pw * 0.5 + i * (pw + gap)
        add_box(px, 0.014, 0.0, pw, thick, DOOR_HEIGHT, mat_idx=0)

    # Solid inner spline core
    add_box(DOOR_WIDTH * 0.5, 0.014, 0.0, DOOR_WIDTH - 0.02, 0.028, DOOR_HEIGHT - 0.02, mat_idx=0)

    # Two horizontal timber cross-battens (front & back)
    for bz in (-0.54, 0.54):
        add_box(DOOR_WIDTH * 0.5, -0.020, bz, DOOR_WIDTH - 0.04, 0.024, 0.115, mat_idx=0)
        add_box(DOOR_WIDTH * 0.5, 0.048, bz, DOOR_WIDTH - 0.04, 0.024, 0.115, mat_idx=0)

    # Wrought-iron strap hinges on left vertical edge
    for hz in (-0.54, 0.54):
        add_box(0.18, -0.036, hz, 0.34, 0.010, 0.044, mat_idx=1)

    # Forged-iron handle plate + pull bar on right latch side (both sides)
    hx = DOOR_WIDTH - 0.13
    for hy_sign in (-1.0, 1.0):
        py = 0.014 + hy_sign * 0.040
        add_box(hx, py, -0.14, 0.044, 0.012, 0.18, mat_idx=1)
        add_box(hx, py + hy_sign * 0.032, -0.14, 0.018, 0.022, 0.11, mat_idx=1)
        add_box(hx, py + hy_sign * 0.016, -0.09, 0.018, 0.032, 0.018, mat_idx=1)
        add_box(hx, py + hy_sign * 0.016, -0.19, 0.018, 0.032, 0.018, mat_idx=1)

    bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
    mesh = bpy.data.meshes.new("porch_entry_door")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(wood_mat)
    mesh.materials.append(iron_mat)

    obj = bpy.data.objects.new("porch_entry_door", mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = HINGE_POS_B
    return obj


def main() -> None:
    bpy.ops.wm.open_mainfile(filepath=str(BLEND_IN))
    cuts = []
    for name in ("annex_porch_and_steps", "rounded_wall_log_courses", "walls_and_foundation"):
        obj = bpy.data.objects.get(name)
        if obj is not None:
            cuts.append(bisect_box_cut_mesh(obj, skip_door_slab=(name == "annex_porch_and_steps")))

    # Verify zero large solid faces still block the doorway center
    blockers = []
    for o in bpy.context.scene.objects:
        if o.type != "MESH" or o.name == "cobwebs_and_hanging_rope":
            continue
        mw = o.matrix_world
        for p in o.data.polygons:
            c = mw @ p.center
            if CUT_X_MIN + 0.03 < c.x < CUT_X_MAX - 0.03 and CUT_Z_MIN + 0.03 < c.z < CUT_Z_MAX - 0.03 and CUT_Y_MIN < c.y < CUT_Y_MAX:
                blockers.append({"obj": o.name, "area": round(p.area, 4), "c": [round(v, 3) for v in c]})

    door_obj = build_hinged_door_object()

    for o in bpy.context.view_layer.objects:
        o.select_set(o.type == "MESH")
    bpy.context.view_layer.objects.active = door_obj

    bpy.ops.export_scene.gltf(
        filepath=str(RAW_OUT),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_draco_mesh_compression_enable=False,
        export_lights=False,
        export_cameras=False,
        export_animations=False,
    )

    report = {
        "blender_version": bpy.app.version_string,
        "cuts": cuts,
        "remaining_blockers": blockers,
        "door_polys": len(door_obj.data.polygons),
        "raw_glb_kb": round(RAW_OUT.stat().st_size / 1024, 1),
    }
    REPORT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        (REPO / "blender" / "hinge_porch_door_error.log").write_text(traceback.format_exc(), encoding="utf-8")
        raise
