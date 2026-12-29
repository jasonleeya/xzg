"""Blender 5.2 • blender -b -P scripts/optimize_neon_fish.py -- INPUT.glb OUTPUT.glb

专用于 Hi3D 霓虹灯鱼 allparts_20261229_020446。输入在 Blender 中朝 -X，Z 向上。
"""
import sys
from math import atan2, cos, sin, tau
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector


def reduce_fish(source):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # 先焊接 UV 分区的同位置顶点，避免减面和弯曲时在两片之间出现裂缝。
    bpy.ops.import_scene.gltf(filepath=str(source), merge_vertices=True)
    fish = next(o for o in bpy.context.scene.objects if o.type == "MESH")
    fish.parent = None
    bpy.context.view_layer.objects.active = fish
    fish.select_set(True)
    decimate = fish.modifiers.new("Realtime", "DECIMATE")
    decimate.ratio = 0.007
    decimate.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=decimate.name)
    return fish


def mark_fins(mesh):
    body = mesh.materials[0]
    fin = body.copy()
    fin.name = "NeonFish_Fins_Translucent"
    fin.node_tree.nodes.get("Principled BSDF").inputs["Alpha"].default_value = 0.42
    fin.surface_render_method = "BLENDED"
    mesh.materials.append(fin)
    # 先排除厚实的躯干，再沿背部和腹部的轮廓选出鳍膜。两侧胸鳍保留原色。
    for face in mesh.polygons:
        x, y, z = face.center
        tail = x > 0.35 or (x > 0.29 and (z > 0.05 or z < -0.031))
        dorsal = -0.105 < x < 0.095 and z > 0.098 - 0.18 * x
        anal = -0.075 < x < 0.205 and z < -0.117 + 0.42 * x
        if tail or (abs(y) < 0.018 and (dorsal or anal)):
            face.material_index = 1


def lip_section(angle, opened):
    """从吻端外缘绕过唇缘再折入口腔，各圈在闭合和张开时顶点一一对应。"""
    side, height = cos(angle), sin(angle)
    # 下颌比上唇活动范围大，靠两侧嘴角过渡到零。
    gape = opened * (0.019 if height > 0 else 0.036)
    base = -0.049 - 0.008 * side**2
    tip = -0.463 - 0.035 * height**2 + 0.001 * height
    tip -= opened * (0.007 if height > 0 else -0.006) * height**2
    for depth, width, radius, flex in [
        (0.011, 0.037, 0.021, 0.62),
        (0.002, 0.034, 0.014, 0.94),
        (0.000, 0.032, 0.007, 1.00),
        (0.004, 0.030, 0.0015, 1.00),
        (0.017, 0.027, 0.001, 0.86),
        (0.042, 0.017, 0.001, 0.42),
    ]:
        yield Vector((tip + depth, side * width - 0.003, base + height * (radius + gape * flex)))


def make_mouth(fish):
    mesh = fish.data
    # 原图只有闭合的唇纹，新增的内壁用独立顶点色，避免张嘴时拉伸原图。
    lips = bpy.data.materials.new("NeonMouth")
    lips.use_nodes = True
    nodes = lips.node_tree.nodes
    color_node = nodes.new("ShaderNodeVertexColor")
    color_node.layer_name = "LipShade"
    lips.node_tree.links.new(color_node.outputs["Color"], nodes["Principled BSDF"].inputs["Base Color"])
    mesh.materials.append(lips)
    albedo = mesh.materials[0].node_tree.nodes["Principled BSDF"].inputs["Base Color"].links[0].from_node.image
    width, height = albedo.size

    def edge_color(uv, under):
        offset = 4 * (int(uv.y * height) * width + int(uv.x * width))
        # 下颌背光，需要额外补偿亮度。
        return Vector(albedo.pixels[offset:offset + 3]) * (0.65 + 0.85 * under)

    bm = bmesh.new()
    bm.from_mesh(mesh)

    # 沿贴合口鼻的弧面截下封死的唇缝，保留脸颊、眼睛和鱼身原有拓扑与 UV。
    def cut_x(p):
        return -0.45 - 15 * (p.z + 0.049)**2 - (p.y + 0.003)**2

    for v in bm.verts:
        v.co.x -= cut_x(v.co)
    bmesh.ops.bisect_plane(
        bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-6,
        plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_inner=True,
    )
    for v in bm.verts:
        v.co.x += cut_x(v.co)

    border = [e for e in bm.edges if e.is_boundary]
    assert border and all(v.co.x < -0.44 for e in border for v in e.verts)
    uv = bm.loops.layers.uv.active
    tint = bm.verts.layers.float_color.new("LipShade")
    throat = bm.verts.new((-0.423, -0.003, -0.055))
    throat[tint] = (0, 0, 0, 1)
    strips, opened = {}, {}
    # 切口有些很短的折返边。沿边界弧长排布唇圈，防止张开时内壁交叉。
    ring = {edge.link_loops[0].vert: edge.link_loops[0] for edge in border}
    v = max(ring, key=lambda v: v.co.z)
    angle = atan2((v.co.z + 0.049) * 1.3, v.co.y + 0.003)
    rad_per_unit = tau / sum(e.calc_length() for e in border)
    for _ in range(len(ring)):
        loop = ring[v]
        # 上唇偏青灰，下唇为腹部银白色，往里逐渐过渡到暗红色。
        under = max(0, min(1, 0.3 - sin(angle) * 1.6))
        skin = Vector((0.055, 0.105, 0.14)).lerp(Vector((0.83, 0.93, 0.97)), under)
        sampled = edge_color(loop[uv].uv, under)
        v[tint] = (*sampled, 1)
        shades = [sampled.lerp(skin, 0.65), skin.lerp(Vector((0.56, 0.43, 0.40)), 0.35), (0.42, 0.26, 0.23),
                  (0.15, 0.044, 0.038), (0.041, 0.009, 0.011), (0.007, 0.002, 0.003)]
        strip = [v]
        for rest, target, color in zip(lip_section(angle, 0), lip_section(angle, 1), shades):
            point = bm.verts.new(rest)
            point[tint] = (*color, 1)
            opened[point] = target
            strip.append(point)
        strips[v] = strip
        angle += loop.edge.calc_length() * rad_per_unit
        v = loop.link_loop_next.vert
    assert len(strips) == len(border)

    for edge in border:
        a = edge.link_loops[0]
        b = a.link_loop_next
        left, right = strips[a.vert], strips[b.vert]
        for i in range(len(left)):
            quad = (right[i], left[i], left[i + 1], right[i + 1]) if i + 1 < len(left) else (
                right[i], left[i], throat)
            bm.faces.new(quad).material_index = 2

    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.verts.index_update()
    targets = {v.index: co for v, co in opened.items()}
    bm.to_mesh(mesh)
    bm.free()
    mesh.color_attributes.active_color = mesh.color_attributes["LipShade"]
    for f in mesh.polygons:
        f.use_smooth = True

    # 在资产里对正鱼头和嘴尖，导出后 +X 为前方、+Y 向上。
    def align(p):
        return (-p.x - 0.031, -p.y - 0.003, p.z - 0.07 * p.x + 0.0116)

    for v in mesh.vertices:
        v.co = align(v.co)
    fish.shape_key_add(name="Basis", from_mix=False)
    jaw = fish.shape_key_add(name="MouthOpen", from_mix=False)
    for i, co in targets.items():
        jaw.data[i].co = align(co)
    jaw.value = 0
    fish.active_shape_key_index = 0


def rig_spine(fish):
    """头部固定，沿后半身到尾尖放置连续的脊椎关节。"""
    armature = bpy.data.armatures.new("NeonSpine")
    rig = bpy.data.objects.new("NeonRig", armature)
    bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    joints = [0.47, 0.20, 0.08, -0.04, -0.16, -0.27, -0.36, -0.45, -0.54]
    groups = []
    parent = None
    for i, (start, end) in enumerate(zip(joints, joints[1:])):
        bone = armature.edit_bones.new("Head" if not i else f"Spine_{i}")
        bone.head, bone.tail = (start, 0, 0), (end, 0, 0)
        if parent:
            bone.parent = parent
            bone.use_connect = True
        groups.append(fish.vertex_groups.new(name=bone.name))
        parent = bone
    bpy.ops.object.mode_set(mode="OBJECT")
    centers = [(a + b) / 2 for a, b in zip(joints, joints[1:])]
    for vertex in fish.data.vertices:
        x = vertex.co.x
        i = next((i for i, c in enumerate(centers[1:]) if x >= c), len(groups) - 1)
        t = 0 if i == len(groups) - 1 else max(0, (centers[i] - x) / (centers[i] - centers[i + 1]))
        groups[i].add([vertex.index], 1 - t, "REPLACE")
        if t:
            groups[i + 1].add([vertex.index], t, "REPLACE")
    fish.parent = rig
    fish.modifiers.new("Spine", "ARMATURE").object = rig


def export_fish(fish, output):
    fish.name = "NeonFish"
    mark_fins(fish.data)
    make_mouth(fish)
    rig_spine(fish)
    bpy.context.view_layer.update()
    bpy.ops.export_scene.gltf(
        filepath=str(output), export_format="GLB", export_yup=True,
        export_animations=False, export_skins=True, export_morph=True,
        export_morph_normal=True, export_vertex_color="MATERIAL", export_all_vertex_colors=False,
        export_materials="EXPORT", export_cameras=False, export_lights=False,
    )
    print(f"Exported {output} • {len(fish.data.polygons)} triangles")


if __name__ == "__main__":
    source, output = [Path(p).resolve() for p in sys.argv[sys.argv.index("--") + 1:]]
    if source == output:
        raise ValueError("输出文件不能覆盖原模型")
    export_fish(reduce_fish(source), output)
