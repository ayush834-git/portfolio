import json
import math
import os
import traceback
import bmesh
import bpy
from mathutils import Matrix, Vector

repo = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
log_path = os.path.join(repo, "blender", "watchtower_v47.log")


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
    out_raw = os.path.join(repo, "blender", "watchtower_v47_raw.glb")
    out_lm_png = os.path.join(repo, "blender", "baked_watchtower_ao_2k.png")
    out_report = os.path.join(repo, "blender", "watchtower_v47_report.json")

    bpy.ops.import_scene.gltf(filepath=in_glb)
    bpy.context.view_layer.update()

    for o in list(bpy.data.objects):
        if o.type == "MESH":
            flatten_to_world(o)

    tower_obj = bpy.data.objects.get("Abandoned watchtower_Material.001_0")
    ladder_obj = bpy.data.objects.get("Ladder_Material.001_0")
    assert tower_obj is not None and ladder_obj is not None

    t_min, t_max = world_bbox(tower_obj)
    l_min, l_max = world_bbox(ladder_obj)

    for obj in list(bpy.data.objects):
        if obj.name in {
            "Plane__0",
            "Broken wood board_Material.001_0",
            "Broken fence post_Material.001_0",
            "Ladder_Material.001_0",
        } or obj.type == "EMPTY":
            bpy.data.objects.remove(obj, do_unlink=True)

    TARGET_H = 14.5
    scale = TARGET_H / (t_max.z - t_min.z)
    cx = (t_min.x + t_max.x) * 0.5
    cy = (t_min.y + t_max.y) * 0.5
    cz = t_min.z

    me = tower_obj.data
    for v in me.vertices:
        v.co.x = (v.co.x - cx) * scale
        v.co.y = (v.co.y - cy) * scale
        v.co.z = (v.co.z - cz) * scale
    me.update()
    bpy.context.view_layer.update()

    stair_cx = ((l_min.x + l_max.x) * 0.5 - cx) * scale
    stair_top_y = (l_max.y - cy) * scale + 0.08
    deck_z = (l_max.z - cz) * scale - 0.14
    balcony_pts = [v.co for v in me.vertices if deck_z - 0.65 < v.co.z < deck_z + 0.45 and v.co.y < stair_top_y + 1.2]
    if balcony_pts:
        deck_z = sorted(p.z for p in balcony_pts)[len(balcony_pts) // 2]

    # 1. Remove jagged low-poly roof spikes from raw tower & replace with clean overhanging cedar eaves!
    bm_t = bmesh.new()
    bm_t.from_mesh(me)
    bm_t.faces.ensure_lookup_table()
    roof_cut_z = 10.65
    # Measure cab top wall bounds cleanly (below jagged roof layer)
    cab_pts = [v.co for v in bm_t.verts if 8.4 < v.co.z < 10.6 and v.co.y > -3.6]
    cab_x0 = min(p.x for p in cab_pts) if cab_pts else -3.0
    cab_x1 = max(p.x for p in cab_pts) if cab_pts else 3.0
    cab_y0 = min(p.y for p in cab_pts) if cab_pts else -2.9
    cab_y1 = max(p.y for p in cab_pts) if cab_pts else 3.0
    cab_cx = (cab_x0 + cab_x1) * 0.5
    cab_cy = (cab_y0 + cab_y1) * 0.5
    cab_w = cab_x1 - cab_x0
    cab_d = cab_y1 - cab_y0

    # Delete ONLY faces whose centroid sits above the flat eave line AND extends sloppily outward
    # (preserves gable triangular walls inside cab_w/cab_d, trims jagged overhanging planks!)
    to_del = []
    for f in bm_t.faces:
        fc = f.calc_center_median()
        if fc.z > roof_cut_z:
            # Keep strictly vertical gable triangle walls (|n.z| < 0.35) inside cab footprint;
            # delete ALL original crooked/sloped roof planks & outward spikes!
            if abs(f.normal.z) < 0.35 and fc.y > cab_y0 + 0.12 and fc.y < cab_y1 - 0.12 and abs(fc.x - cab_cx) < cab_w * 0.49:
                continue
            to_del.append(f)
    bmesh.ops.delete(bm_t, geom=to_del, context="FACES")
    bm_t.to_mesh(me)
    bm_t.free()
    me.update()

    # Clean unified material slot (Three.js applies Poly Haven weathered_brown_planks PBR on UV0 + baked AO on UV1!)
    cedar_mat = bpy.data.materials.new("WatchtowerCedar")
    cedar_mat.use_nodes = True
    bsdf = next(n for n in cedar_mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.34, 0.24, 0.16, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.86
    me.materials.clear()
    me.materials.append(cedar_mat)

    # 2. Build clean weathered overhanging gable roof + fascia bargeboards + ridge beam + rafters
    bm_r = bmesh.new()

    def add_box(bm, center: Vector, size: Vector, rot_x=0.0, rot_y=0.0):
        m = (
            Matrix.Translation(center)
            @ Matrix.Rotation(rot_y, 4, "Y")
            @ Matrix.Rotation(rot_x, 4, "X")
            @ Matrix.Diagonal((size.x, size.y, size.z, 1.0))
        )
        bmesh.ops.create_cube(bm, size=1.0, matrix=m)

    eave_z = 10.72
    ridge_z = 14.32
    roof_rise = ridge_z - eave_z
    half_span = cab_w * 0.5 + 0.85
    slope_ang = math.atan2(roof_rise, cab_w * 0.5)
    slope_len = half_span / math.cos(slope_ang)
    roof_len_y = cab_d + 2.05  # generous clean front overhang framing warm lookout lantern!
    roof_cy = cab_cy - 0.35

    for side in (-1, 1):
        cx_s = cab_cx + side * math.cos(slope_ang) * (slope_len * 0.5)
        cz_s = ridge_z - math.sin(slope_ang) * (slope_len * 0.5)
        # Main clean thick weathered cedar roof slope
        add_box(bm_r, Vector((cx_s, roof_cy, cz_s)), Vector((slope_len, roof_len_y, 0.16)), rot_y=side * slope_ang)
        # Subtle layered roof plank ridges running front-to-back (clean architectural texture, zero spikes!)
        for p in range(5):
            u = (p + 0.5) / 5.0
            px = cab_cx + side * (u * (half_span - 0.15))
            pz = ridge_z - (u * (half_span - 0.15)) * math.tan(slope_ang) + 0.09
            add_box(bm_r, Vector((px, roof_cy, pz)), Vector((slope_len / 5.2, roof_len_y + 0.06, 0.055)), rot_y=side * slope_ang)
        # Clean front & rear bargeboards (fascia trim) framing the gable face
        for end_y in (roof_cy - roof_len_y * 0.5 + 0.06, roof_cy + roof_len_y * 0.5 - 0.06):
            add_box(bm_r, Vector((cx_s, end_y, cz_s - 0.06)), Vector((slope_len + 0.08, 0.12, 0.28)), rot_y=side * slope_ang)
        # Exposed rafter tails tucked cleanly underneath
        for ry_i in range(4):
            ry = roof_cy - roof_len_y * 0.44 + ry_i * (roof_len_y * 0.88 / 3.0)
            add_box(bm_r, Vector((cx_s, ry, cz_s - 0.14)), Vector((slope_len - 0.05, 0.13, 0.15)), rot_y=side * slope_ang)
    # Clean ridge beam & top cap
    add_box(bm_r, Vector((cab_cx, roof_cy, ridge_z + 0.06)), Vector((0.36, roof_len_y + 0.16, 0.20)))
    # Front gable beam collar tying the front lantern hook cleanly
    lantern_mount_y = roof_cy - roof_len_y * 0.5 + 0.35
    add_box(bm_r, Vector((stair_cx, lantern_mount_y, eave_z + 0.18)), Vector((0.18, 0.18, 0.18)))

    roof_mesh = bpy.data.meshes.new("WatchtowerRoofMesh")
    bm_r.to_mesh(roof_mesh)
    bm_r.free()
    roof_mesh.materials.append(cedar_mat)
    roof_obj = bpy.data.objects.new("WatchtowerRoof", roof_mesh)
    bpy.context.scene.collection.objects.link(roof_obj)

    # 3. Build matching weathered X-braced wooden staircase
    stair_w = 1.48
    stair_run = deck_z * 1.15
    stair_bot_y = stair_top_y - stair_run
    num_steps = 22
    rail_h = 1.04

    bm_s = bmesh.new()

    def add_beam(p0: Vector, p1: Vector, width: float, depth: float):
        mid = (p0 + p1) * 0.5
        diff = p1 - p0
        if diff.length < 0.001:
            return
        ang = math.atan2(diff.z, diff.y)
        add_box(bm_s, mid, Vector((width, diff.length, depth)), rot_x=ang)

    tread_d = (stair_run / num_steps) * 1.12
    for i in range(num_steps):
        u = (i + 0.5) / num_steps
        y = stair_bot_y + u * stair_run
        z = (i + 1) / num_steps * deck_z - 0.04
        add_box(bm_s, Vector((stair_cx, y, z)), Vector((stair_w, tread_d, 0.085)))

    for side in (-1, 1):
        sx = stair_cx + side * (stair_w * 0.5 + 0.07)
        p_bot = Vector((sx, stair_bot_y, 0.0))
        p_top = Vector((sx, stair_top_y, deck_z))
        add_beam(p_bot + Vector((0, 0, -0.05)), p_top + Vector((0, 0, -0.05)), 0.14, 0.34)
        add_beam(p_bot + Vector((0, 0, rail_h)), p_top + Vector((0, 0, rail_h)), 0.11, 0.095)
        add_beam(p_bot + Vector((0, 0, rail_h * 0.5)), p_top + Vector((0, 0, rail_h * 0.5)), 0.08, 0.075)
        post_pts = []
        for k in range(5):
            u = k / 4.0
            py = stair_bot_y + u * stair_run
            pz = u * deck_z
            add_box(bm_s, Vector((sx, py, pz + rail_h * 0.5 - 0.04)), Vector((0.125, 0.125, rail_h + 0.12)))
            post_pts.append((py, pz))
        for k in range(4):
            y0, z0 = post_pts[k]
            y1, z1 = post_pts[k + 1]
            add_beam(Vector((sx, y0, z0 + 0.06)), Vector((sx, y1, z1 + rail_h - 0.06)), 0.058, 0.078)
            add_beam(Vector((sx, y0, z0 + rail_h - 0.06)), Vector((sx, y1, z1 + 0.06)), 0.058, 0.078)

    add_box(bm_s, Vector((stair_cx, stair_bot_y - 0.46, 0.03)), Vector((stair_w + 0.42, 0.96, 0.08)))
    for side in (-1, 1):
        sx = stair_cx + side * (stair_w * 0.5 + 0.07)
        mid_y = stair_bot_y + stair_run * 0.55
        mid_z = deck_z * 0.55
        add_box(bm_s, Vector((sx, mid_y, mid_z * 0.5)), Vector((0.18, 0.18, mid_z)))
        add_box(bm_s, Vector((sx, stair_top_y - 0.12, deck_z * 0.5)), Vector((0.18, 0.18, deck_z)))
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
    bm_s.to_mesh(stair_mesh)
    bm_s.free()
    stair_mesh.materials.append(cedar_mat)
    stair_obj = bpy.data.objects.new("WatchtowerStairs", stair_mesh)
    bpy.context.scene.collection.objects.link(stair_obj)

    # 4. World-scale cubic box UV0 projection across ALL 3 meshes (rich consistent plank tiling!)
    objs = [tower_obj, roof_obj, stair_obj]
    uv_scale = 0.44  # ~2.27m per Poly Haven wood plank tile
    for o in objs:
        m = o.data
        # Ensure UV0 is first and clean
        while len(m.uv_layers) > 0:
            m.uv_layers.remove(m.uv_layers[0])
        uv0 = m.uv_layers.new(name="UVMap")
        bm = bmesh.new()
        bm.from_mesh(m)
        bm.normal_update()
        uvl = bm.loops.layers.uv.verify()
        for f in bm.faces:
            n = f.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for loop in f.loops:
                co = loop.vert.co
                if ax >= ay and ax >= az:
                    loop[uvl].uv = (co.y * uv_scale, co.z * uv_scale)
                elif ay >= ax and ay >= az:
                    loop[uvl].uv = (co.x * uv_scale, co.z * uv_scale)
                else:
                    loop[uvl].uv = (co.x * uv_scale, co.y * uv_scale)
        bm.to_mesh(m)
        bm.free()
        m.update()

    # 5. Join-free multi-object non-overlapping BakeUV (UV1) for Cycles 2K AO + moonlight/lantern bounce!
    for o in objs:
        o.data.uv_layers.new(name="BakeUV")
        o.data.uv_layers["BakeUV"].active = True
        o.data.uv_layers["UVMap"].active_render = True

    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = tower_obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.012, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=0.008)
    bpy.ops.object.mode_set(mode="OBJECT")

    # 6. Configure Cycles (ONEAPI GPU on Intel Arc 130T) + subtle moonlight + 2500K lookout lantern rig!
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.get_devices()
    use_gpu = False
    for dev_type in ("ONEAPI", "CUDA", "OPTIX", "HIP"):
        try:
            prefs.compute_device_type = dev_type
            prefs.get_devices()
            matched = [d for d in prefs.devices if d.type == dev_type]
            if matched:
                for d in prefs.devices:
                    d.use = d.type == dev_type
                use_gpu = True
                break
        except Exception:
            continue
    scene.cycles.device = "GPU" if use_gpu else "CPU"
    scene.cycles.samples = 64
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 3
    scene.world = bpy.data.worlds.new("MoonWorld")
    scene.world.use_nodes = True
    bg = next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.28, 0.38, 0.56, 1.0)
    bg.inputs["Strength"].default_value = 0.85

    # Cool silver moonlight key grazing front balcony & stair treads
    moon_data = bpy.data.lights.new("MoonRim", type="SUN")
    moon_data.energy = 1.6
    moon_data.color = (0.70, 0.82, 1.0)
    moon_data.angle = math.radians(4.0)
    moon_obj = bpy.data.objects.new("MoonRim", moon_data)
    moon_obj.rotation_euler = (math.radians(48), math.radians(-18), math.radians(-30))
    scene.collection.objects.link(moon_obj)

    # Warm 2500K lookout lantern hanging cleanly below the front gable eave
    lantern_pos = Vector((stair_cx, lantern_mount_y, eave_z - 0.65))
    lnt_data = bpy.data.lights.new("LookoutLantern", type="POINT")
    lnt_data.energy = 260.0
    lnt_data.color = (1.0, 0.62, 0.28)
    lnt_data.shadow_soft_size = 0.35
    lnt_obj = bpy.data.objects.new("LookoutLantern", lnt_data)
    lnt_obj.location = lantern_pos
    scene.collection.objects.link(lnt_obj)

    # Bake pure DIFFUSE lighting (direct + indirect, color=False -> lightMap multiplying Three.js cedar PBR!)
    lm_img = bpy.data.images.new("WatchtowerLM", width=1024, height=1024, alpha=False, float_buffer=False)
    lm_img.colorspace_settings.name = "sRGB"
    nt = cedar_mat.node_tree
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = lm_img
    nt.nodes.active = tex_node
    for n in nt.nodes:
        n.select = (n == tex_node)

    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    scene.render.bake.margin = 6
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = tower_obj
    bpy.ops.object.bake(type="DIFFUSE")

    lm_img.filepath_raw = out_lm_png
    lm_img.file_format = "PNG"
    lm_img.save()

    # Remove temporary bake image node so clean GLB exports ONLY UV0 + UV1 + cedar_mat slot
    nt.nodes.remove(tex_node)

    # Make UVMap active again before export (TEXCOORD_0 = UVMap, TEXCOORD_1 = BakeUV)
    for o in objs:
        o.data.uv_layers["UVMap"].active = True
        o.data.uv_layers["UVMap"].active_render = True

    total_tris = 0
    for o in objs:
        o.data.calc_loop_triangles()
        total_tris += len(o.data.loop_triangles)

    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=out_raw,
        export_format="GLB",
        use_selection=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )

    def b2t(x, y, z):
        return [round(x, 3), round(z, 3), round(-y, 3)]

    report = {
        "blender_version": bpy.app.version_string,
        "gpu_used": use_gpu,
        "total_tris": total_tris,
        "raw_glb_kb": round(os.path.getsize(out_raw) / 1024, 1),
        "three_js_local": {
            "total_height": TARGET_H,
            "deck_y": round(deck_z, 3),
            "stair_center_x": round(stair_cx, 3),
            "stair_width": round(stair_w, 3),
            "stair_base": b2t(stair_cx, stair_bot_y, 0.0),
            "stair_top": b2t(stair_cx, stair_top_y, deck_z),
            "lantern_pos": b2t(lantern_pos.x, lantern_pos.y, lantern_pos.z),
            "eave_z_blender": round(eave_z, 3),
            "balcony_front_z": round(-stair_top_y, 3),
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
