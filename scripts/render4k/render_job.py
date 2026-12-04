"""Render a render-job.json with Blender Cycles, headless.

    blender --background --factory-startup --disable-autoexec --python-exit-code 1 \
        --python scripts/render4k/render_job.py -- out/meharry/render-job.json

Also runs under the `bpy` Python module (pinned: Blender 4.5 LTS):

    python scripts/render4k/render_job.py -- out/meharry/render-job.json --scale 0.25 --samples 32

The job file is in feet, in the plan's local frame (east, north, up). Blender
works in metres; this file converts once, here. The scene.glb beside the job
is in metres, y up, as the glTF format requires; Blender's importer turns it
to z up, which is the plan's frame again.

Before anything is rendered the scene is checked against the job: the file's
hash, the mesh list, the model's extent on all three axes, one known
dimension, and where each camera puts the job's anchor points. A failed check
stops the run with a non-zero exit code. Writes <camera>.png for each camera
and render-report.json (in feet and pixels) beside the job.
"""
import argparse
import hashlib
import json
import math
import os
import sys
import time
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

FT = 0.3048
PIN = (4, 5)
BOUNDS_TOL_FT = 0.05
PIXEL_TOL = 2.0          # at 1920 by 1080
REPO = Path(__file__).resolve().parents[2]
ASSET_CATALOG = REPO / "src/features/site-plan/render3d/siteAssets.json"
SITE_TEXTURES = REPO / "public/textures/site"


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("job")
    p.add_argument("--scale", type=float, default=1.0, help="fraction of the job's resolution (a smoke run uses 0.125)")
    p.add_argument("--samples", type=int, default=256)
    p.add_argument("--device", choices=["CPU", "OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"], default="CPU")
    p.add_argument("--threads", type=int, default=0, help="CPU thread count, or 0 for automatic")
    p.add_argument("--adaptive-threshold", type=float, default=0.025)
    p.add_argument("--require-version", default="", help="exact Blender patch for a deployment")
    p.add_argument("--cameras", default="", help="comma list of camera ids; default all")
    p.add_argument("--preset", default="", choices=["", "gray-pass", "daylight"], help="default: the job's own")
    p.add_argument("--assets", default="", help="the render kit's cache (fetch_assets.py); default: out/assets when it exists")
    p.add_argument("--check-only", action="store_true", help="run the checks, render nothing")
    p.add_argument("--exr", action="store_true", help="also write a half-float linear EXR master")
    p.add_argument("--region", default="", help="render only this part of the frame, x0,y0,x1,y1 in pixels of the full "
                   "resolution from the top left (a 100%% crop for an A/B without a full still); the file is named <camera>-region.png")
    p.add_argument("--allow-version", action="store_true", help="run on a Blender other than the pinned 4.5 LTS")
    return p.parse_args(argv)


def m(v_ft):
    return Vector((v_ft[0] * FT, v_ft[1] * FT, v_ft[2] * FT))


def load_scene(job, job_dir, failures):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    glb = os.path.join(job_dir, job["glb"]["file"])
    with open(glb, "rb") as f:
        digest = hashlib.sha256(f.read()).hexdigest()
    if digest != job["glb"]["sha256"]:
        failures.append(f"scene.glb hash {digest[:12]} is not the job's {job['glb']['sha256'][:12]}")
    bpy.ops.import_scene.gltf(filepath=glb)
    meshes = {o.get("id") or o.name: o for o in bpy.context.scene.objects if o.type == "MESH"}
    want = {g["id"] for g in job["mesh_groups"]}
    missing, extra = sorted(want - set(meshes)), sorted(set(meshes) - want)
    if missing or extra:
        failures.append(f"mesh list differs: missing {missing[:5]}, unexpected {extra[:5]}")
    return meshes


def world_bounds(objs):
    lo, hi = Vector((1e30,) * 3), Vector((-1e30,) * 3)
    for o in objs:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
    return lo, hi


def check_geometry(job, meshes, report, failures):
    lo, hi = world_bounds(meshes.values())
    got = {"min": [round(v / FT, 3) for v in lo], "max": [round(v / FT, 3) for v in hi]}
    got["size"] = [round(got["max"][i] - got["min"][i], 3) for i in range(3)]
    want = job["bounds_ft"]
    worst = max(abs(got[k][i] - want[k][i]) for k in ("min", "max") for i in range(3))
    report["bounds_ft"] = {"job": want, "blender": got, "worst_difference_ft": round(worst, 4), "axes": ["east", "north", "up"]}
    if worst > BOUNDS_TOL_FT:
        failures.append(f"model extent differs from the job by {worst:.3f} ft")
    known = job.get("known")
    if known:
        own = [o for k, o in meshes.items() if k.startswith(known["mesh_prefix"])]
        if not own:
            failures.append(f"no mesh for {known['mesh_prefix']}")
        else:
            klo, khi = world_bounds(own)
            got = [round(khi.z / FT, 3), round((khi.x - klo.x) / FT, 3), round((khi.y - klo.y) / FT, 3)]
            want = [known["top_ft"], known["span_ft"][0], known["span_ft"][1]]
            report["known_dimensions"] = {"what": f"building {known['id']}: top, extent east, extent north", "job_ft": want, "blender_ft": got}
            if max(abs(a - b) for a, b in zip(got, want)) > BOUNDS_TOL_FT:
                failures.append(f"building {known['id']} measures {got} ft in Blender, {want} ft in the job")

def make_camera(spec):
    data = bpy.data.cameras.new(spec["id"])
    data.sensor_fit = "HORIZONTAL"
    data.sensor_width = spec["sensor_width_mm"]
    data.lens = spec["focal_length_mm"]
    data.shift_x = 0.0
    data.shift_y = spec["shift_y"]
    data.clip_start = spec["clip_ft"][0] * FT
    data.clip_end = spec["clip_ft"][1] * FT
    cam = bpy.data.objects.new(spec["id"], data)
    bpy.context.scene.collection.objects.link(cam)
    pos, target = m(spec["position_ft"]), m(spec["target_ft"])
    cam.location = pos
    cam.rotation_euler = (target - pos).to_track_quat("-Z", "Y").to_euler()
    return cam


def check_anchors(job, cams, report, failures):
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 1920, 1080, 100
    bpy.context.view_layer.update()
    out = {}
    live = {}
    for cid, cam in cams.items():
        spec = next(c for c in job["cameras"] if c["id"] == cid)
        w, h = spec["resolution"] if cid == "live-view" else (1920, 1080)
        scene.render.resolution_x, scene.render.resolution_y = w, h
        bpy.context.view_layer.update()
        worst, rows = 0.0, []
        for a in job["anchors"]:
            exp = a["expected_px"].get(cid)
            if exp is None:
                continue
            ndc = world_to_camera_view(scene, cam, m(a["position_ft"]))
            px = [ndc.x * w, (1 - ndc.y) * h]
            err = math.hypot(px[0] - exp[0], px[1] - exp[1])
            worst = max(worst, err)
            rows.append({"id": a["id"], "browser_px": exp, "blender_px": [round(px[0], 2), round(px[1], 2)], "error_px": round(err, 3)})
        result = live if cid == "live-view" else out
        result[cid] = {"resolution": [w, h], "points": len(rows), "worst_error_px": round(worst, 3), "tolerance_px": PIXEL_TOL, "rows": rows}
        if worst > PIXEL_TOL:
            failures.append(f"camera {cid}: an anchor lands {worst:.2f} px from where the browser puts it")
    report["camera_parity_at_1920x1080"] = out
    if live:
        report["live_view_camera_parity"] = live


def gray_pass(job, meshes):
    scene = bpy.context.scene
    gray = bpy.data.materials.new("gray")
    gray.use_nodes = True
    bsdf = gray.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.62, 0.62, 0.62, 1)
    bsdf.inputs["Roughness"].default_value = 0.85
    bpy.context.view_layer.material_override = gray

    light = job["lighting"]
    az, alt = math.radians(light["sun_azimuth_deg"]), math.radians(light["sun_altitude_deg"])
    to_sun = Vector((math.sin(az) * math.cos(alt), math.cos(az) * math.cos(alt), math.sin(alt)))
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 4.0
    sun.angle = math.radians(0.53)
    sun_obj = bpy.data.objects.new("sun", sun)
    sun_obj.rotation_euler = (-to_sun).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun_obj)

    world = bpy.data.worlds.new("sky")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.78, 0.84, 0.92, 1)
    bg.inputs["Strength"].default_value = 1.0
    scene.world = world


# ---------------------------------------------------------------------------
# Daylight preset: a material for each slot, a sun and a sky.
# Sizes inside the materials are in metres, Blender's unit; none is reported.

def _nodes(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    return mat, nt, nt.nodes.get("Principled BSDF")


def _tint(nt):
    """The colour the model painted on the piece."""
    n = nt.nodes.new("ShaderNodeVertexColor")
    n.layer_name = "Color"
    return n.outputs["Color"]


def file_digest(path):
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def shared_catalog(job, report):
    catalog = json.loads(ASSET_CATALOG.read_text())
    # Hash the on-disk catalog bytes. Re-serializing via json.dumps disagrees with
    # JavaScript JSON.stringify on whole floats (2.0 vs 2) and blocks every daylight job.
    checksum = hashlib.sha256(ASSET_CATALOG.read_bytes()).hexdigest()
    appearance = job.get("appearance", {})
    if appearance and (appearance["kit"] != catalog["version"] or appearance.get("assets_sha256") != checksum):
        raise ValueError("The worker and render job have different asset catalogs")
    manifest = {catalog["sky"]["file"]: catalog["sky"]["sha256"]}
    for material in catalog["textures"].values():
        for kind in ("color", "normal", "roughness_map"):
            if kind == "roughness_map" and kind not in material:
                continue
            manifest[material[kind]] = material[f"{kind}_sha256"]
    for name, wanted in manifest.items():
        if file_digest(SITE_TEXTURES / name) != wanted:
            raise ValueError(f"Shared texture {name} does not match its catalog hash")
    report["shared_assets"] = {"version": catalog["version"], "sha256": checksum, "files": manifest}
    return catalog


def _ground_photo_variation(nt, slot, base):
    """Small world-space weathering over photographic ground materials."""
    stops = {
        "grass": ((0.49, 0.70, 0.48, 1), (1.02, 1.10, 0.84, 1)),
        "asphalt": ((0.86, 0.86, 0.86, 1), (1.08, 1.07, 1.04, 1)),
        "fresh-asphalt": ((0.77, 0.76, 0.74, 1), (1.12, 1.10, 1.05, 1)),
        "concrete": ((0.91, 0.90, 0.86, 1), (1.05, 1.04, 1.02, 1)),
    }
    if slot not in stops:
        return base
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    field = nt.nodes.new("ShaderNodeTexNoise")
    field.inputs["Scale"].default_value = 0.36 if slot == "grass" else 0.19
    field.inputs["Detail"].default_value = 2.0
    field.inputs["Roughness"].default_value = 0.51
    nt.links.new(geo.outputs["Position"], field.inputs["Vector"])
    mix = nt.nodes.new("ShaderNodeMixRGB")
    weather = field.outputs["Fac"]
    if slot == "grass":
        body = nt.nodes.new("ShaderNodeMapRange")
        body.interpolation_type = "SMOOTHERSTEP"
        body.inputs["From Min"].default_value = 0.29
        body.inputs["From Max"].default_value = 0.71
        nt.links.new(weather, body.inputs["Value"])
        weather = body.outputs["Result"]
    nt.links.new(weather, mix.inputs[0])
    mix.inputs[1].default_value, mix.inputs[2].default_value = stops[slot]
    mult = nt.nodes.new("ShaderNodeMixRGB")
    mult.blend_type = "MULTIPLY"
    mult.inputs[0].default_value = 1.0
    nt.links.new(base, mult.inputs[1])
    nt.links.new(mix.outputs["Color"], mult.inputs[2])
    if slot == "grass":
        fibres = _noise(nt, 44.0, 1.5)
        grain = nt.nodes.new("ShaderNodeMapRange")
        grain.inputs["To Min"].default_value = 0.87
        grain.inputs["To Max"].default_value = 1.13
        nt.links.new(fibres.outputs["Fac"], grain.inputs["Value"])
        return _mix(nt, mult.outputs["Color"], grain.outputs["Result"], 1.0)
    if slot in ("asphalt", "fresh-asphalt"):
        stones = _noise(nt, 65.0, 2.0)
        grain = nt.nodes.new("ShaderNodeMapRange")
        grain.inputs["From Min"].default_value = 0.29
        grain.inputs["From Max"].default_value = 0.71
        grain.inputs["To Min"].default_value = 0.74
        grain.inputs["To Max"].default_value = 1.26
        nt.links.new(stones.outputs["Fac"], grain.inputs["Value"])
        return _mix(nt, mult.outputs["Color"], grain.outputs["Result"], 1.0)
    return mult.outputs["Color"]


def shared_texture_material(slot, entry):
    mat, nt, bsdf = _nodes(f"site:{slot}")
    link = nt.links.new
    uv = nt.nodes.new("ShaderNodeTexCoord")
    scale = nt.nodes.new("ShaderNodeVectorMath")
    scale.operation = "MULTIPLY"
    if slot == "grass":
        # Planar position agrees across every lawn mesh and its cut-outs.
        source = nt.nodes.new("ShaderNodeNewGeometry").outputs["Position"]
        scale.inputs[1].default_value = (0.36, 0.36, 0.0)
    else:
        source = uv.outputs["UV"]
        scale.inputs[1].default_value = (1 / entry["tile_m"][0], 1 / entry["tile_m"][1], 1)
    link(source, scale.inputs[0])
    coords = scale.outputs["Vector"]

    def image(kind, colorspace, at=None):
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = bpy.data.images.load(str(SITE_TEXTURES / entry[kind]), check_existing=True)
        node.image.colorspace_settings.name = colorspace
        link(coords if at is None else at, node.inputs["Vector"])
        return node.outputs["Color"]

    photo = image("color", "sRGB")
    if slot == "grass":
        # Blend a rotated second sample, then compress the stock photo's
        # pale stalks so they don't read as metre-wide marks on mown turf.
        rotate = nt.nodes.new("ShaderNodeVectorRotate")
        rotate.rotation_type = "AXIS_ANGLE"
        rotate.inputs["Axis"].default_value = (0, 0, 1)
        rotate.inputs["Angle"].default_value = 0.535
        link(coords, rotate.inputs["Vector"])
        alternate = nt.nodes.new("ShaderNodeVectorMath")
        alternate.operation = "MULTIPLY_ADD"
        alternate.inputs[1].default_value = (1.43, 1.43, 0)
        alternate.inputs[2].default_value = (0.41, 0.22, 0)
        link(rotate.outputs["Vector"], alternate.inputs[0])
        blend = nt.nodes.new("ShaderNodeMixRGB")
        link(_noise(nt, 0.32, 2.0).outputs["Fac"], blend.inputs[0])
        link(photo, blend.inputs[1])
        link(image("color", "sRGB", alternate.outputs["Vector"]), blend.inputs[2])
        soften = nt.nodes.new("ShaderNodeMixRGB")
        soften.inputs[0].default_value = 0.52
        soften.inputs[1].default_value = (0.49, 0.49, 0.49, 1)
        link(blend.outputs["Color"], soften.inputs[2])
        photo = soften.outputs["Color"]

    mult = nt.nodes.new("ShaderNodeMixRGB")
    mult.blend_type = "MULTIPLY"
    mult.inputs[0].default_value = 1.0
    link(_tint(nt), mult.inputs[1])
    link(photo, mult.inputs[2])
    link(_ground_photo_variation(nt, slot, mult.outputs["Color"]), bsdf.inputs["Base Color"])
    normal = nt.nodes.new("ShaderNodeNormalMap")
    normal.inputs["Strength"].default_value = entry["normal_strength"] * (0.45 if slot == "grass" else 1.0)
    link(image("normal", "Non-Color"), normal.inputs["Color"])
    if slot in ("asphalt", "fresh-asphalt", "grass"):
        asphalt = slot != "grass"
        micro = _noise(nt, 65.0 if asphalt else 44.0, 2.0)
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.28 if asphalt else 0.35
        bump.inputs["Distance"].default_value = 0.0024 if asphalt else 0.003
        link(micro.outputs["Fac"], bump.inputs["Height"])
        link(normal.outputs["Normal"], bump.inputs["Normal"])
        link(bump.outputs["Normal"], bsdf.inputs["Normal"])
    else:
        link(normal.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = entry["roughness"]
    if "roughness_map" in entry:
        link(image("roughness_map", "Non-Color"), bsdf.inputs["Roughness"])
    return mat


def _wall_coords(nt, scale_u=1.0, scale_v=1.0):
    """Coordinates that run along a wall and up it, whatever way the wall faces."""
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    tangent = nt.nodes.new("ShaderNodeVectorMath"); tangent.operation = "CROSS_PRODUCT"
    tangent.inputs[0].default_value = (0, 0, 1)
    nt.links.new(geo.outputs["Normal"], tangent.inputs[1])
    along = nt.nodes.new("ShaderNodeVectorMath"); along.operation = "DOT_PRODUCT"
    nt.links.new(geo.outputs["Position"], along.inputs[0])
    nt.links.new(tangent.outputs["Vector"], along.inputs[1])
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Position"], sep.inputs[0])
    comb = nt.nodes.new("ShaderNodeCombineXYZ")
    u = nt.nodes.new("ShaderNodeMath"); u.operation = "MULTIPLY"; u.inputs[1].default_value = scale_u
    v = nt.nodes.new("ShaderNodeMath"); v.operation = "MULTIPLY"; v.inputs[1].default_value = scale_v
    nt.links.new(along.outputs["Value"], u.inputs[0])
    nt.links.new(sep.outputs["Z"], v.inputs[0])
    nt.links.new(u.outputs[0], comb.inputs["X"])
    nt.links.new(v.outputs[0], comb.inputs["Y"])
    return comb.outputs[0]


def _mix(nt, a, b, fac):
    n = nt.nodes.new("ShaderNodeMix"); n.data_type = "RGBA"; n.blend_type = "MULTIPLY"
    n.inputs["Factor"].default_value = fac
    nt.links.new(a, n.inputs["A"])
    if isinstance(b, tuple):
        n.inputs["B"].default_value = b
    else:
        nt.links.new(b, n.inputs["B"])
    return n.outputs["Result"]


def _bump(nt, bsdf, height, strength, distance=0.01):
    n = nt.nodes.new("ShaderNodeBump")
    n.inputs["Strength"].default_value = strength
    n.inputs["Distance"].default_value = distance
    nt.links.new(height, n.inputs["Height"])
    nt.links.new(n.outputs["Normal"], bsdf.inputs["Normal"])


def _noise(nt, scale, detail=6.0):
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    nt.links.new(geo.outputs["Position"], n.inputs["Vector"])
    return n


def _thin_glass(nt, transmission_color=(0.96, 0.98, 0.99, 1), roughness=0.065, minimum_reflection=0.0):
    # The model exports a single surface for each pane. A smooth dielectric reflection and
    # straight-through transmission represent thin glazing (building rooms and car cabins).
    # Thin glass reflects the same from either side. The Fresnel node takes a back face for the
    # inside of a solid and inverts the IOR there, which past about 42 degrees is total internal
    # reflection: a pure mirror. Building panes face into the mass, so from the street every upper
    # pane mirrored the sky (audit 664146b). On a back face the IOR is given pre-inverted.
    link = nt.links.new
    fresnel = nt.nodes.new("ShaderNodeFresnel")
    back = nt.nodes.new("ShaderNodeNewGeometry")
    ior = nt.nodes.new("ShaderNodeMix"); ior.data_type = "FLOAT"
    ior.inputs["A"].default_value = 1.5
    ior.inputs["B"].default_value = 1 / 1.5
    link(back.outputs["Backfacing"], ior.inputs["Factor"])
    link(ior.outputs["Result"], fresnel.inputs["IOR"])
    transmission = nt.nodes.new("ShaderNodeBsdfTransparent")
    transmission.inputs["Color"].default_value = transmission_color
    reflection = nt.nodes.new("ShaderNodeBsdfGlossy")
    reflection.inputs["Roughness"].default_value = roughness
    glazing = nt.nodes.new("ShaderNodeMixShader")
    weight = fresnel.outputs["Fac"]
    if minimum_reflection:
        # Two interfaces on a thin architectural pane add a faint reflection
        # even head-on, without turning the opening into a painted mirror.
        pair = nt.nodes.new("ShaderNodeMath")
        pair.operation = "MULTIPLY_ADD"
        pair.inputs[1].default_value = 1.0 - minimum_reflection
        pair.inputs[2].default_value = minimum_reflection
        link(weight, pair.inputs[0])
        weight = pair.outputs[0]
    link(weight, glazing.inputs[0])
    link(transmission.outputs[0], glazing.inputs[1])
    link(reflection.outputs[0], glazing.inputs[2])
    link(glazing.outputs[0], nt.nodes.get("Material Output").inputs["Surface"])


def _retain_imported_material(slot):
    """These slots keep the shared material and UVs exported by the browser."""
    if slot in ("foliage-bark", "foliage-leaf", "residential-shingle",
                "residential-lap", "residential-batten", "residential-brick", "residential-seam", "residential-ashlar"):
        return True
    return slot.startswith("vehicle-") and "-glass" not in slot


def _material_slot(slot):
    """Map exported vehicle cabin-glass part ids onto the shared thin-glass slot."""
    if slot.startswith("vehicle-") and "-glass" in slot:
        return "vehicle-glass"
    return slot


def slot_material(slot):
    mat, nt, bsdf = _nodes(f"slot:{slot}")
    tint = _tint(nt)
    link = nt.links.new
    if slot == "brick":
        # a modular brick, 8 by 2 1/4 inches with a 3/8 inch joint
        tex = nt.nodes.new("ShaderNodeTexBrick")
        link(_wall_coords(nt), tex.inputs["Vector"])
        tex.inputs["Scale"].default_value = 1.0
        tex.inputs["Brick Width"].default_value = 0.2125
        tex.inputs["Row Height"].default_value = 0.0667
        tex.inputs["Mortar Size"].default_value = 0.0095
        tex.inputs["Mortar Smooth"].default_value = 0.2
        tex.inputs["Bias"].default_value = -0.2
        tex.inputs["Color1"].default_value = (0.62, 0.5, 0.46, 1)
        tex.inputs["Color2"].default_value = (0.44, 0.33, 0.3, 1)
        tex.inputs["Mortar"].default_value = (0.95, 0.93, 0.9, 1)
        tex.offset = 0.5
        link(_mix(nt, tint, tex.outputs["Color"], 1.0), bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.88
        inv = nt.nodes.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1.0
        link(tex.outputs["Fac"], inv.inputs[1])
        _bump(nt, bsdf, inv.outputs[0], 0.9, 0.006)
    elif slot == "siding":
        # lap siding, 6 inch exposure
        wave = nt.nodes.new("ShaderNodeMath"); wave.operation = "FRACT"
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        link(_wall_coords(nt, 1.0, 1 / 0.1524), sep.inputs[0])
        link(sep.outputs["Y"], wave.inputs[0])
        link(tint, bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.6
        _bump(nt, bsdf, wave.outputs[0], 1.0, 0.012)
    elif slot in ("glazing", "glazing-photo", "residential-glazing", "vehicle-glass"):
        # Building glazing and automotive cabin glass share the thin-dielectric Fresnel path.
        # Tint is clearer for rooms, darker for car interiors (same live-view approach as Surfaces.glass / vehicleGlass).
        tint_rgb = (0.45, 0.52, 0.58, 1) if slot == "vehicle-glass" else (0.96, 0.98, 0.99, 1)
        if slot == "vehicle-glass":
            _thin_glass(nt, tint_rgb)
        elif slot == "residential-glazing":
            _thin_glass(nt, (0.99, 0.995, 1.0, 1.0), roughness=0.045, minimum_reflection=0.043)
        else:
            _thin_glass(nt, tint_rgb, roughness=0.045 if slot == "glazing-photo" else 0.09,
                        minimum_reflection=0.19 if slot == "glazing-photo" else 0.035)
    elif slot == "glass":
        room = nt.nodes.new("ShaderNodeMix"); room.data_type = "RGBA"; room.blend_type = "MULTIPLY"; room.inputs["Factor"].default_value = 1.0
        link(tint, room.inputs["A"])
        room.inputs["B"].default_value = (0.55, 0.55, 0.55, 1)
        link(room.outputs["Result"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.02
        bsdf.inputs["Metallic"].default_value = 0.0
        bsdf.inputs["IOR"].default_value = 1.52
        bsdf.inputs["Coat Weight"].default_value = 1.0
        bsdf.inputs["Coat Roughness"].default_value = 0.0
        bsdf.inputs["Specular IOR Level"].default_value = 1.0
    elif slot == "soil":
        fine, broad = _noise(nt, 110.0, 2.0), _noise(nt, 3.5, 2.0)
        link(_mix(nt, _mix(nt, tint, broad.outputs["Fac"], 0.13), fine.outputs["Fac"], 0.12), bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.97
        _bump(nt, bsdf, fine.outputs["Fac"], 0.42, 0.006)
    elif slot in ("asphalt", "fresh-asphalt"):
        fine, broad = _noise(nt, 40.0), _noise(nt, 0.35, 3.0)
        link(_mix(nt, _mix(nt, tint, broad.outputs["Fac"], 0.35), fine.outputs["Fac"], 0.25), bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.92
        _bump(nt, bsdf, fine.outputs["Fac"], 0.25, 0.004)
    elif slot == "concrete":
        fine, broad = _noise(nt, 18.0), _noise(nt, 0.6, 3.0)
        link(_mix(nt, _mix(nt, tint, broad.outputs["Fac"], 0.2), fine.outputs["Fac"], 0.12), bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.8
        _bump(nt, bsdf, fine.outputs["Fac"], 0.15, 0.003)
    elif slot == "grass":
        fine, broad = _noise(nt, 25.0, 8.0), _noise(nt, 0.25, 4.0)
        link(_mix(nt, _mix(nt, tint, broad.outputs["Fac"], 0.5), fine.outputs["Fac"], 0.45), bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.95
        _bump(nt, bsdf, fine.outputs["Fac"], 0.6, 0.03)
    elif slot == "shingle":
        wave = nt.nodes.new("ShaderNodeMath"); wave.operation = "FRACT"
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        link(_wall_coords(nt, 1.0, 1 / 0.14), sep.inputs[0])
        link(sep.outputs["Y"], wave.inputs[0])
        fine = _noise(nt, 30.0)
        link(_mix(nt, tint, fine.outputs["Fac"], 0.35), bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.9
        _bump(nt, bsdf, wave.outputs[0], 0.8, 0.01)
    elif slot == "interior-light":
        link(tint, bsdf.inputs["Base Color"])
        bsdf.inputs["Emission Color"].default_value = (1.0, 0.69, 0.41, 1)
        bsdf.inputs["Emission Strength"].default_value = 0.8
        bsdf.inputs["Roughness"].default_value = 0.60
    elif slot == "paint":
        link(tint, bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.35
        bsdf.inputs["Metallic"].default_value = 0.4
        bsdf.inputs["Coat Weight"].default_value = 1.0
        bsdf.inputs["Coat Roughness"].default_value = 0.05
    elif slot in ("railing", "metal", "metalwork"):
        link(tint, bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.4
        bsdf.inputs["Metallic"].default_value = 0.8
    elif slot == "pool-deck":
        pavers = nt.nodes.new("ShaderNodeTexBrick")
        link(nt.nodes.new("ShaderNodeTexCoord").outputs["Object"], pavers.inputs["Vector"])
        pavers.inputs["Scale"].default_value = 1.0
        pavers.inputs["Brick Width"].default_value = 0.6
        pavers.inputs["Row Height"].default_value = 0.6
        pavers.inputs["Mortar Size"].default_value = 0.007
        pavers.inputs["Color1"].default_value = (0.66, 0.64, 0.60, 1)
        pavers.inputs["Color2"].default_value = (0.85, 0.82, 0.77, 1)
        pavers.inputs["Mortar"].default_value = (0.32, 0.30, 0.27, 1)
        link(_mix(nt, tint, pavers.outputs["Color"], 1.0), bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.87
    elif slot == "pool-tile":
        link(tint, bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.30
        bsdf.inputs["Coat Weight"].default_value = 0.25
    elif slot == "pool-water":
        link(tint, bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.20
        bsdf.inputs["IOR"].default_value = 1.333
        bsdf.inputs["Coat Weight"].default_value = 0.65
        ripple = nt.nodes.new("ShaderNodeTexNoise")
        ripple.inputs["Scale"].default_value = 15.0
        link(nt.nodes.new("ShaderNodeTexCoord").outputs["Object"], ripple.inputs["Vector"])
        _bump(nt, bsdf, ripple.outputs["Fac"], 0.23, 0.013)
    elif slot == "water":
        bsdf.inputs["Base Color"].default_value = (0.038, 0.10, 0.12, 1)
        bsdf.inputs["Roughness"].default_value = 0.15
        bsdf.inputs["IOR"].default_value = 1.333
    else:
        link(tint, bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.75
    return mat


def grow_trees(job):
    """A tree for each one in the job: a trunk and a crown of leaf clumps.

    Seeded by the job, so a tree is the same tree in every render of a revision.
    """
    import random
    planting = job.get("planting", {})
    shared = set(planting.get("shared", []))
    trees = [t for t in planting.get("trees", []) if t["id"] not in shared]
    if not trees:
        return 0
    rng = random.Random(int(job["lighting"].get("seed", 1)))
    bark, nt, bsdf = _nodes("tree:bark")
    bsdf.inputs["Base Color"].default_value = (0.09, 0.065, 0.045, 1)
    bsdf.inputs["Roughness"].default_value = 0.95
    leaf, nt, bsdf = _nodes("tree:leaf")
    fine, broad = _noise(nt, 3.0, 8.0), _noise(nt, 0.4, 2.0)
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.035, 0.085, 0.02, 1)
    ramp.color_ramp.elements[1].color = (0.13, 0.22, 0.05, 1)
    mixn = nt.nodes.new("ShaderNodeMath"); mixn.operation = "ADD"; mixn.use_clamp = True
    half = nt.nodes.new("ShaderNodeMath"); half.operation = "MULTIPLY"; half.inputs[1].default_value = 0.5
    nt.links.new(fine.outputs["Fac"], half.inputs[0])
    nt.links.new(half.outputs[0], mixn.inputs[0])
    half2 = nt.nodes.new("ShaderNodeMath"); half2.operation = "MULTIPLY"; half2.inputs[1].default_value = 0.5
    nt.links.new(broad.outputs["Fac"], half2.inputs[0])
    nt.links.new(half2.outputs[0], mixn.inputs[1])
    nt.links.new(mixn.outputs[0], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.6
    bsdf.inputs["Subsurface Weight"].default_value = 0.0
    _bump(nt, bsdf, fine.outputs["Fac"], 1.0, 0.25)

    # a few tree shapes at a crown radius of one metre; every tree in the job is one of them, scaled and turned
    import bmesh
    from mathutils import noise, Matrix
    variants = []
    for v in range(5):
        bm = bmesh.new()
        height = rng.uniform(2.3, 2.9)
        clear = height - 1.75
        made = bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.085, radius2=0.04, depth=clear + 0.6,
                                     matrix=Matrix.Translation((0, 0, (clear + 0.6) / 2)))
        trunk_faces = {f for vert in made["verts"] for f in vert.link_faces}
        for k in range(7):
            ang, rad = rng.uniform(0, math.tau), (0 if k == 0 else rng.uniform(0.0, 0.55))
            centre = Vector((rad * math.cos(ang), rad * math.sin(ang), clear + rng.uniform(0.75, 1.35) * (1.25 if k == 0 else 1)))
            size, squash = rng.uniform(0.5, 0.72), rng.uniform(0.72, 0.9)
            ball = bmesh.ops.create_icosphere(bm, subdivisions=3, radius=size, matrix=Matrix.Translation(centre) @ Matrix.Diagonal((1, 1, squash, 1)))
            for vert in ball["verts"]:
                out = (vert.co - centre).normalized()
                vert.co += out * size * 0.42 * noise.noise(vert.co * 2.2 + Vector((v * 7.0, k * 3.0, 0)))
        mesh = bpy.data.meshes.new(f"tree:shape{v}")
        mesh.materials.append(bark)
        mesh.materials.append(leaf)
        for f in bm.faces:
            f.material_index = 0 if f in trunk_faces else 1
            f.smooth = f not in trunk_faces
        bm.to_mesh(mesh)
        bm.free()
        variants.append(mesh)

    coll = bpy.data.collections.new("planting")
    bpy.context.scene.collection.children.link(coll)
    for t in trees:
        r = max(1.2, t["crown_radius_ft"] * FT)
        obj = bpy.data.objects.new(t["id"], rng.choice(variants))
        obj.location = m(t["position_ft"])
        obj.scale = (r, r, r * rng.uniform(0.92, 1.08))
        obj.rotation_euler = (0, 0, rng.uniform(0, math.tau))
        coll.objects.link(obj)
    return len(trees)


def daylight_pass(job, meshes, catalog=None):
    scene = bpy.context.scene
    made = {}
    for obj in meshes.values():
        slot = obj.get("slot") or obj.name.rsplit("__", 1)[-1]
        if _retain_imported_material(slot):
            continue  # retain the browser's bark, leaf coverage and opaque vehicle materials
        key = _material_slot(slot)
        if key not in made:
            texture = catalog["textures"].get(key) if catalog else None
            made[key] = shared_texture_material(key, texture) if texture else slot_material(key)
        obj.data.materials.clear()
        obj.data.materials.append(made[key])

    light = job["lighting"]
    az, alt = math.radians(light["sun_azimuth_deg"]), math.radians(light["sun_altitude_deg"])
    to_sun = Vector((math.sin(az) * math.cos(alt), math.cos(az) * math.cos(alt), math.sin(alt)))
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 4.6 if catalog else 5.5
    sun.color = (1.0, 0.96, 0.9)
    sun.angle = math.radians(1.1)
    sun_obj = bpy.data.objects.new("sun", sun)
    sun_obj.rotation_euler = (-to_sun).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun_obj)

    # a clear sky without its own sun disc: the lamp above is the sun, so the two cannot disagree
    world = bpy.data.worlds.new("sky")
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    if catalog:
        sky = nt.nodes.new("ShaderNodeTexEnvironment")
        sky.image = bpy.data.images.load(str(SITE_TEXTURES / catalog["sky"]["file"]), check_existing=True)
        directions = nt.nodes.new("ShaderNodeTexCoord")
        rotation = nt.nodes.new("ShaderNodeVectorRotate")
        rotation.rotation_type = "Z_AXIS"
        rotation.inputs["Angle"].default_value = math.radians(light.get("sky_rotation_deg", 0))
        nt.links.new(directions.outputs["Generated"], rotation.inputs["Vector"])
        nt.links.new(rotation.outputs["Vector"], sky.inputs["Vector"])
        bg.inputs["Strength"].default_value = 1.05
    else:
        sky = nt.nodes.new("ShaderNodeTexSky")
        try:
            sky.sky_type = "NISHITA"
        except TypeError:
            sky.sky_type = "HOSEK_WILKIE"
        if sky.sky_type == "NISHITA":
            sky.sun_disc = False
            sky.sun_elevation = max(alt, math.radians(2))
            sky.sun_rotation = az
            sky.air_density, sky.dust_density, sky.ozone_density = 1.0, 1.0, 1.0
        bg.inputs["Strength"].default_value = 0.22
    nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    scene.world = world
    return sorted(made)


# ---------------------------------------------------------------------------
# The render kit: photographed materials, a photographed sky, scanned plants.
# Fetched by fetch_assets.py into a cache; assets.lock.json there says what is in it.

WALL_SLOTS = {"brick", "siding", "plaster", "shingle"}
GROUND_SLOTS = {"asphalt", "fresh-asphalt", "concrete", "grass"}


def _mean_colour(path):
    """The average colour of a picture, in linear light."""
    import numpy as np
    img = bpy.data.images.load(path)
    small = img.copy()
    small.scale(64, 64)
    px = np.empty(64 * 64 * 4, dtype=np.float32)
    small.pixels.foreach_get(px)
    rgb = px.reshape(-1, 4)[:, :3]
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    bpy.data.images.remove(small)
    return img, [float(max(1e-3, v)) for v in lin.mean(axis=0)]


TURF_SRGB = (104, 130, 60)


def _srgb_to_linear(v):
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def kit_material(slot, entry, root):
    """A photographed surface at its true size, taking the colour the model painted."""
    mat, nt, bsdf = _nodes(f"kit:{slot}")
    link = nt.links.new
    sx, sy = entry["size_m"]
    if slot in GROUND_SLOTS:
        # laid flat on the ground; on a kerb face or the side of a slab, run along it and up it
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        link(geo.outputs["Normal"], sep.inputs[0])
        up = nt.nodes.new("ShaderNodeMath"); up.operation = "ABSOLUTE"
        link(sep.outputs["Z"], up.inputs[0])
        flat = nt.nodes.new("ShaderNodeMath"); flat.operation = "GREATER_THAN"; flat.inputs[1].default_value = 0.5
        link(up.outputs[0], flat.inputs[0])
        pick = nt.nodes.new("ShaderNodeMix"); pick.data_type = "VECTOR"
        link(flat.outputs[0], pick.inputs["Factor"])
        link(_wall_coords(nt), pick.inputs["A"])
        link(geo.outputs["Position"], pick.inputs["B"])
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (1 / sx, 1 / sy, 1)
        link(pick.outputs["Result"], mp.inputs["Vector"])
        coords = mp.outputs["Vector"]
    else:
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (1 / sx, 1 / sy, 1)
        link(_wall_coords(nt), mp.inputs["Vector"])
        coords = mp.outputs["Vector"]

    def image(name, colour):
        node = nt.nodes.new("ShaderNodeTexImage")
        if colour:
            node.image, mean = _mean_colour(os.path.join(root, entry["maps"][name]))
        else:
            node.image, mean = bpy.data.images.load(os.path.join(root, entry["maps"][name])), None
            node.image.colorspace_settings.name = "Non-Color"
        link(coords, node.inputs["Vector"])
        return node, mean

    diff, mean = image("diff", True)
    # the photograph's light and dark, in the model's colour: photo / its average * the painted colour
    rel = nt.nodes.new("ShaderNodeMix"); rel.data_type = "RGBA"; rel.blend_type = "DIVIDE"; rel.inputs["Factor"].default_value = 1.0
    link(diff.outputs["Color"], rel.inputs["A"])
    rel.inputs["B"].default_value = (*mean, 1)
    painted = nt.nodes.new("ShaderNodeMix"); painted.data_type = "RGBA"; painted.blend_type = "MULTIPLY"; painted.inputs["Factor"].default_value = 1.0
    link(rel.outputs["Result"], painted.inputs["A"])
    if slot == "grass":
        # The model paints its lawns a pale plan colour (sRGB 146,154,111), which reads well on a sheet. Sunlit turf
        # is darker and greener: about 0.19 albedo against 0.35-0.40 for the concrete beside it (audit 664146b
        # asked for a daylight colour check). The photograph's own light and dark still carry the texture.
        painted.inputs["B"].default_value = (*(_srgb_to_linear(v / 255) for v in TURF_SRGB), 1)
    else:
        link(_tint(nt), painted.inputs["B"])
    blend = nt.nodes.new("ShaderNodeMix"); blend.data_type = "RGBA"; blend.inputs["Factor"].default_value = float(entry.get("tint", 1.0))
    link(diff.outputs["Color"], blend.inputs["A"])
    link(painted.outputs["Result"], blend.inputs["B"])
    link(_ground_photo_variation(nt, slot, blend.outputs["Result"]), bsdf.inputs["Base Color"])
    rough, _ = image("rough", False)
    link(rough.outputs["Color"], bsdf.inputs["Roughness"])
    nor, _ = image("nor", False)
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nm.inputs["Strength"].default_value = 1.0
    link(nor.outputs["Color"], nm.inputs["Color"])
    link(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if slot == "siding":
        # lap boards at a 6 inch exposure: each board's face tips out to its lower edge
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        link(_wall_coords(nt, 1.0, 1 / 0.1524), sep.inputs[0])
        lap = nt.nodes.new("ShaderNodeMath"); lap.operation = "FRACT"
        link(sep.outputs["Y"], lap.inputs[0])
        inv = nt.nodes.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1.0
        link(lap.outputs[0], inv.inputs[1])
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 1.0
        bump.inputs["Distance"].default_value = 0.014
        link(inv.outputs[0], bump.inputs["Height"])
        link(nm.outputs["Normal"], bump.inputs["Normal"])
        link(bump.outputs["Normal"], bsdf.inputs["Normal"])
        # and a thin shadow under each lap
        edge = nt.nodes.new("ShaderNodeMath"); edge.operation = "GREATER_THAN"; edge.inputs[1].default_value = 0.93
        link(lap.outputs[0], edge.inputs[0])
        dark = nt.nodes.new("ShaderNodeMix"); dark.data_type = "RGBA"; dark.blend_type = "MULTIPLY"
        link(edge.outputs[0], dark.inputs["Factor"])
        link(blend.outputs["Result"], dark.inputs["A"])
        dark.inputs["B"].default_value = (0.55, 0.55, 0.55, 1)
        link(dark.outputs["Result"], bsdf.inputs["Base Color"])
    return mat


def kit_sky(job, lock, root):
    """The photographed sky, turned so its sun stands where the job's sun stands."""
    import numpy as np
    scene = bpy.context.scene
    img = bpy.data.images.load(os.path.join(root, lock["sky"]["file"]))
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    lum = px.reshape(h, w, 4)[..., :3].sum(axis=2)
    y, x = divmod(int(np.argmax(lum)), w)
    del px, lum
    lon, lat = ((x + 0.5) / w - 0.5) * math.tau, ((y + 0.5) / h - 0.5) * math.pi
    # measured against cast shadows: unturned, this sky's sun stands at -lon from east,
    # and turning the lookup by t moves it by -t
    sky_sun = -lon
    light = job["lighting"]
    az = math.radians(light["sun_azimuth_deg"])
    want = math.atan2(math.cos(az), math.sin(az))          # compass bearing to an angle from east
    world = bpy.data.worlds.new("sky")
    world.use_nodes = True
    nt = world.node_tree
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = img
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.vector_type = "POINT"
    mp.inputs["Rotation"].default_value = (0, 0, sky_sun - want)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], env.inputs["Vector"])
    bg = nt.nodes.get("Background")
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 1.0
    scene.world = world
    return {"id": lock["sky"]["id"], "sun_altitude_deg": round(math.degrees(lat), 1), "job_sun_altitude_deg": light["sun_altitude_deg"]}


def _import_plants(entries, root, split):
    """Each scanned plant as one mesh standing on the ground at the origin, with its radius and height."""
    out = []
    for entry in entries:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(root, entry["file"]))
        new = [o for o in bpy.data.objects if o not in before]
        for obj in [o for o in new if o.type == "MESH"] if split else [None]:
            group = [obj] if split else [o for o in new if o.type == "MESH"]
            if not group:
                continue
            lo, hi = world_bounds(group)
            cx, cy = (lo.x + hi.x) / 2, (lo.y + hi.y) / 2
            for o in group:
                me = o.data
                me.transform(o.matrix_world)
                from mathutils import Matrix
                me.transform(Matrix.Translation((-cx, -cy, -lo.z)))
            out.append({"meshes": [o.data for o in group], "radius": max(hi.x - lo.x, hi.y - lo.y) / 2, "height": hi.z - lo.z, "weight": entry.get("weight", 1)})
        for o in new:
            bpy.data.objects.remove(o, do_unlink=True)
    return out


def kit_plants(job, lock, root):
    """A scanned tree for each tree in the job and a scanned shrub for each shrub, as instances."""
    import random
    rng = random.Random(int(job["lighting"].get("seed", 1)))
    coll = bpy.data.collections.new("planting")
    bpy.context.scene.collection.children.link(coll)
    planting = job.get("planting", {})
    shared = set(planting.get("shared", []))
    count = {"trees": 0, "shrubs": 0}

    def stand(kind, shapes, items, size_of, fit):
        if not shapes:
            return
        for item in items:
            if item["id"] in shared:
                continue
            shape = rng.choices(shapes, weights=[s.get("weight", 1) for s in shapes])[0]
            k = fit(size_of(item) * FT, shape)
            turn = rng.uniform(0, math.tau)
            for mesh in shape["meshes"]:
                obj = bpy.data.objects.new(item["id"], mesh)
                obj.location = m(item["position_ft"])
                obj.scale = (k, k, k)
                obj.rotation_euler = (0, 0, turn)
                coll.objects.link(obj)
            count[kind] += 1

    stand("trees", _import_plants(lock.get("trees", []), root, False), planting.get("trees", []),
          lambda t: t["crown_radius_ft"], lambda r, s: max(1.2, r) / max(0.1, s["radius"]))
    # a foundation shrub stands about twice as tall as its radius
    stand("shrubs", [s for s in _import_plants(lock.get("shrubs", []), root, True) if s["height"] > 0.25], planting.get("shrubs", []),
          lambda b: b["radius_ft"], lambda r, s: min(2.0 * r / max(0.05, s["height"]), 2.2 * r / max(0.05, s["radius"])))
    return count


def _occluder_tree(meshes, lo, hi):
    """A BVH of the world-space triangles of every model mesh (lawns excepted) whose bounds reach the box lo..hi
    (metres, x and y), or None when nothing does."""
    import numpy as np
    from mathutils.bvhtree import BVHTree
    verts, tris, base = [], [], 0
    for name, obj in meshes.items():
        if name.endswith("__grass") or obj.type != "MESH":
            continue
        mw = obj.matrix_world
        corners = [mw @ Vector(c) for c in obj.bound_box]
        if max(c.x for c in corners) < lo[0] or min(c.x for c in corners) > hi[0] or max(c.y for c in corners) < lo[1] or min(c.y for c in corners) > hi[1]:
            continue
        me = obj.data
        me.calc_loop_triangles()
        if not len(me.loop_triangles):
            continue
        co = np.empty(len(me.vertices) * 3, dtype=np.float64); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
        world = co @ np.array(mw.to_3x3()).T + np.array(mw.translation)
        tri = np.empty(len(me.loop_triangles) * 3, dtype=np.int64); me.loop_triangles.foreach_get("vertices", tri)
        verts.append(world)
        tris.append(tri.reshape(-1, 3) + base)
        base += len(world)
    if not tris:
        return None
    return BVHTree.FromPolygons(np.concatenate(verts).tolist(), np.concatenate(tris).tolist(), all_triangles=True)


def kit_lawn(job, lock, root, meshes, reach_m=27.0, per_m2=40.0, band_m=0.3, tuft=3):
    """Blades of grass along the visible edges of the lawns near a camera that stands on the ground.

    The photographed turf, at its true size and with its normal map, carries the lawn. Blades only break its
    edge where it meets a curb, a walk or a drive. Audit 664146b: a whole lawn of overlapping blade clumps (300
    a square metre) rendered at linear luminance 0.048 against 0.40 for the sunlit walk beside it, about five
    times too dark, where the bare photographed turf read 0.256. A lawn runs on under roads and walks in the
    model, so an edge is found where the grass is covered, not where its polygon ends: a sample is an edge when a
    probe band_m away is under pavement or off the lawn. Seeded by the job, so the edge is the same in every render.
    """
    import numpy as np
    from mathutils.bvhtree import BVHTree
    eyes = [m(c["position_ft"]) for c in job["cameras"] if c["position_ft"][2] < 30]
    entries = lock.get("grass", [])
    if not eyes or not entries:
        return 0
    rng = np.random.default_rng(int(job["lighting"].get("seed", 1)))
    pts, lawn_v, lawn_t, base = [], [], [], 0
    for name, obj in meshes.items():
        if not name.endswith("__grass"):
            continue
        me = obj.data
        me.calc_loop_triangles()
        n = len(me.loop_triangles)
        if not n:
            continue
        co = np.empty(len(me.vertices) * 3, dtype=np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
        tri = np.empty(n * 3, dtype=np.int32); me.loop_triangles.foreach_get("vertices", tri); tri = tri.reshape(-1, 3)
        nor = np.empty(n * 3, dtype=np.float32); me.loop_triangles.foreach_get("normal", nor); nor = nor.reshape(-1, 3)
        area = np.empty(n, dtype=np.float32); me.loop_triangles.foreach_get("area", area)
        lawn_v.append(co.astype(np.float64)); lawn_t.append(tri + base); base += len(co)
        a, b, c = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
        for eye in eyes:
            e = np.array([eye.x, eye.y], dtype=np.float32)
            near = (nor[:, 2] > 0.9)
            lo = np.minimum(np.minimum(a[:, :2], b[:, :2]), c[:, :2]); hi = np.maximum(np.maximum(a[:, :2], b[:, :2]), c[:, :2])
            near &= np.all(lo - reach_m < e, axis=1) & np.all(hi + reach_m > e, axis=1)
            for i in np.nonzero(near)[0]:
                count = int(min(area[i], math.pi * reach_m ** 2) * per_m2 * 1.3)
                if count < 1:
                    continue
                u, v = rng.random(count, dtype=np.float32), rng.random(count, dtype=np.float32)
                flip = u + v > 1
                u[flip], v[flip] = 1 - u[flip], 1 - v[flip]
                p = a[i] + (b[i] - a[i]) * u[:, None] + (c[i] - a[i]) * v[:, None]
                d = np.hypot(p[:, 0] - e[0], p[:, 1] - e[1])
                keep = rng.random(count) < np.clip((reach_m - d) / (reach_m * 0.25), 0, 1) * (area[i] * per_m2 / max(count, 1))
                pts.append(p[keep & (d < reach_m)])
    if not pts:
        return 0
    pts = np.concatenate(pts)
    bpy.context.view_layer.update()
    tree = _occluder_tree(meshes, pts.min(axis=0) - band_m, pts.max(axis=0) + band_m)
    lawn = BVHTree.FromPolygons(np.concatenate(lawn_v).tolist(), np.concatenate(lawn_t).tolist(), all_triangles=True)
    up, down = Vector((0, 0, 1)), Vector((0, 0, -1))

    def open_at(x, y, z):
        """On the lawn and under open sky at this point."""
        if lawn.ray_cast(Vector((x, y, z + 0.5)), down, 1.5)[0] is None:
            return False
        return tree is None or tree.ray_cast(Vector((x, y, z + 0.002)), up, 60.0)[0] is None

    probes = [(math.cos(k * math.pi / 3) * band_m, math.sin(k * math.pi / 3) * band_m) for k in range(6)]
    edge = []
    for p in pts:
        x, y, z = float(p[0]), float(p[1]), float(p[2])
        if not open_at(x, y, z):
            continue
        if any(not open_at(x + dx, y + dy, z) for dx, dy in probes):
            edge.append((x, y, z))
    if not edge:
        return 0
    # a tuft at each edge sample, kept where it is itself on open lawn
    edge = np.array(edge)
    jitter = rng.normal(0.0, 0.035, (len(edge), tuft, 2))
    dense = np.repeat(edge[:, None, :], tuft, axis=1)
    dense[:, :, :2] += jitter
    dense = dense.reshape(-1, 3)
    pts = np.array([q for q in dense if open_at(float(q[0]), float(q[1]), float(q[2]))], dtype=np.float32)
    if not len(pts):
        return 0
    clumps = [s for s in _import_plants(entries, root, True) if 0.1 < s["height"] < 0.45 and s["radius"] > 0.06]
    if not clumps:
        return 0
    coll = bpy.data.collections.new("lawn")
    bpy.context.scene.collection.children.link(coll)
    which = rng.integers(0, len(clumps), len(pts))
    for k, clump in enumerate(clumps):
        mine = pts[which == k]
        if not len(mine):
            continue
        cloud = bpy.data.meshes.new(f"lawn:points{k}")
        cloud.vertices.add(len(mine))
        cloud.vertices.foreach_set("co", mine.astype(np.float32).ravel())
        host = bpy.data.objects.new(f"lawn:{k}", cloud)
        host.instance_type = "VERTS"
        coll.objects.link(host)
        blade = bpy.data.objects.new(f"lawn:clump{k}", clump["meshes"][0])
        # a mown lawn: the clump at its own width, cut to about 3 inches
        blade.scale = (1.0, 1.0, min(1.0, 0.085 / clump["height"]))
        blade.parent = host
        coll.objects.link(blade)
    return int(len(pts))


def kit_pass(job, meshes, root, report):
    with open(os.path.join(root, "assets.lock.json")) as f:
        lock = json.load(f)
    # a surface the render kit does not carry but the shared catalogue does (the live view's photographed finishes,
    # hashes locked in siteAssets.json): the same photograph the browser shows, not a plain colour (audit 99ebcc9: the
    # Lanes mulch beds rendered white)
    shared = {}
    try:
        for slot, entry in json.loads(ASSET_CATALOG.read_text())["textures"].items():
            if all(file_digest(SITE_TEXTURES / entry[k]) == entry[f"{k}_sha256"] for k in ("color", "normal")):
                shared[slot] = entry
    except (OSError, KeyError, ValueError):
        shared = {}
    made = {}
    for obj in meshes.values():
        slot = obj.get("slot") or obj.name.rsplit("__", 1)[-1]
        if _retain_imported_material(slot):
            continue
        key = _material_slot(slot)
        if key not in made:
            entry = lock["materials"].get(key)
            made[key] = kit_material(key, entry, root) if entry else shared_texture_material(key, shared[key]) if key in shared else slot_material(key)
        obj.data.materials.clear()
        obj.data.materials.append(made[key])
    report["kit"] = {"version": lock["version"], "source": lock["source"],
                     "photographed_slots": sorted(s for s in made if s in lock["materials"]),
                     "shared_catalogue_slots": sorted(s for s in made if s not in lock["materials"] and s in shared),
                     "other_slots": sorted(s for s in made if s not in lock["materials"] and s not in shared)}
    report["sky"] = kit_sky(job, lock, root)
    # the lawn first: it looks up for anything lying over the grass, and a tree's crown is not a road
    clumps = kit_lawn(job, lock, root, meshes)
    report["planting"] = kit_plants(job, lock, root)
    report["planting"]["grass_clumps"] = clumps
    # the environment kit that placed these trees in the app: the render says which planting it drew
    report["planting"]["environment_kit"] = job.get("planting", {}).get("kit")


def setup_cycles(job, args):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    c = scene.cycles
    names = []
    if args.device != "CPU":
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = args.device
        prefs.refresh_devices()
        for device in prefs.devices:
            device.use = device.type == args.device
            if device.use:
                names.append(device.name)
        if not names:
            raise ValueError(f"Cycles found no {args.device} device")
    c.device = "GPU" if names else "CPU"
    if args.threads > 0:
        scene.render.threads_mode = "FIXED"
        scene.render.threads = min(128, args.threads)
    c.samples = args.samples
    c.use_adaptive_sampling = True
    c.adaptive_threshold = args.adaptive_threshold
    c.adaptive_min_samples = min(32, args.samples)
    c.use_denoising = True
    denoiser_unavailable = None
    try:
        c.denoiser = "OPENIMAGEDENOISE"
    except TypeError as exc:
        c.use_denoising = False
        denoiser_unavailable = str(exc)
        print("render4k: OpenImageDenoise is unavailable; output will be unfiltered", file=sys.stderr)
    c.seed = int(job["lighting"].get("seed", 1))
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Base Contrast" if (args.preset or job["renderer"]["preset"]) == "daylight" else "None"
    except TypeError:
        scene.view_settings.look = "None"
    scene.view_settings.exposure = float(job["lighting"].get("exposure_ev", 0))
    scene.render.film_transparent = False
    c.transparent_max_bounces = 24
    c.max_bounces = 6
    return {"backend": args.device, "devices": names, "threads": scene.render.threads, "adaptive_threshold": args.adaptive_threshold,
            "denoising": {"enabled": bool(c.use_denoising), "implementation": c.denoiser if c.use_denoising else None,
                          "unavailable_reason": denoiser_unavailable}}


def _region(text, w, h):
    """A crop of the frame, x0,y0,x1,y1 in pixels from the top left, clamped to it; None when not asked for."""
    if not text:
        return None
    x0, y0, x1, y1 = (int(float(v)) for v in text.split(","))
    x0, x1 = sorted((max(0, min(w, x0)), max(0, min(w, x1))))
    y0, y1 = sorted((max(0, min(h, y0)), max(0, min(h, y1))))
    if x1 - x0 < 8 or y1 - y0 < 8:
        raise SystemExit(f"render4k: the region {text} is empty at {w}x{h}")
    return x0, y0, x1, y1


def render(job, cams, job_dir, args, report):
    scene = bpy.context.scene
    images = {}
    for cid, cam in cams.items():
        spec = next(c for c in job["cameras"] if c["id"] == cid)
        w, h = (max(16, int(round(v * args.scale))) for v in spec["resolution"])
        scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = w, h, 100
        scene.camera = cam
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = "RGB"
        scene.render.image_settings.color_depth = "16"
        region = _region(args.region, w, h)
        scene.render.use_border = scene.render.use_crop_to_border = region is not None
        if region:
            x0, y0, x1, y1 = region
            # Blender's border runs from the bottom left, as fractions of the frame
            scene.render.border_min_x, scene.render.border_max_x = x0 / w, x1 / w
            scene.render.border_min_y, scene.render.border_max_y = 1 - y1 / h, 1 - y0 / h
        name = f"{cid}-region.png" if region else f"{cid}.png"
        scene.render.filepath = os.path.join(job_dir, name)
        started = time.monotonic()
        bpy.ops.render.render(write_still=True)
        images[cid] = {"file": name, "width": w, "height": h, "samples": args.samples,
                       "seconds": round(time.monotonic() - started, 2)}
        if region:
            images[cid]["region"] = list(region)
        if args.exr:
            scene.render.image_settings.file_format = "OPEN_EXR"
            scene.render.image_settings.color_depth = "16"
            bpy.data.images["Render Result"].save_render(os.path.join(job_dir, f"{cid}.exr"))
            images[cid]["master"] = f"{cid}.exr"
    report["images"] = images


def main():
    started = time.monotonic()
    args = parse_args()
    if bpy.app.version[:2] != PIN and not args.allow_version:
        print(f"render4k: needs Blender {PIN[0]}.{PIN[1]} LTS, this is {bpy.app.version_string}", file=sys.stderr)
        sys.exit(1)
    if args.require_version and ".".join(map(str, bpy.app.version[:3])) != args.require_version:
        raise ValueError(f"Expected Blender {args.require_version}")
    with open(args.job) as f:
        job = json.load(f)
    if job.get("schema_version") != 1 or job.get("units") != "ft":
        print("render4k: unknown job schema or units", file=sys.stderr)
        sys.exit(1)
    job_dir = os.path.dirname(os.path.abspath(args.job))
    failures = []
    report = {"schema_version": 1, "units": "ft", "blender": bpy.app.version_string, "site": job["site"],
              "glb_sha256": job["glb"]["sha256"], "preset": job["renderer"]["preset"], "appearance": job.get("appearance"),
              "timing": {}}

    meshes = load_scene(job, job_dir, failures)
    check_geometry(job, meshes, report, failures)
    only = [c for c in args.cameras.split(",") if c]
    cams = {c["id"]: make_camera(c) for c in job["cameras"] if not only or c["id"] in only}
    if not cams or any(cid not in cams for cid in only):
        failures.append("One or more requested cameras are missing")
    check_anchors(job, cams, report, failures)
    report["checks_passed"] = not failures
    report["failures"] = failures
    report["timing"]["import_and_checks_seconds"] = round(time.monotonic() - started, 2)

    if not failures and not args.check_only:
        preset = args.preset or job["renderer"]["preset"]
        report["preset"] = preset
        steps = report["timing"].setdefault("steps", {})
        mark = time.monotonic()
        def lap(name):
            nonlocal_mark[0], took = time.monotonic(), time.monotonic() - nonlocal_mark[0]
            steps[name] = round(took, 2)
        nonlocal_mark = [mark]
        kit = args.assets or ("out/assets" if os.path.exists("out/assets/assets.lock.json") else "")
        if preset == "daylight" and kit:
            kit_pass(job, meshes, os.path.abspath(kit), report); lap("kit_pass")
        elif preset == "daylight":
            catalog = shared_catalog(job, report); lap("shared_catalog")
            report["material_slots"] = daylight_pass(job, meshes, catalog); lap("daylight_materials")
            report["trees_grown"] = grow_trees(job); lap("grow_trees")
            report["shared_plants"] = len(job.get("planting", {}).get("shared", []))
        else:
            gray_pass(job, meshes); lap("gray_pass")
        report["device"] = setup_cycles(job, args); lap("setup_cycles")
        report["timing"]["pre_render_seconds"] = round(time.monotonic() - started, 2)
        render(job, cams, job_dir, args, report)

    report["timing"]["total_seconds"] = round(time.monotonic() - started, 2)
    with open(os.path.join(job_dir, "render-report.json"), "w") as f:
        json.dump(report, f, indent=2)
        f.write("\n")
    for line in failures:
        print("render4k: FAILED:", line, file=sys.stderr)
    print("render4k:", "checks passed" if not failures else f"{len(failures)} check(s) failed", "-", os.path.join(job_dir, "render-report.json"))
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
