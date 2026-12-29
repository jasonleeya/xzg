"""Build an original, detailed koi model and export Blender + glTF assets.

Run with Blender 5.2 from the repository root, or use this file's location.
The fish faces +X to match the aquarium's existing local orientation.
"""

from math import cos, pi, sin
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
ASSETS.mkdir(exist_ok=True)
BLEND_PATH = ASSETS / "koi-high-detail.blend"
GLB_PATH = ASSETS / "koi-high-detail.glb"
PREVIEW_PATH = ASSETS / "koi-high-detail-preview.png"


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for data_block in bpy.data.materials:
        bpy.data.materials.remove(data_block)


def smooth_mesh(obj):
    if obj.type == "MESH":
        for polygon in obj.data.polygons:
            polygon.use_smooth = True


def make_material(name, color, roughness=0.34, metallic=0.0, alpha=1.0, clearcoat=0.0):
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*color, alpha)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1.0)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Alpha"].default_value = alpha
    if "Coat Weight" in shader.inputs:
        shader.inputs["Coat Weight"].default_value = clearcoat
        shader.inputs["Coat Roughness"].default_value = 0.22
    if alpha < 0.999 and hasattr(material, "surface_render_method"):
        material.surface_render_method = "DITHERED"
    material.use_backface_culling = False
    return material


def make_vertex_material(name, roughness=0.31, metallic=0.0, clearcoat=0.25, alpha=1.0):
    material = bpy.data.materials.new(name)
    material.diffuse_color = (0.82, 0.45, 0.20, alpha)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    shader = nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in shader.inputs:
        shader.inputs["Coat Weight"].default_value = clearcoat
        shader.inputs["Coat Roughness"].default_value = 0.2
    shader.inputs["Alpha"].default_value = alpha
    if alpha < 0.999 and hasattr(material, "surface_render_method"):
        material.surface_render_method = "DITHERED"
    color = nodes.new("ShaderNodeVertexColor")
    color.layer_name = "KoiColor"
    material.node_tree.links.new(color.outputs["Color"], shader.inputs["Base Color"])
    return material


# Tail stem through forehead. Each station is x, vertical radius, depth radius, center height.
PROFILE = [
    (-1.04, 0.014, 0.022, 0.005),
    (-0.94, 0.046, 0.053, 0.002),
    (-0.78, 0.091, 0.095, 0.003),
    (-0.53, 0.164, 0.148, 0.008),
    (-0.25, 0.222, 0.184, 0.008),
    (0.04, 0.246, 0.198, 0.004),
    (0.30, 0.224, 0.186, 0.000),
    (0.53, 0.178, 0.157, -0.006),
    (0.72, 0.122, 0.116, -0.008),
    (0.87, 0.071, 0.075, -0.007),
    (0.96, 0.026, 0.035, -0.004),
]


def profile(t):
    scaled = max(0.0, min(0.999999, t)) * (len(PROFILE) - 1)
    i = int(scaled)
    u = scaled - i
    p0 = PROFILE[max(0, i - 1)]
    p1 = PROFILE[i]
    p2 = PROFILE[min(len(PROFILE) - 1, i + 1)]
    p3 = PROFILE[min(len(PROFILE) - 1, i + 2)]
    out = []
    for j in range(4):
        out.append(
            0.5
            * (
                2 * p1[j]
                + (-p0[j] + p2[j]) * u
                + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * u * u
                + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * u * u * u
            )
        )
    return out


def body_point(x, angle, offset=0.0):
    t = max(0.0, min(1.0, (x + 1.04) / 2.0))
    px, ry, rz, cy = profile(t)
    normal = Vector((0.0, cos(angle) / max(ry, 1e-4), sin(angle) / max(rz, 1e-4))).normalized()
    point = Vector((px, cy + ry * cos(angle), rz * sin(angle))) + normal * offset
    return point, normal


def smoothstep(a, b, x):
    q = max(0.0, min(1.0, (x - a) / (b - a)))
    return q * q * (3.0 - 2.0 * q)


def angular_distance(a, b):
    return abs((a - b + pi) % (2.0 * pi) - pi)


def koi_color(x, angle):
    ivory = Vector((0.91, 0.83, 0.70))
    orange = Vector((0.83, 0.105, 0.026))
    ink = Vector((0.026, 0.024, 0.021))
    dorsal = abs((angle + pi) % (2.0 * pi) - pi)
    patches = [
        (0.71, 0.55, 1.48),
        (0.39, 0.78, 1.36),
        (0.04, 0.34, 1.27),
        (-0.30, 0.74, 1.42),
        (-0.67, 0.45, 1.32),
        (-0.88, 0.68, 1.18),
    ]
    red = 0.0
    for center, width, height in patches:
        dist = ((x - center) / width) ** 2 + (dorsal / height) ** 2
        red = max(red, 1.0 - smoothstep(0.72, 1.17, dist))
    color = ivory.lerp(orange, red)
    black_patches = [(-0.55, 0.27, 0.24), (-0.05, 0.25, 0.22), (0.47, 0.20, 0.20)]
    black = 0.0
    for center, width, height in black_patches:
        dist = ((x - center) / width) ** 2 + (dorsal / height) ** 2
        black = max(black, 1.0 - smoothstep(0.68, 1.1, dist))
    return color.lerp(ink, black * 0.84)


def set_point_colors(mesh, colors, name="KoiColor"):
    layer = mesh.color_attributes.new(name=name, type="FLOAT_COLOR", domain="POINT")
    flat = []
    for color in colors:
        flat.extend((color[0], color[1], color[2], 1.0))
    layer.data.foreach_set("color", flat)


def make_body(material):
    rings, around = 176, 96
    vertices, faces, colors = [], [], []
    for i in range(rings + 1):
        t = i / rings
        x, ry, rz, cy = profile(t)
        for j in range(around):
            angle = 2.0 * pi * j / around
            vertices.append((x, cy + ry * cos(angle), rz * sin(angle)))
            colors.append(koi_color(x, angle))
    for i in range(rings):
        for j in range(around):
            a = i * around + j
            b = i * around + (j + 1) % around
            c = (i + 1) * around + (j + 1) % around
            d = (i + 1) * around + j
            faces.append((a, b, c, d))
    mesh = bpy.data.meshes.new("KoiBody_HighResolution")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    set_point_colors(mesh, colors)
    obj = bpy.data.objects.new("Koi_Body", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    smooth_mesh(obj)
    return obj


def make_scales(material):
    vertices, faces, colors = [], [], []
    columns, rows, sides, perimeter = 34, 9, 2, 8
    for side in range(sides):
        sign = -1.0 if side else 1.0
        for col in range(columns):
            x = -0.73 + col * (1.25 / (columns - 1))
            for row in range(rows):
                theta = 0.20 + row * 0.135
                theta *= sign
                center, normal = body_point(x, theta, 0.0025)
                base = koi_color(x, theta)
                scale_color = base.lerp(Vector((1.0, 0.91, 0.79)), 0.22)
                start = len(vertices)
                vertices.append(tuple(center))
                colors.append(scale_color)
                for k in range(perimeter):
                    angle = 2.0 * pi * k / perimeter
                    dx = 0.021 * cos(angle)
                    da = 0.093 * sin(angle)
                    point, local_normal = body_point(x + dx, theta + da * sign, 0.0032)
                    vertices.append(tuple(point))
                    colors.append(scale_color.lerp(Vector((1.0, 0.97, 0.88)), 0.08))
                for k in range(perimeter):
                    faces.append((start, start + 1 + k, start + 1 + (k + 1) % perimeter))
    mesh = bpy.data.meshes.new("KoiScales_Detailed")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    set_point_colors(mesh, colors)
    obj = bpy.data.objects.new("Koi_Scales", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    smooth_mesh(obj)
    return obj


def create_grid(name, nu, nv, point_fn, color_fn, material):
    vertices, faces, colors = [], [], []
    for i in range(nu + 1):
        u = i / nu
        for j in range(nv + 1):
            v = j / nv
            point = point_fn(u, v)
            vertices.append(tuple(point))
            colors.append(color_fn(u, v))
    row = nv + 1
    for i in range(nu):
        for j in range(nv):
            a = i * row + j
            faces.append((a, a + row, a + row + 1, a + 1))
    mesh = bpy.data.meshes.new(name + "_Mesh")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    set_point_colors(mesh, colors, "FinColor")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    smooth_mesh(obj)
    return obj


def make_rays(name, paths, normal, material, width=0.0022):
    vertices, faces = [], []
    normal = Vector(normal).normalized()
    for path in paths:
        points = [Vector(point) for point in path]
        base = len(vertices)
        for i, point in enumerate(points):
            tangent = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
            side = tangent.cross(normal).normalized() * width
            vertices.extend((tuple(point - side + normal * 0.003), tuple(point + side + normal * 0.003)))
        for i in range(len(points) - 1):
            a = base + i * 2
            faces.append((a, a + 1, a + 3, a + 2))
    mesh = bpy.data.meshes.new(name + "_Mesh")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    return obj


def make_fins(fin_material, ray_material):
    fin_base = Vector((0.80, 0.20, 0.15))
    fin_edge = Vector((0.98, 0.73, 0.61))
    blend_color = lambda u, v: fin_base.lerp(fin_edge, 0.22 * v + 0.18 * (1.0 - u))

    def tail(u, v):
        across = 2.0 * v - 1.0
        x = -0.91 - 0.61 * u * (0.63 + 0.37 * abs(across)) + 0.19 * u * (1.0 - abs(across))
        y = across * (0.055 + 0.31 * u)
        z = 0.008 * sin(u * pi) * (1.0 - abs(across))
        return (x, y, z)

    create_grid("Koi_CaudalFin", 36, 44, tail, blend_color, fin_material)
    tail_rays = []
    for k in range(17):
        across = -0.92 + k * 1.84 / 16
        tail_rays.append([tail(u / 12, (across + 1) / 2) for u in range(13)])
    make_rays("Koi_CaudalRays", tail_rays, (0, 0, 1), ray_material)

    def dorsal(u, v):
        x = -0.66 + 1.03 * u
        _, ry, _, cy = profile(max(0.0, min(1.0, (x + 1.04) / 2.0)))
        rise = 0.17 * pow(max(0.0, sin(pi * u)), 0.62)
        return (x, cy + ry * 0.94 + rise * v, 0.006 + 0.012 * sin(pi * v))

    create_grid("Koi_DorsalFin", 42, 12, dorsal, blend_color, fin_material)
    dorsal_rays = []
    for k in range(13):
        u = 0.04 + k * 0.92 / 12
        dorsal_rays.append([dorsal(u, v / 10) for v in range(11)])
    make_rays("Koi_DorsalRays", dorsal_rays, (0, 0, 1), ray_material)

    pectoral_rays = []
    for side in (-1.0, 1.0):
        def pectoral(u, v):
            across = 2.0 * v - 1.0
            x = 0.30 - 0.48 * u + 0.12 * abs(across) * u
            y = -0.055 - 0.045 * u + across * 0.105 * u
            z = side * (0.135 + 0.255 * u + 0.060 * (1.0 - abs(across)) * u)
            return (x, y, z)

        create_grid("Koi_PectoralFin_" + str(int(side)), 22, 22, pectoral, blend_color, fin_material)
        for k in range(9):
            across = -0.88 + k * 1.76 / 8
            pectoral_rays.append([pectoral(u / 10, (across + 1) / 2) for u in range(11)])

        def pelvic(u, v):
            across = 2.0 * v - 1.0
            return (
                -0.31 - 0.26 * u + 0.08 * abs(across) * u,
                -0.15 - 0.07 * u + across * 0.055 * u,
                side * (0.095 + 0.17 * u + 0.045 * (1.0 - abs(across)) * u),
            )

        create_grid("Koi_PelvicFin_" + str(int(side)), 16, 16, pelvic, blend_color, fin_material)

    make_rays("Koi_PectoralRays", pectoral_rays, (0, 1, 0), ray_material, 0.0018)

    def anal(u, v):
        across = 2.0 * v - 1.0
        x = -0.68 + 0.47 * u
        return (x, -0.15 - 0.12 * u * (1.0 - 0.45 * abs(across)), across * (0.025 + 0.075 * u))

    create_grid("Koi_AnalFin", 20, 18, anal, blend_color, fin_material)


def add_uv_sphere(name, location, scale, material, segments=32, rings=20):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.scale = scale
    obj.data.materials.append(material)
    smooth_mesh(obj)
    return obj


def make_jaw(material):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, location=(0, 0, 0))
    jaw = bpy.context.object
    jaw.name = "Koi_LowerJaw"
    jaw.scale = (0.105, 0.044, 0.108)
    for vertex in jaw.data.vertices:
        vertex.co.x += 0.765
        vertex.co.y -= 0.034
    jaw.data.materials.append(material)
    smooth_mesh(jaw)
    jaw.shape_key_add(name="Basis")
    opened = jaw.shape_key_add(name="MouthOpen")
    pivot = Vector((0.705, -0.02, 0.0))
    angle = -0.46
    for index, vertex in enumerate(jaw.data.vertices):
        p = vertex.co.copy() - pivot
        opened.data[index].co = pivot + Vector((p.x * cos(angle) - p.y * sin(angle), p.x * sin(angle) + p.y * cos(angle), p.z))
    return jaw, opened


def make_whiskers(material):
    paths = []
    for side in (-1.0, 1.0):
        paths.append(
            [
                (0.84, -0.025, side * 0.055),
                (0.91, -0.055, side * 0.105),
                (0.94, -0.105, side * 0.17),
            ]
        )
    make_rays("Koi_Barbels", paths, (0, 1, 0), material, 0.005)


def add_bite_animation(jaw, opened):
    keys = jaw.data.shape_keys
    keys.animation_data_create()
    keys.name = "Koi_MouthShapeKeys"
    for frame, value in ((1, 0.0), (5, 0.9), (10, 0.0)):
        opened.value = value
        opened.keyframe_insert(data_path="value", frame=frame, group="Mouth")
    keys.animation_data.action.name = "Bite"


def setup_preview():
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 1000
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(PREVIEW_PATH)
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "AgX"
    scene.camera.data.type = "ORTHO"
    scene.camera.data.ortho_scale = 3.55
    scene.camera.location = (0.04, 0.28, 5.6)
    target = Vector((0.0, 0.02, 0.0))
    scene.camera.rotation_euler = (target - scene.camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.world.color = (0.014, 0.055, 0.071)
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.014, 0.055, 0.071, 1)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.45
    for name, location, power, size, color in [
        ("Key_Softbox", (0.2, 2.6, -2.8), 780, 3.1, (1.0, 0.82, 0.66)),
        ("Fill_Softbox", (1.5, 0.3, 2.5), 520, 2.6, (0.60, 0.83, 1.0)),
        ("Rim_Softbox", (-2.4, 1.0, -0.6), 640, 2.1, (1.0, 0.38, 0.19)),
    ]:
        data = bpy.data.lights.new(name, "AREA")
        data.energy = power
        data.shape = "DISK"
        data.size = size
        data.color = color
        obj = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(obj)
        obj.location = location
        obj.rotation_euler = (Vector((0, 0, 0)) - obj.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.filepath = str(PREVIEW_PATH)
    scene.render.image_settings.file_format = "PNG"
    scene.render.resolution_percentage = 75
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.film_transparent = False
    scene.camera.data.lens = 50


def main():
    clear_scene()
    body_mat = make_vertex_material("Koi_Satin_Skin", roughness=0.27, metallic=0.08, clearcoat=0.38)
    scale_mat = make_vertex_material("Koi_Pearl_Scales", roughness=0.24, metallic=0.16, clearcoat=0.5)
    fin_mat = make_vertex_material(
        "Koi_Translucent_Fins", roughness=0.29, metallic=0.0, clearcoat=0.25, alpha=0.78
    )
    ray_mat = make_material("Koi_Fin_Rays", (0.98, 0.71, 0.52), roughness=0.26, metallic=0.04)
    ivory = make_material("Koi_Ivory", (0.91, 0.80, 0.64), roughness=0.27, clearcoat=0.28)
    gold = make_material("Koi_Iris", (0.91, 0.48, 0.11), roughness=0.22, metallic=0.08)
    black = make_material("Koi_Pupil", (0.012, 0.018, 0.021), roughness=0.12, clearcoat=0.7)
    cavity = make_material("Koi_MouthInterior", (0.095, 0.019, 0.016), roughness=0.42)

    body = make_body(body_mat)
    scales = make_scales(scale_mat)
    make_fins(fin_mat, ray_mat)
    make_whiskers(ivory)

    add_uv_sphere("Koi_MouthCavity", (0.86, -0.005, 0.0), (0.045, 0.038, 0.067), cavity, 32, 18)
    add_uv_sphere("Koi_UpperLip", (0.84, 0.006, 0.0), (0.078, 0.027, 0.10), ivory, 32, 18)
    jaw, opened = make_jaw(ivory)
    add_bite_animation(jaw, opened)

    for side in (-1.0, 1.0):
        add_uv_sphere("Koi_EyeRim_" + str(int(side)), (0.60, 0.083, side * 0.143), (0.051, 0.048, 0.027), gold, 32, 20)
        add_uv_sphere("Koi_Eye_" + str(int(side)), (0.612, 0.086, side * 0.161), (0.032, 0.034, 0.020), black, 32, 20)
        add_uv_sphere("Koi_EyeGlint_" + str(int(side)), (0.621, 0.099, side * 0.178), (0.009, 0.010, 0.006), ivory, 16, 12)
        # Fine gill arc, intentionally shallow against the cheek.
        points = []
        for i in range(13):
            t = i / 12
            x = 0.41 - 0.055 * sin(pi * t)
            angle = side * (0.62 + t * 1.10)
            point, normal = body_point(x, angle, 0.006)
            points.append(tuple(point))
        make_rays("Koi_Gill_" + str(int(side)), [points], (0, 1, 0), ray_mat, 0.0025)

    # Keep the eye and mouth close to the origin expected by the current +X-forward school.
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = 10
    scene.render.fps = 30
    scene.camera = bpy.data.objects.new("PreviewCamera", bpy.data.cameras.new("PreviewCamera"))
    bpy.context.collection.objects.link(scene.camera)
    setup_preview()
    bpy.context.view_layer.objects.active = body
    body.select_set(True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_PATH),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_animations=True,
        export_morph=True,
        export_materials="EXPORT",
        export_vertex_color="MATERIAL",
        export_cameras=False,
        export_lights=False,
    )
    scene.render.resolution_percentage = 75
    bpy.ops.render.render(write_still=True)
    print("Koi model saved:", BLEND_PATH)
    print("GLB exported:", GLB_PATH)
    print("Preview rendered:", PREVIEW_PATH)


if __name__ == "__main__":
    main()
