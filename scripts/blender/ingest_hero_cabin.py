"""
Headless Blender 5.3.1 ingestion & Cycles UV1 lightmap bake for hero_cabin.glb
(russian_izba_game_asset_v05.glb).
- Deletes flat tan ground_plane
- Darkens bright white plaster foundation strip & white balustrades in-place (preserving alpha!)
- Scales by 0.88 (~5.87m ridge, ~7.78m log body) seated flush at y=0, front facade facing +Z
- Bakes 2048x2048 DIFFUSE (direct + indirect, color=False) pure lightmap on UV1 (128 samples + OIDN)
- Exports blender/hero_cabin_raw.glb and writes exact anchors to blender/hero_cabin_anchors.json
"""
from __future__ import annotations

import json
import shutil
import subprocess
import time
import traceback
from pathlib import Path

import bpy
from mathutils import Vector

REPO = Path(__file__).resolve().parents[2]
SRC_GLB = REPO / "blender" / "raw" / "izba" / "source_inner" / "russian_izba_game_asset_v05.glb"
OUT_DIR = REPO / "blender"
RAW_OUT = OUT_DIR / "hero_cabin_raw.glb"
LM_PNG = OUT_DIR / "baked_cabin_ext_2k.png"
LM_WEBP = OUT_DIR / "baked_cabin_ext_2k.webp"
PUB_LM_WEBP = REPO / "public" / "textures" / "baked_cabin_ext_2k.webp"
ANCHORS_JSON = OUT_DIR / "hero_cabin_anchors.json"
BLEND_OUT = OUT_DIR / "hero_cabin_v1.blend"
PROG_LOG = OUT_DIR / "hero_cabin_progress.log"

SCALE = 0.88
SHIFT_X = 0.90  # centers body slightly toward origin while left-side porch stays clearly on -X
SAMPLES = 128
LM_RES = 2048


def log(msg: str) -> None:
    line = f"[{time.strftime('%H:%M:%S')}] {msg}\n"
    try:
        with PROG_LOG.open("a", encoding="utf-8") as fh:
            fh.write(line)
    except Exception:
        pass
    print(line.rstrip(), flush=True)


def b2t(x: float, y: float, z: float) -> list[float]:
    """Blender Z-up (x, y, z) -> Three.js Y-up (x, z, -y)."""
    return [round(x, 3), round(z, 3), round(-y, 3)]


def t2b(x: float, y: float, z: float) -> Vector:
    return Vector((x, -z, y))


def hex_lin(h: str) -> tuple[float, float, float]:
    h = h.lstrip("#")
    srgb = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb)  # type: ignore[return-value]


def world_bbox(obj: bpy.types.Object) -> tuple[Vector, Vector]:
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    return (
        Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
        Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))),
    )


def darken_atlas_plaster_and_balustrades() -> None:
    """Surgical region darken on izba_wood_atlas_v04_rgba (Blender pixels are bottom-up V!)."""
    img = None
    for im in bpy.data.images:
        if "wood_atlas" in im.name.lower():
            img = im
            break
    if img is None:
        log("WARN: izba_wood_atlas not found; skipping plaster darken.")
        return

    img.unpack(method="USE_LOCAL") if img.packed_file else None
    w, h = img.size[0], img.size[1]
    px = list(img.pixels)

    for y in range(h):
        v = y / max(1, h - 1)  # 0 = bottom, 1 = top in Blender image coords
        in_plaster_v = 0.77 <= v <= 0.92
        in_baluster_v = 0.63 <= v <= 0.775
        if not (in_plaster_v or in_baluster_v):
            continue
        row = y * w * 4
        for x in range(w):
            u = x / max(1, w - 1)
            idx = row + x * 4
            if in_plaster_v and u <= 0.505:
                # Dark mossy-stone weathered plaster (0.36x warm dark grime tint)
                px[idx] *= 0.34
                px[idx + 1] *= 0.35
                px[idx + 2] *= 0.32
            elif in_baluster_v and u <= 0.255:
                # Aged warm walnut-stained porch balustrades instead of stark bright white
                px[idx] *= 0.56
                px[idx + 1] *= 0.50
                px[idx + 2] *= 0.44

    img.pixels[:] = px
    img.update()
    # Resize atlas to max 1024px to keep cabin GLB super lean while staying crisp
    if w > 1024 or h > 1024:
        img.scale(1024, 1024)
    img.pack()
    log(f"Darkened plaster & balustrade regions on {img.name} ({img.size[0]}x{img.size[1]})")


def setup_cycles(scene: bpy.types.Scene) -> dict:
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.get_devices()
    info = {"mode": "CPU", "selected": []}
    for dt in ("ONEAPI", "CUDA", "OPTIX", "HIP"):
        try:
            prefs.compute_device_type = dt
            prefs.get_devices()
            matched = [d for d in prefs.devices if d.type == dt]
            if matched:
                for d in prefs.devices:
                    d.use = d.type == dt
                info = {"mode": f"GPU ({dt})", "selected": [d.name for d in matched]}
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
    scene.cycles.transparent_max_bounces = 4
    scene.cycles.sample_clamp_indirect = 8.0
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    return info


def main() -> None:
    if PROG_LOG.exists():
        PROG_LOG.unlink()
    log("Starting hero_cabin ingestion & Cycles UV1 bake")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    dev = setup_cycles(scene)
    log(f"Cycles device: {dev}")

    bpy.ops.import_scene.gltf(filepath=str(SRC_GLB))
    bpy.context.view_layer.update()

    # 1. Remove flat rectangular ground_plane mesh
    removed = []
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH" and ("ground_plane" in o.name.lower() or any(s.material and "matte_ground" in s.material.name.lower() for s in o.material_slots)):
            removed.append(o.name)
            bpy.data.objects.remove(o, do_unlink=True)
    log(f"Removed ground plane(s): {removed}")

    # 2. Darken plaster strip & white balustrades in atlas texture
    darken_atlas_plaster_and_balustrades()

    # 3. Parent-free uniform scale & shift so cabin ridge ~5.87m, body centered near origin, base y=0
    bpy.ops.object.select_all(action="DESELECT")
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    # Apply existing parent transforms first so scale/shift is unambiguous
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    for o in meshes:
        o.scale = (SCALE, SCALE, SCALE)
        o.location = (SHIFT_X, 0.0, 0.0)
    bpy.context.view_layer.update()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Seat base strictly at Z=0
    min_z = min(world_bbox(o)[0].z for o in meshes)
    for o in meshes:
        o.location.z -= min_z
    bpy.context.view_layer.update()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # 4. Measure exact Three.js Y-up anchors directly from shutter & porch bounds!
    def pair_center_and_size(l_name: str, r_name: str) -> dict | None:
        lo = bpy.data.objects.get(l_name)
        ro = bpy.data.objects.get(r_name)
        if not lo or not ro:
            return None
        lmin, lmax = world_bbox(lo)
        rmin, rmax = world_bbox(ro)
        # Span strictly BETWEEN the two shutters for the glass opening!
        if abs(lmax.y - rmin.y) > abs(lmax.x - rmin.x):
            y_lo, y_hi = min(lmax.y, rmax.y), max(lmin.y, rmin.y)
            cx = (lmin.x + rmax.x) * 0.5
            cy = (lmin.y + rmax.y) * 0.5
            cz = (lmin.z + rmax.z) * 0.5
            w = abs(y_hi - y_lo) if y_hi > y_lo else 0.72 * SCALE
        else:
            x_lo, x_hi = min(lmax.x, rmax.x), max(lmin.x, rmin.x)
            cx = (lmin.x + rmax.x) * 0.5
            cy = (lmin.y + rmax.y) * 0.5
            cz = (lmin.z + rmax.z) * 0.5
            w = abs(x_hi - x_lo) if x_hi > x_lo else 0.92 * SCALE
        h = max(lmax.z, rmax.z) - min(lmin.z, rmin.z)
        return {"center": b2t(cx, cy, cz), "width": round(w, 3), "height": round(h, 3)}

    porch_obj = bpy.data.objects.get("annex_porch_and_steps")
    pmin, pmax = world_bbox(porch_obj) if porch_obj else (Vector((-5, -3.5, 0)), Vector((-3, 2.5, 3)))
    win1 = pair_center_and_size("front_window_1_left_shutter", "front_window_1_right_shutter")
    win2 = pair_center_and_size("front_window_2_left_shutter", "front_window_2_right_shutter")
    win3 = pair_center_and_size("front_window_3_left_shutter", "front_window_3_right_shutter")
    win_attic = pair_center_and_size("front_attic_window_left_shutter", "front_attic_window_right_shutter")
    win_right = pair_center_and_size("right_window_left_shutter", "right_window_right_shutter")
    win_rear = pair_center_and_size("rear_window_left_shutter", "rear_window_right_shutter")
    win_annex = pair_center_and_size("annex_window_left_shutter", "annex_window_right_shutter")

    # Overall cabin body + left porch anchors (Three.js Y-up: front is +Z!)
    porch_front_z = round(-pmin.y, 3)
    porch_center_x = round((pmin.x + pmax.x) * 0.5, 3)
    anchors = {
        "scale": SCALE,
        "shiftX": SHIFT_X,
        "overall": {
            "min": b2t(min(world_bbox(o)[0].x for o in meshes), min(world_bbox(o)[0].y for o in meshes), 0.0),
            "max": b2t(max(world_bbox(o)[1].x for o in meshes), max(world_bbox(o)[1].y for o in meshes), max(world_bbox(o)[1].z for o in meshes)),
        },
        "porch": {
            "centerX": porch_center_x,
            "frontZ": porch_front_z,
            "deckY": round(0.54 * SCALE, 3),
            "doorCenter": [round(porch_center_x + 0.12, 3), round(1.52 * SCALE, 3), round(porch_front_z - 1.15, 3)],
            "plaquePos": [round(porch_center_x + 0.92, 3), round(1.78 * SCALE, 3), round(porch_front_z - 0.62, 3)],
            "lanternHook": [round(porch_center_x - 0.05, 3), round(2.96 * SCALE, 3), round(porch_front_z - 0.65, 3)],
            "stepFrontZ": round(porch_front_z + 0.15, 3),
        },
        "windows": {
            "front1": win1,
            "front2": win2,
            "front3": win3,
            "attic": win_attic,
            "right": win_right,
            "rear": win_rear,
            "annex": win_annex,
        },
    }
    ANCHORS_JSON.write_text(json.dumps(anchors, indent=2), encoding="utf-8")
    log(f"Measured anchors: porch={anchors['porch']}")

    # 5. Prepare UVMap (UV0) + BakeUV (UV1) across ALL opaque structural meshes
    opaque_names = {
        "izba_opaque_wood_and_stone",
        "chimney_mortar",
        "weathered_sheet_metal",
    }
    bake_objs = [o for o in meshes if any(s.material and s.material.name in opaque_names for s in o.material_slots)]
    for o in meshes:
        me = o.data
        if not me.uv_layers:
            me.uv_layers.new(name="UVMap")
        else:
            me.uv_layers[0].name = "UVMap"
        if "BakeUV" not in me.uv_layers:
            me.uv_layers.new(name="BakeUV")

    bpy.ops.object.select_all(action="DESELECT")
    for o in bake_objs:
        me = o.data
        me.uv_layers.active = me.uv_layers["BakeUV"]
        me.uv_layers["BakeUV"].active_render = True
        o.select_set(True)
    bpy.context.view_layer.objects.active = bake_objs[0]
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
    log(f"Unwrapped shared BakeUV across {len(bake_objs)} opaque cabin meshes")

    # 6. Night-mood Cycles lighting rig
    world = bpy.data.worlds.new("NightHeroCabin")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        r, g, b = hex_lin("#0d1a2e")
        bg.inputs["Color"].default_value = (r, g, b, 1.0)
        bg.inputs["Strength"].default_value = 0.42

    def add_pt(name: str, pt_t: list[float] | tuple[float, float, float], energy: float, hc: str, rad: float = 0.22) -> None:
        ld = bpy.data.lights.new(name, type="POINT")
        ld.energy = energy
        ld.color = hex_lin(hc)
        ld.shadow_soft_size = rad
        o = bpy.data.objects.new(name, ld)
        o.location = t2b(pt_t[0], pt_t[1], pt_t[2])
        scene.collection.objects.link(o)

    def add_area(name: str, pos_t: list[float], energy: float, hc: str, sx: float, sy: float, aim_t: list[float]) -> None:
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.color = hex_lin(hc)
        ld.shape = "RECTANGLE"
        ld.size = sx
        ld.size_y = sy
        o = bpy.data.objects.new(name, ld)
        p = t2b(pos_t[0], pos_t[1], pos_t[2])
        o.location = p
        o.rotation_euler = (t2b(aim_t[0], aim_t[1], aim_t[2]) - p).normalized().to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(o)

    # Warm 2500K lantern under left-side covered entry porch
    lh = anchors["porch"]["lanternHook"]
    add_pt("porch_lantern", [lh[0], lh[1] - 0.35, lh[2] + 0.15], 110.0, "#ff9944", 0.18)
    # Warm 2600K soft window spill lights in front of all 4 shuttered front windows
    for wn in ("front1", "front2", "front3", "attic"):
        w = anchors["windows"][wn]
        if w:
            cx, cy, cz = w["center"]
            add_area(f"win_{wn}", [cx, cy, cz + 0.18], 75.0 if wn != "attic" else 42.0, "#ffa048", w["width"] * 0.9, w["height"] * 0.85, [cx, cy - 0.3, cz + 2.4])
    # Warm 2200K campfire bounce from right clearing
    add_pt("campfire_bounce", [4.2, 0.85, 6.4], 90.0, "#ff7830", 0.5)
    # Subtle cool moonlight rim from upper-right
    add_pt("moon_rim", [14.0, 12.0, 8.0], 260.0, "#7ca8df", 2.5)

    # Ground bounce plane (excluded from export)
    bpy.ops.mesh.primitive_plane_add(size=32.0, location=(0, 0, -0.02))
    gnd = bpy.context.active_object
    gnd.name = "temp_ground_bounce"
    gmat = bpy.data.materials.new("temp_ground_mat")
    gmat.use_nodes = True
    gmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*hex_lin("#231e19"), 1.0)
    gnd.data.materials.append(gmat)

    # 7. Bake 2048x2048 DIFFUSE pure lightmap
    bake_img = bpy.data.images.new("BakedHeroCabin2K", width=LM_RES, height=LM_RES, alpha=False, float_buffer=True)
    bake_mats = set()
    for o in bake_objs:
        for s in o.material_slots:
            if s.material and s.material.name in opaque_names:
                bake_mats.add(s.material)
    for m in bake_mats:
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

    bpy.ops.object.select_all(action="DESELECT")
    for o in bake_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = bake_objs[0]

    t0 = time.perf_counter()
    log(f"Baking 2048x2048 DIFFUSE lightmap (samples={SAMPLES})...")
    bpy.ops.object.bake(type="DIFFUSE", margin=10, margin_type="EXTEND", use_clear=True, uv_layer="BakeUV")
    dt = time.perf_counter() - t0
    log(f"Bake finished in {dt:.2f}s")

    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    bake_img.save_render(str(LM_PNG), scene=scene)

    ff = shutil.which("ffmpeg")
    if not ff:
        found = list((Path.home() / "AppData/Local/Microsoft/WinGet/Packages").glob("**/ffmpeg.exe"))
        if found:
            ff = str(found[0])
    if ff:
        subprocess.run(
            [ff, "-y", "-i", str(LM_PNG), "-c:v", "libwebp", "-quality", "88", "-compression_level", "6", str(LM_WEBP)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        shutil.copy2(LM_WEBP, PUB_LM_WEBP)
        log(f"Encoded {PUB_LM_WEBP.name} ({PUB_LM_WEBP.stat().st_size / 1024:.1f} KB)")

    # Remove BakeTarget nodes, remove temp ground, restore UVMap as active UV0
    for m in bake_mats:
        tgt = m.node_tree.nodes.get("BakeTarget")
        if tgt:
            m.node_tree.nodes.remove(tgt)
    bpy.data.objects.remove(gnd, do_unlink=True)
    for o in meshes:
        o.data.uv_layers["UVMap"].active = True
        o.data.uv_layers["UVMap"].active_render = True

    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.export_scene.gltf(
        filepath=str(RAW_OUT),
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
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_OUT))
    log(f"Exported {RAW_OUT.name} ({RAW_OUT.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        (OUT_DIR / "hero_cabin_error.log").write_text(traceback.format_exc(), encoding="utf-8")
        raise
