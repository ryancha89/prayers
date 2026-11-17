"""Give the artist's Cheese (source/cat_artist_1611.blend) a skeleton, so he can sit and loaf.

The delivery is one static standing monk: 5 meshes, no armature, no vertex groups, no shape keys.
The story set asks for two poses (`sit` for four plates, `loaf` for the nap), so this builds a small
armature — hips/spine/chest/head, two legs, the hat riding the head — and binds the meshes with
automatic weights. The posing itself lives in artist_cat.py; this only produces the rigged source.

Measured from the delivery (centimetres, Z up, the cat faces -Y):
    body + robe   z  0.0 .. 47.5        head       z 17.7 .. 71.3
    hat           z 36.0 .. 66.5        face parts z 48.8 .. 61.8

    blender -b --factory-startup --disable-autoexec -P 3d-modeling/cheese/scripts/rig_artist_cat.py
"""
import os
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "source", "cat_artist_1611.blend")
TEX = os.path.join(HERE, "..", "source", "cat_artist_1611.png")
OUT = os.path.join(HERE, "..", "source", "cat_artist_rigged.blend")

# name: (head, tail, parent) in the delivery's centimetres
BONES = [
    ("Root",    (0,  0,  0.0), (0,  0,  6.0), None),
    ("Hips",    (0,  0, 16.0), (0,  0, 26.0), "Root"),
    ("Spine",   (0,  0, 26.0), (0,  0, 36.0), "Hips"),
    ("Chest",   (0,  0, 36.0), (0,  0, 45.0), "Spine"),
    ("Head",    (0,  0, 45.0), (0,  0, 62.0), "Chest"),
    ("Hat",     (0,  0, 62.0), (0,  0, 68.0), "Head"),
    ("Thigh_L", (9,  0, 16.0), (9,  0,  8.0), "Hips"),
    ("Shin_L",  (9,  0,  8.0), (9, -5,  2.0), "Thigh_L"),
    ("Thigh_R", (-9, 0, 16.0), (-9, 0,  8.0), "Hips"),
    ("Shin_R",  (-9, 0,  8.0), (-9, -5, 2.0), "Thigh_R"),
]


# The heat map cannot reach inside a sleeve or under a paw, and the nearest-vertex fallback above
# then copies whatever is CLOSEST IN SPACE — which in the sleeve pocket is the ruff hanging over the
# shoulder. Measured on the first binding: 1685 body vertices between z 20 and 30 (the cuffs and the
# paws, two dozen centimetres below the neck) came out driven by `Head` at weight 1.0, the hat brim
# came out driven by `Chest`, and the beads and whiskers by `Thigh_L/R`. Nothing of that shows at
# rest; the moment a pose turns a bone the cuff tears off the sleeve and the whiskers stay behind —
# which is exactly what every `sit` plate and the Unity room showed (17-11).
#
# So proximity is overruled by anatomy afterwards. The rig is a vertical chain, so the rules are
# heights in the delivery's centimetres, and a smoothing pass blends what the cuts leave hard.
NECK_Z = 40.0   # the Head bone starts at 45; the ruff and the chin cords reach a little below it
HIP_Z = 20.0    # nothing above this belongs to a leg
HEAD_ONLY_FLOOR = 36.0  # a mesh entirely above this is head furniture: hat, whiskers, face parts


def _torso_bone(z):
    """The chain bone a point at this height belongs to."""
    if z >= 30.0:
        return "Chest"
    if z >= 22.0:
        return "Spine"
    return "Hips"


def _sanitise(o, arm):
    """Overrule the heat map where it defies anatomy, then smooth the seams it leaves."""
    names = [g.name for g in o.vertex_groups]
    zs = [(o.matrix_world @ v.co).z for v in o.data.vertices]

    # Hat, whiskers, face parts: rigid head furniture. They must ride the head or they stay behind
    # when it turns — CheesePerformer in Unity turns it on every line.
    if min(zs) >= HEAD_ONLY_FLOOR:
        head = o.vertex_groups.get("Head") or o.vertex_groups.new(name="Head")
        idx = [v.index for v in o.data.vertices]
        for g in o.vertex_groups:
            if g.name != "Head":
                g.remove(idx)
        head.add(idx, 1.0, 'REPLACE')
        print(f"    {o.name!r}: head furniture — {len(idx)} verts pinned to Head")
        return

    moved = 0
    for v, z in zip(o.data.vertices, zs):
        w = {names[g.group]: g.weight for g in v.groups if g.weight > 0}
        fixed = {}
        for bone, weight in w.items():
            if bone in ("Head", "Hat") and z < NECK_Z:
                bone = _torso_bone(z)
            elif bone.startswith(("Thigh", "Shin")) and z > HIP_Z:
                bone = _torso_bone(z)
            fixed[bone] = fixed.get(bone, 0.0) + weight
        if fixed != w:
            moved += 1
            for g in o.vertex_groups:
                g.remove([v.index])
            for bone, weight in fixed.items():
                (o.vertex_groups.get(bone) or o.vertex_groups.new(name=bone)).add(
                    [v.index], weight, 'REPLACE')
    print(f"    {o.name!r}: anatomy overruled proximity on {moved} verts")

    # The rules cut on a height, so neighbours can still land on different bones with no blend
    # between them. Smoothing over the mesh's own edges turns those cuts into gradients; the
    # normalise afterwards keeps every vertex summing to 1 so nothing shrinks.
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.5, repeat=4)
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)


def main():
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(SRC))
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    # the delivery parents its meshes to empties that carry the 71× scale: bake it, then stand alone
    for o in meshes:
        w = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = w
    for o in list(bpy.data.objects):
        if o.type != 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ v.co for o in meshes for v in o.data.vertices]
    print(f"{len(meshes)} meshes, {len(pts)} verts, {max(p.z for p in pts) - min(p.z for p in pts):.1f} cm tall")

    arm_data = bpy.data.armatures.new("CheeseRig")
    arm = bpy.data.objects.new("CheeseRig", arm_data)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    made = {}
    for name, head, tail, parent in BONES:
        b = arm_data.edit_bones.new(name)
        b.head, b.tail = Vector(head), Vector(tail)
        if parent:
            b.parent = made[parent]
            b.use_connect = False
        made[name] = b
    bpy.ops.object.mode_set(mode='OBJECT')

    # one material on the delivered atlas, same as artist_cat.py builds at render time
    img = bpy.data.images.load(os.path.abspath(TEX), check_existing=True)
    mat = bpy.data.materials.new("CheeseArtist")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.62
    tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = img
    mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    for o in meshes:
        o.data.materials.clear()
        o.data.materials.append(mat)
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        arm.select_set(True)
        bpy.context.view_layer.objects.active = arm
        try:
            bpy.ops.object.parent_set(type='ARMATURE_AUTO')
            how = "automatic"
        except RuntimeError as e:              # heat-map binding needs a closed surface
            bpy.ops.object.parent_set(type='ARMATURE_ENVELOPE')
            how = f"envelope ({e})"
        # the heat map leaves pockets unweighted (inside the robe, under the paws); those vertices
        # would stay behind at rest while the rest of him moves, so they copy the nearest weighted one
        from mathutils import kdtree
        good = [v for v in o.data.vertices if sum(g.weight for g in v.groups) > 1e-6]
        loose = [v for v in o.data.vertices if sum(g.weight for g in v.groups) <= 1e-6]
        if loose and good:
            tree = kdtree.KDTree(len(good))
            for i, v in enumerate(good):
                tree.insert(v.co, i)
            tree.balance()
            for v in loose:
                _, idx, _ = tree.find(v.co)
                for g in good[idx].groups:
                    if g.weight > 0:
                        o.vertex_groups[g.group].add([v.index], g.weight, 'REPLACE')
        _sanitise(o, arm)
        still = sum(1 for v in o.data.vertices if sum(g.weight for g in v.groups) <= 1e-6)
        print(f"  {o.name!r}: {how}, {len(o.vertex_groups)} groups, "
              f"nearest-vertex fallback on {len(loose)}, unweighted {still}/{len(o.data.vertices)}")

    # the delivery carries image blocks pointing at the artist's own folders; they are on no
    # material here and pack_all() refuses the whole file over them
    for i in list(bpy.data.images):
        if i is not img and i.source == 'FILE':
            bpy.data.images.remove(i)
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(OUT), compress=True)
    print("WROTE", os.path.abspath(OUT))


main()
