import json
import math
import os
import traceback
import bmesh
import bpy
from mathutils import Matrix, Vector

repo = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
log_path = os.path.join(repo, "blender", "watchtower_process.log")


def world_bbox(obj):
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    return (
        Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
        Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))),
    )


def flatten_to_world(obj):
    mw = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = mw
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def run():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    in_glb = os.path.join(repo, "blender", "raw", "hero_watchtower.glb")
    out_raw = os.path.join(repo, "blender", "watchtower_processed_raw.glb")
    out_report = os.path.join(repo, "blender", "watchtower_process_report.json")
    tex_out = os.path.join(repo, "blender", "watchtower_wood_1k.png")

    bpy.ops.import_scene.gltf(filepath=in_glb)
    bpy.context.view_layer.update()

    # Flatten every mesh out of glTF parent empties so world coords match Blender vertices 1:1!
    for o in list(bpy.data.objects):
        if o.type == "MESH":
            flatten_to_world(o)

    tower_obj = bpy.data.objects.get("Abandoned watchtower_Material.001_0")
    ladder_obj = bpy.data.objects.get("Ladder_Material.001_0")
    assert tower_obj is not None and ladder_obj is not None, "Missing tower or ladder!"

    # Measure EXACT ladder top attachment & tower bounds BEFORE removing ladder
    t_min, t_max = world_bbox(tower_obj)
    l_min, l_max = world_bbox(ladder_obj)

    # Remove ground quad, loose debris, and vertical ladder
    drop_names = {
        "Plane__0",
        "Broken wood board_Material.001_0",
        "Broken fence post_Material.001_0",
        "Ladder_Material.001_0",
    }
    for obj in list(bpy.data.objects):
        if obj.name in drop_names or obj.type == "EMPTY":
            bpy.data.objects.remove(obj, do_unlink=True)

    # Compute uniform scale -> total height 14.5 m, bottom-center of tower at (0, 0, 0)
    TARGET_H = 14.5
    raw_h = t_max.z - t_min.z
    scale = TARGET_H / raw_h
    cx = (t_min.x + t_max.x) * 0.5
    cy = (t_min.y + t_max.y) * 0.5
    cz = t_min.z

    me = tower_obj.data
    for v in me.vertices:
        v.co.x = (v.co.x - cx) * scale
        v.co.y = (v.co.y - cy) * scale
        v.co.z = (v.co.z - cz) * scale
    me.update()

    # Transform exact ladder attachment coordinates into the same normalized space!
    stair_cx = ((l_min.x + l_max.x) * 0.5 - cx) * scale
    stair_top_y = (l_max.y - cy) * scale + 0.08  # slightly tucked onto front balcony edge
    deck_z = (l_max.z - cz) * scale - 0.14      # flush with top deck planks (slightly below rail posts)
    # Verify actual scaled tower bounds & roof overhang
    nt_min, nt_max = world_bbox(tower_obj)
    # Measure exact balcony deck floor top inside front zone
    balcony_pts = [v.co for v in me.vertices if deck_z - 0.65 < v.co.z < deck_z + 0.45 and v.co.y < stair_top_y + 1.2]
    if balcony_pts:
        deck_z = sorted(p.z for p in balcony_pts)[len(balcony_pts) // 2]

    # Build matching weathered wooden staircase + X-braced timber railings!
    stair_w = 1.48
    stair_run = deck_z * 1.15
    stair_bot_y = stair_top_y - stair_run
    num_steps = 22
    rail_h = 1.04

    mat = tower_obj.data.materials[0]
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    def add_box(center: Vector, size: Vector, rot_x=0.0):
        m = (
            Matrix.Translation(center)
            @ Matrix.Rotation(rot_x, 4, "X")
            @ Matrix.Diagonal((size.x, size.y, size.z, 1.0))
        )
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
        vert_set = set(ret["verts"])
        bm.normal_update()
        for f in bm.faces:
            if all(v in vert_set for v in f.verts):
                n = f.normal
                for loop in f.loops:
                    co = loop.vert.co
                    if abs(n.x) > 0.6:
                        loop[uv_layer].uv = (co.y * 0.25, co.z * 0.25)
                    elif abs(n.y) > 0.6:
                        loop[uv_layer].uv = (co.x * 0.25, co.z * 0.25)
                    else:
                        loop[uv_layer].uv = (co.x * 0.25, co.y * 0.25)

    def add_beam(p0: Vector, p1: Vector, width: float, depth: float):
        mid = (p0 + p1) * 0.5
        diff = p1 - p0
        length = diff.length
        if length < 0.001:
            return
        ang = math.atan2(diff.z, diff.y)
        add_box(mid, Vector((width, length, depth)), rot_x=ang)

    # Treads
    tread_d = (stair_run / num_steps) * 1.12
    for i in range(num_steps):
        u = (i + 0.5) / num_steps
        y = stair_bot_y + u * stair_run
        z = (i + 1) / num_steps * deck_z - 0.04
        add_box(Vector((stair_cx, y, z)), Vector((stair_w, tread_d, 0.08)))

    # Stringers, posts, handrails, mid-rails, X-braces
    for side in (-1, 1):
        sx = stair_cx + side * (stair_w * 0.5 + 0.07)
        p_bot = Vector((sx, stair_bot_y, 0.0))
        p_top = Vector((sx, stair_top_y, deck_z))
        add_beam(p_bot + Vector((0, 0, -0.05)), p_top + Vector((0, 0, -0.05)), 0.14, 0.34)
        add_beam(p_bot + Vector((0, 0, rail_h)), p_top + Vector((0, 0, rail_h)), 0.11, 0.09)
        add_beam(p_bot + Vector((0, 0, rail_h * 0.5)), p_top + Vector((0, 0, rail_h * 0.5)), 0.08, 0.07)
        post_pts = []
        for k in range(5):
            u = k / 4.0
            py = stair_bot_y + u * stair_run
            pz = u * deck_z
            add_box(Vector((sx, py, pz + rail_h * 0.5 - 0.04)), Vector((0.12, 0.12, rail_h + 0.12)))
            post_pts.append((py, pz))
        for k in range(4):
            y0, z0 = post_pts[k]
            y1, z1 = post_pts[k + 1]
            add_beam(Vector((sx, y0, z0 + 0.06)), Vector((sx, y1, z1 + rail_h - 0.06)), 0.055, 0.075)
            add_beam(Vector((sx, y0, z0 + rail_h - 0.06)), Vector((sx, y1, z1 + 0.06)), 0.055, 0.075)

    # Bottom landing pad + support legs + cross X-brace
    add_box(Vector((stair_cx, stair_bot_y - 0.46, 0.03)), Vector((stair_w + 0.42, 0.96, 0.08)))
    for side in (-1, 1):
        sx = stair_cx + side * (stair_w * 0.5 + 0.07)
        mid_y = stair_bot_y + stair_run * 0.55
        mid_z = deck_z * 0.55
        add_box(Vector((sx, mid_y, mid_z * 0.5)), Vector((0.18, 0.18, mid_z)))
        add_box(Vector((sx, stair_top_y - 0.12, deck_z * 0.5)), Vector((0.18, 0.18, deck_z)))
    add_beam(
        Vector((stair_cx - stair_w * 0.5, stair_top_y - 0.12, 0.25)),
        Vector((stair_cx + stair_w * 0.5, stair_top_y - 0.12, deck_z - 0.35)),
        0.12, 0.12,
    )
    add_beam(
        Vector((stair_cx + stair_w * 0.5, stair_top_y - 0.12, 0.25)),
        Vector((stair_cx - stair_w * 0.5, stair_top_y - 0.12, deck_z - 0.35)),
        0.12, 0.12,
    )

    stair_mesh = bpy.data.meshes.new("WatchtowerStairsMesh")
    bm.to_mesh(stair_mesh)
    bm.free()
    stair_mesh.materials.append(mat)
    stair_obj = bpy.data.objects.new("WatchtowerStairs", stair_mesh)
    bpy.context.scene.collection.objects.link(stair_obj)

    # Downscale Image_0 -> 1024x1024 and weather/darken slightly (~0.78 linear)
    for img in bpy.data.images:
        if img.size[0] >= 512:
            if img.size[0] > 1024 or img.size[1] > 1024:
                img.scale(1024, 1024)
            px = list(img.pixels)
            dark = [px[i] * 0.78 if (i % 4 != 3) else px[i] for i in range(len(px))]
            img.pixels[:] = dark
            img.filepath_raw = tex_out
            img.file_format = "PNG"
            img.save()
            img.pack()

    if mat and mat.use_nodes:
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf:
            bsdf.inputs["Roughness"].default_value = 0.88
            if "Metallic" in bsdf.inputs:
                bsdf.inputs["Metallic"].default_value = 0.0

    total_tris = 0
    for o in (tower_obj, stair_obj):
        o.data.calc_loop_triangles()
        total_tris += len(o.data.loop_triangles)

    bpy.ops.export_scene.gltf(
        filepath=out_raw,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=80,
    )

    def b2t(x, y, z):
        return [round(x, 3), round(z, 3), round(-y, 3)]

    report = {
        "blender_version": bpy.app.version_string,
        "scale": round(scale, 4),
        "total_tris": total_tris,
        "raw_glb_kb": round(os.path.getsize(out_raw) / 1024, 1),
        "tower_bbox_z": [round(nt_min.z, 3), round(nt_max.z, 3)],
        "tower_bbox_y": [round(nt_min.y, 3), round(nt_max.y, 3)],
        "three_js_local": {
            "total_height": TARGET_H,
            "deck_y": round(deck_z, 3),
            "stair_center_x": round(stair_cx, 3),
            "stair_width": round(stair_w, 3),
            "stair_base": b2t(stair_cx, stair_bot_y, 0.0),
            "stair_top": b2t(stair_cx, stair_top_y, deck_z),
            "deck_stand_overlook": b2t(stair_cx, stair_top_y + 0.55, deck_z + 1.65),
            "deck_stand_sky": b2t(stair_cx, stair_top_y - 0.15, deck_z + 1.72),
            "raw_ladder_top_y": round(stair_top_y, 3),
        },
    }
    with open(out_report, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)


try:
    run()
    with open(log_path, "w", encoding="utf-8") as lf:
        lf.write("OK\n")
except Exception:
    with open(log_path, "w", encoding="utf-8") as lf:
        lf.write(traceback.format_exc())
    raise
