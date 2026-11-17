"""The artist's Cheese (delivery 16-11-2026) behind the same call as the procedural one, so
build_cheese_home.py can render the set with either.

`cheese_cat.build_cat(coll, pose, expr)` returns a root empty that owns every part and carries
`head_local`; this does the same, from `source/cat_artist_rigged.blend` — the delivery with the
skeleton `rig_artist_cat.py` binds to it. Poses are bone rotations on that rig (POSES below),
measured in the delivery's centimetres and applied before the meshes are handed back.

His face is PAINTED into the atlas — eyes shut in a happy ^^ , a thin smiling line — and the UVs
are scattered per polygon (an eye's 44 faces span the whole 0..1 square), so there is no island to
repaint: expressions cannot come from the texture. Two things follow:
  • `blink` is dropped. His eyes are already closed and there is no geometry to close; a crop of it
    would be the idle crop. A serene monk cat who never opens his eyes is a character, not a bug.
  • `talk` and `smug` are MODELLED: a small dark mouth sits just off the muzzle (MOUTH below),
    parented to the Head bone so it follows the pose. The painted smile stays underneath.
`EXPRESSIONS` is what build_cheese_home may ask for; anything else renders as idle.
"""
import os

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
BLEND = os.path.join(HERE, "..", "source", "cat_artist_rigged.blend")
# the delivery is authored in centimetres; 71.3 units tall
UNIT = 0.01
EXPRESSIONS = ('talk', 'smug')

# the muzzle, measured: nose tip (0, -9.49, 54.27); the head surface is at y -8.9 at z 52, -8.1 at
# z 50. A mouth therefore sits at z ~52, just in front of y -8.9.
MOUTH = {
    'talk': dict(z=51.4, y=-8.7, w=3.6, h=2.8, tilt=0.0, shift=0.0),
    'smug': dict(z=52.0, y=-8.8, w=4.0, h=1.1, tilt=0.30, shift=0.7),
}

# pose bone -> (location, rotation_euler) in the rig's own space. The leg bones point DOWN, so a
# negative X rotation swings the knee forward; `Root` carries the drop onto the haunches.
POSES = {
    'sit': {
        'Root':    ((0, -9, 0), (0, 0, 0)),
        'Thigh_L': (None, (-1.45, 0, 0)), 'Thigh_R': (None, (-1.45, 0, 0)),
        'Shin_L':  (None, (1.25, 0, 0)),  'Shin_R':  (None, (1.25, 0, 0)),
        'Chest':   (None, (0.10, 0, 0)),  'Head':    (None, (0.04, 0, 0)),
    },
    # the nap: legs folded right under him, the back rounded and the head sunk onto his chest.
    # A sit and a loaf at the sofa camera look the same unless the slump is this deep.
    'loaf': {
        'Root':    ((0, -22, 0), (0, 0, 0)),
        'Thigh_L': (None, (-2.25, 0, 0)), 'Thigh_R': (None, (-2.25, 0, 0)),
        'Shin_L':  (None, (2.25, 0, 0)),  'Shin_R':  (None, (2.25, 0, 0)),
        'Spine':   (None, (0.22, 0, 0)),
        'Chest':   (None, (0.34, 0, 0)),  'Head':    (None, (0.30, 0, 0)),
    },
    'stand': {},
}


def _mouth(coll, arm, expr):
    """The open mouth / smirk, as geometry: the painted one cannot change."""
    spec = MOUTH.get(expr)
    if spec is None:
        return None
    import bmesh
    me = bpy.data.meshes.new("Cheese_Mouth")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=1.0)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new("Cheese_Mouth", me)
    coll.objects.link(o)
    o.scale = (spec['w'] / 2, 0.9, spec['h'] / 2)
    o.location = (spec['shift'], spec['y'], spec['z'])
    o.rotation_euler = (0, spec['tilt'], 0)
    mat = bpy.data.materials.new("Cheese_MouthMat")
    mat.use_nodes = True
    b = mat.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.13, 0.05, 0.07, 1)
    b.inputs["Roughness"].default_value = 0.45
    me.materials.append(mat)
    # it rides the Head bone the way the skinned meshes do — a plain parent plus an armature
    # modifier and one vertex group. BONE parenting puts the child at the bone's tail and fights
    # the rig's 0.01 scale; the first try put his mouth on his chest.
    o.parent = arm
    g = o.vertex_groups.new(name='Head')
    g.add(range(len(me.vertices)), 1.0, 'REPLACE')
    o.modifiers.new('Armature', 'ARMATURE').object = arm
    return o


def build_cat(coll, pose='sit', expr='idle', name="Cheese"):
    with bpy.data.libraries.load(os.path.abspath(BLEND), link=False) as (src, dst):
        dst.objects = list(src.objects)
    arm, objs = None, []
    for o in dst.objects:
        if o is None:
            continue
        coll.objects.link(o)
        if o.type == 'ARMATURE':
            arm = o
        elif o.type == 'MESH':
            objs.append(o)
    if arm is None:
        raise RuntimeError(f"{BLEND} has no armature — run rig_artist_cat.py")

    for bone, (loc, rot) in POSES.get(pose, {}).items():
        pb = arm.pose.bones.get(bone)
        if pb is None:
            continue
        pb.rotation_mode = 'XYZ'
        if loc is not None:
            pb.location = loc
        pb.rotation_euler = rot
    bpy.context.view_layer.update()

    mouth = _mouth(coll, arm, expr)
    if mouth is not None:
        objs.append(mouth)

    root = bpy.data.objects.new(name, None)
    coll.objects.link(root)
    arm.parent = root
    for o in objs:
        o.parent = arm                       # the meshes ride the rig, the rig rides the root
    # the unit scale goes on the ARMATURE: place_cat() overwrites the ROOT's scale with its own
    arm.scale = (UNIT, UNIT, UNIT)
    bpy.context.view_layer.update()

    deps = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in objs:
        ev = o.evaluated_get(deps)
        me = ev.to_mesh()
        pts += [o.matrix_world @ v.co for v in me.vertices]
        ev.to_mesh_clear()
    zs = [p.z for p in pts]; xs = [p.x for p in pts]; ys = [p.y for p in pts]
    # stand him on the floor: the pose drops the hips below the rig's origin
    arm.location.z -= min(zs)
    bpy.context.view_layer.update()
    top = max(zs) - min(zs)
    print(f"[artist_cat] {len(objs)} meshes, {top:.3f} m tall ({pose}, expr {expr!r} ignored)")
    # his face is in the top third, behind the hat brim; the crop rect is measured from it
    root["head_local"] = [(min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, top * 0.80]
    return root
