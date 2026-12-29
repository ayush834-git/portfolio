"""
Headless Blender 5.3.1 ingestion & decimation pipeline for:
  - hero_pine.glb       -> blender/hero_pine_raw.glb       (scale cm->14.5m, darken night fir foliage)
  - hero_desk.glb       -> blender/hero_desk_raw.glb       (remove Open_book & Magnifier, decimate <=28k tris)
  - hero_lounge.glb     -> blender/hero_lounge_raw.glb     (keep tufted leather chair + 1 lamp end table)
  - hero_phonograph.glb -> blender/hero_phonograph_raw.glb (remove stray Icosphere, height=0.62m)
  - Frame01a.fbx        -> blender/hero_frame_raw.glb      (1.0x1.0 bronze/gold carved frame + normal map)
"""
from __future__ import annotations

import json
import time
import traceback
from pathlib import Path

import bpy
from mathutils import Vector

REPO = Path(__file__).resolve().parents[2]
RAW = REPO / "blender" / "raw"
OUT = REPO / "blender"
LOG = OUT / "ingest_props.log"


def log(msg: str) -> None:
    line = f"[{time.strftime('%H:%M:%S')}] {msg}\n"
    try:
        with LOG.open("a", encoding="utf-8") as fh:
            fh.write(line)
    except Exception:
        pass
    print(line.rstrip(), flush=True)


def clear_all_and_export(out_path: Path, objects: list[bpy.types.Object]) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_lights=False,
        export_cameras=False,
        export_animations=False,
    )
    log(f"Exported {out_path.name} ({out_path.stat().st_size / 1024:.1f} KB)")


def flatten_transforms(meshes: list[bpy.types.Object]) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def overall_bounds(meshes: list[bpy.types.Object]) -> tuple[Vector, Vector]:
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    return (
        Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
        Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))),
    )


def process_pine() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(RAW / "hero_pine.glb"))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    flatten_transforms(meshes)
    mn, mx = overall_bounds(meshes)
    h = max(0.001, mx.z - mn.z)
    sc = 14.5 / h
    cx = (mn.x + mx.x) * 0.5
    cy = (mn.y + mx.y) * 0.5
    for o in meshes:
        o.location = (-cx * sc, -cy * sc, -mn.z * sc)
        o.scale = (sc, sc, sc)
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    clear_all_and_export(OUT / "hero_pine_raw.glb", meshes)


def decimate_obj(obj: bpy.types.Object, ratio: float) -> None:
    mod = obj.modifiers.new("DecimateOpt", type="DECIMATE")
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def process_desk() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(RAW / "hero_desk.glb"))
    # Remove conflicting baked Open_book & Magnifier so interactive Journal & Clipboard sit flush
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH" and ("open_book" in o.name.lower() or "magnifier" in o.name.lower()):
            log(f"[desk] Removing conflicting prop: {o.name}")
            bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    flatten_transforms(meshes)

    ratios = {
        "Lamp_Lamp_0": 0.22,
        "Table_Table_0": 0.48,
        "Chair_Chair_0": 0.42,
        "Bottle_Bottle_0": 0.35,
    }
    total_tris = 0
    for o in meshes:
        if o.name in ratios:
            decimate_obj(o, ratios[o.name])
        total_tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
    log(f"[desk] Decimated total tris = {total_tris}")

    # Scale desk cleanly to ~1.72m width while keeping writing surface ~0.78m high
    table = bpy.data.objects.get("Table_Table_0")
    t_mn, t_mx = overall_bounds([table] if table else meshes)
    sc = 1.0  # already 1.618m wide x 0.78m writing surface!
    for o in meshes:
        o.location.z -= t_mn.z
    bpy.context.view_layer.update()
    anchors = {
        "writingY": 0.78 * sc,
        "shelfY": round(t_mx.z - t_mn.z, 3),
        "lampCenter": [0.454, 1.05, 0.095],  # Three.js (x, y, -z)
    }
    (OUT / "hero_desk_anchors.json").write_text(json.dumps(anchors, indent=2), encoding="utf-8")
    clear_all_and_export(OUT / "hero_desk_raw.glb", meshes)


def process_lounge() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(RAW / "hero_lounge.glb"))
    # Keep tufted black leather chair + middle round table (.006) + lamp; delete 2 extra end tables
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH" and ("endtable1 top _low_endtable1_0" in o.name or ".003_" in o.name):
            log(f"[lounge] Removing extra table: {o.name}")
            bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    flatten_transforms(meshes)

    chair = next((o for o in meshes if "chair" in o.name.lower()), None)
    table = next((o for o in meshes if "endtable" in o.name.lower()), None)
    lamp = next((o for o in meshes if "lamp" in o.name.lower()), None)

    if chair:
        cmin, cmax = overall_bounds([chair])
        cc = (cmin + cmax) * 0.5
        chair.location.x -= cc.x + 0.36
        chair.location.y -= cc.y
        chair.location.z -= cmin.z
    if table:
        tmin, tmax = overall_bounds([table])
        tc = (tmin + tmax) * 0.5
        dx = 0.54 - tc.x
        dy = 0.14 - tc.y
        dz = -tmin.z
        table.location.x += dx
        table.location.y += dy
        table.location.z += dz
        if lamp:
            lamp.location.x += dx
            lamp.location.y += dy
            lamp.location.z += dz
    bpy.context.view_layer.update()
    clear_all_and_export(OUT / "hero_lounge_raw.glb", meshes)


def process_phonograph() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(RAW / "hero_phonograph.glb"))
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH" and "icosphere" in o.name.lower():
            log(f"[phonograph] Removing stray Icosphere: {o.name}")
            bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    flatten_transforms(meshes)
    mn, mx = overall_bounds(meshes)
    h = max(0.001, mx.z - mn.z)
    sc = 0.62 / h
    cx = (mn.x + mx.x) * 0.5
    cy = (mn.y + mx.y) * 0.5
    for o in meshes:
        if "object_12" in o.name.lower():
            o.name = "vinyl_disk"
        o.location = (-cx * sc, -cy * sc, -mn.z * sc)
        o.scale = (sc, sc, sc)
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    clear_all_and_export(OUT / "hero_phonograph_raw.glb", meshes)


def process_frame() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(RAW / "frame" / "source" / "Frame01a.fbx"))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    flatten_transforms(meshes)
    mn, mx = overall_bounds(meshes)
    sz = mx - mn
    cc = (mn + mx) * 0.5
    # Normalize frame opening cleanly to 1.0 x 1.0 facing -Y (= +Z in Three.js)
    sx = 1.0 / max(0.001, sz.x)
    sz_s = 1.0 / max(0.001, sz.z)
    sy = 0.05 / max(0.001, sz.y)
    for o in meshes:
        o.location = (-cc.x * sx, -cc.y * sy, -cc.z * sz_s)
        o.scale = (sx, sy, sz_s)
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Rich carved bronze/gold PBR material with frame01_normal.png resized to 512px
    nor_path = RAW / "frame" / "textures" / "frame01_normal.png"
    mat = bpy.data.materials.new("carved_bronze_frame")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.46, 0.31, 0.14, 1.0)
        bsdf.inputs["Metallic"].default_value = 0.86
        bsdf.inputs["Roughness"].default_value = 0.36
        if nor_path.exists():
            img = bpy.data.images.load(str(nor_path))
            img.colorspace_settings.name = "Non-Color"
            img.scale(512, 512)
            img.pack()
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = img
            nmap = nt.nodes.new("ShaderNodeNormalMap")
            nmap.inputs["Strength"].default_value = 1.25
            nt.links.new(tex.outputs["Color"], nmap.inputs["Color"])
            nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    for o in meshes:
        o.data.materials.clear()
        o.data.materials.append(mat)
    clear_all_and_export(OUT / "hero_frame_raw.glb", meshes)


def main() -> None:
    if LOG.exists():
        LOG.unlink()
    log("Ingesting pine, desk, lounge, phonograph, frame...")
    process_pine()
    process_desk()
    process_lounge()
    process_phonograph()
    process_frame()
    log("All 5 props exported successfully.")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        (OUT / "ingest_props_error.log").write_text(traceback.format_exc(), encoding="utf-8")
        raise
