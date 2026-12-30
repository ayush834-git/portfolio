"""
Cabin Portfolio v43 — Clean Exterior GLB Decimator
Imports over-subdivided exterior props from public/models/ (backed up first to blender/raw/ext_orig/),
applies UV-preserving COLLAPSE decimation, and exports UNCOMPRESSED GLBs to blender/ext_decimated/.
Re-compress afterwards with:
  npx gltf-transform meshopt <raw> public/models/<name>.glb --level high
(NEVER use `gltf-transform optimize` — preserves named materials and UVs!)
"""

from __future__ import annotations

import json
import shutil
import traceback
from pathlib import Path

import bpy

REPO_ROOT = Path(__file__).resolve().parents[2]
MODELS_DIR = REPO_ROOT / "public" / "models"
BACKUP_DIR = REPO_ROOT / "blender" / "raw" / "ext_orig"
OUT_DIR = REPO_ROOT / "blender" / "ext_decimated"
REPORT_PATH = REPO_ROOT / "blender" / "decimate_exterior_report.json"

TARGETS: list[tuple[str, float]] = [
    ("Lantern_01.glb", 0.10),
    ("fern_02.glb", 0.16),
    ("rock_moss_set_01.glb", 0.15),
    ("dry_branches_medium_01.glb", 0.15),
    ("shrub_03.glb", 0.27),
    ("dead_tree_trunk.glb", 0.28),
    ("tree_stump_01.glb", 0.35),
    ("wooden_axe_03.glb", 0.38),
]


def tri_count(objs: list[bpy.types.Object]) -> int:
    total = 0
    dg = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        if o.type != "MESH":
            continue
        eo = o.evaluated_get(dg)
        me = eo.to_mesh()
        me.calc_loop_triangles()
        total += len(me.loop_triangles)
        eo.to_mesh_clear()
    return total


def main() -> None:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    results: list[dict] = []

    for filename, ratio in TARGETS:
        src = MODELS_DIR / filename
        bak = BACKUP_DIR / filename
        if not bak.exists():
            shutil.copy2(src, bak)
        out = OUT_DIR / filename

        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(
            filepath=str(bak),
            import_pack_images=True,
            import_webp_texture=True,
        )
        meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        before = tri_count(meshes)

        for o in meshes:
            # Skip tiny sub-meshes (e.g. lantern glass panes / wicks) so silhouettes never break
            local_before = tri_count([o])
            if local_before < 40:
                continue
            mod = o.modifiers.new(name="DecimateV43", type="DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = ratio
            mod.use_collapse_triangulate = True
            mod.delimit = {"UV"}
            bpy.context.view_layer.objects.active = o
            try:
                bpy.ops.object.modifier_apply(modifier=mod.name)
            except Exception:
                pass

        after_uv_delim = tri_count(meshes)

        # If UV seam delimiting prevented reaching target (common on multi-island rocks/foliage),
        # re-run gently without delimit on meshes that stayed > 1.8x target.
        target_tris = max(60, int(before * ratio))
        if after_uv_delim > target_tris * 1.8:
            rem_ratio = max(0.08, min(0.95, target_tris / max(after_uv_delim, 1)))
            for o in meshes:
                if tri_count([o]) < 80:
                    continue
                mod = o.modifiers.new(name="DecimateV43b", type="DECIMATE")
                mod.decimate_type = "COLLAPSE"
                mod.ratio = rem_ratio
                mod.use_collapse_triangulate = True
                mod.delimit = set()
                bpy.context.view_layer.objects.active = o
                try:
                    bpy.ops.object.modifier_apply(modifier=mod.name)
                except Exception:
                    pass

        after = tri_count(meshes)

        # Preserve embedded images & export uncompressed (Meshopt applied externally by gltf-transform!)
        bpy.ops.export_scene.gltf(
            filepath=str(out),
            export_format="GLB",
            use_selection=False,
            export_yup=True,
            export_apply=True,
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

        rec = {
            "file": filename,
            "target_ratio": ratio,
            "tris_before": before,
            "tris_after_uv_delim": after_uv_delim,
            "tris_after": after,
            "orig_kb": round(bak.stat().st_size / 1024, 1),
            "raw_out_kb": round(out.stat().st_size / 1024, 1),
        }
        results.append(rec)
        print(f"[Decimate] {filename}: {before:,} -> {after:,} tris (uvDelim={after_uv_delim:,}) raw={rec['raw_out_kb']} KB", flush=True)

    REPORT_PATH.write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        (REPO_ROOT / "blender" / "decimate_exterior_error.log").write_text(traceback.format_exc(), encoding="utf-8")
        raise
