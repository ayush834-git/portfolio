"""Diagnostic script to inspect exact node bounds, dimensions & orientations of all 6 staged artist assets."""
from __future__ import annotations
import json
from pathlib import Path
import bpy
from mathutils import Vector

REPO = Path(__file__).resolve().parents[2]
RAW = REPO / "blender" / "raw"
OUT = REPO / "blender" / "asset_inspection.json"

def world_bbox(obj):
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    xs = [p.x for p in pts]; ys = [p.y for p in pts]; zs = [p.z for p in pts]
    return {
        "min": [round(min(xs), 3), round(min(ys), 3), round(min(zs), 3)],
        "max": [round(max(xs), 3), round(max(ys), 3), round(max(zs), 3)],
        "size": [round(max(xs)-min(xs), 3), round(max(ys)-min(ys), 3), round(max(zs)-min(zs), 3)],
        "center": [round((min(xs)+max(xs))*0.5, 3), round((min(ys)+max(ys))*0.5, 3), round((min(zs)+max(zs))*0.5, 3)],
    }

def inspect_file(path: Path, kind: str) -> dict:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if kind == "glb":
        bpy.ops.import_scene.gltf(filepath=str(path))
    else:
        bpy.ops.import_scene.fbx(filepath=str(path))
    bpy.context.view_layer.update()
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    all_min = [1e9, 1e9, 1e9]
    all_max = [-1e9, -1e9, -1e9]
    items = []
    total_polys = 0
    for m in meshes:
        bb = world_bbox(m)
        for i in range(3):
            all_min[i] = min(all_min[i], bb["min"][i])
            all_max[i] = max(all_max[i], bb["max"][i])
        tris = sum(len(p.vertices) - 2 for p in m.data.polygons)
        total_polys += tris
        items.append({"name": m.name, "tris": tris, "mats": [s.material.name for s in m.material_slots if s.material], **bb})
    return {
        "file": str(path.name),
        "total_tris": total_polys,
        "overall_min": [round(v, 3) for v in all_min],
        "overall_max": [round(v, 3) for v in all_max],
        "overall_size": [round(all_max[i]-all_min[i], 3) for i in range(3)],
        "meshes": items,
    }

report = {
    "izba": inspect_file(RAW / "izba" / "source_inner" / "russian_izba_game_asset_v05.glb", "glb"),
    "pine": inspect_file(RAW / "hero_pine.glb", "glb"),
    "desk": inspect_file(RAW / "hero_desk.glb", "glb"),
    "lounge": inspect_file(RAW / "hero_lounge.glb", "glb"),
    "phonograph": inspect_file(RAW / "hero_phonograph.glb", "glb"),
    "frame": inspect_file(RAW / "frame" / "source" / "Frame01a.fbx", "fbx"),
}
OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")
print("Wrote", OUT)
