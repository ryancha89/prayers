"""Skin the artist's Luna (delivery 16-11-2026) onto the OLD Luna's skeleton.

The delivery (`source/artist_1611/luna_artist_1611.blend`) is a static mesh set: no armature, no
vertex groups, no shape keys, authored in centimetres. The Luna already in this folder
(`source/luna_base.blend`) carries the 176-bone studio skeleton the whole pipeline is built on, so
the new meshes borrow its weights by nearest-surface transfer and ride the same armature — the same
trick as Saju's `tools/xb_rig/fit_outfit2_xb_f01.py`.

Alignment is MEASURED, not assumed: the delivery is scaled to the old height and both yaw 0° and
180° are scored by mean nearest-vertex distance to the old body; the better one wins and is printed.

The export carries the meshes, or the bind pose is lost on re-import (memory: rigify-as-animation-rig).

  blender -b --factory-startup --disable-autoexec -P 3d-modeling/luna/scripts/fit_artist_luna.py \
      -- <out.blend> <out.fbx>
"""
import math
import os
import sys

import bpy
from mathutils import Vector, kdtree

HERE = os.path.dirname(os.path.abspath(__file__))
LUNA = os.path.dirname(HERE)
OLD = os.path.join(LUNA, "source", "luna_base.blend")
NEW = os.path.join(LUNA, "source", "artist_1611", "luna_artist_1611.blend")

argv = sys.argv[sys.argv.index("--") + 1:]
OUT_BLEND, OUT_FBX = argv[0], argv[1]


def world_pts(objs):
    return [o.matrix_world @ v.co for o in objs for v in o.data.vertices]


def bounds(pts):
    xs = [p.x for p in pts]; ys = [p.y for p in pts]; zs = [p.z for p in pts]
    return (min(xs), max(xs), min(ys), max(ys), min(zs), max(zs))


def main():
    bpy.ops.wm.open_mainfile(filepath=OLD)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    old_meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    old_pts = world_pts(old_meshes)
    ox0, ox1, oy0, oy1, oz0, oz1 = bounds(old_pts)
    print(f"old Luna: {len(old_meshes)} meshes, {len(old_pts)} verts, height {oz1 - oz0:.3f} m, {len(arm.data.bones)} bones")

    # one source surface for the transfer: a joined copy of every old mesh, so each new vertex takes
    # the weights of whatever old part is nearest (hair from hair, skirt from skirt, skin from skin)
    bpy.ops.object.select_all(action='DESELECT')
    copies = []
    for o in old_meshes:
        c = o.copy(); c.data = o.data.copy()
        bpy.context.collection.objects.link(c)
        copies.append(c)
    for c in copies:
        c.select_set(True)
    bpy.context.view_layer.objects.active = copies[0]
    bpy.ops.object.join()
    src = bpy.context.view_layer.objects.active
    src.name = "SOURCE_old_luna"
    print(f"source surface: {len(src.data.vertices)} verts, {len(src.vertex_groups)} vertex groups")

    # only WEIGHTED source vertices go in the tree: the old set has props (the lantern) with no
    # groups at all, and a fallback that lands on one of those leaves the vertex pinned at the origin
    weighted = [v for v in src.data.vertices if any(g.weight > 0 for g in v.groups)]
    tree = kdtree.KDTree(len(weighted))
    for i, v in enumerate(weighted):
        tree.insert(src.matrix_world @ v.co, i)
    tree.balance()
    print(f"weighted source vertices: {len(weighted)}/{len(src.data.vertices)}")

    # the delivery
    with bpy.data.libraries.load(NEW, link=False) as (s, d):
        d.objects = list(s.objects)
    # link EVERY object, empties included: the delivery parents its skin to an empty that carries a
    # scale and an offset, and a mesh appended without it lands somewhere else entirely.
    linked = []
    for o in d.objects:
        if o is None:
            continue
        bpy.context.collection.objects.link(o)
        linked.append(o)
    bpy.context.view_layer.update()
    new_meshes = []
    for o in linked:
        if o.type != 'MESH':
            continue
        world = o.matrix_world.copy()      # bake the parent chain, then stand alone
        o.parent = None
        o.matrix_world = world
        new_meshes.append(o)
    for o in linked:
        if o.type != 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()
    npts = world_pts(new_meshes)
    nx0, nx1, ny0, ny1, nz0, nz1 = bounds(npts)
    scale = (oz1 - oz0) / (nz1 - nz0)
    print(f"artist Luna: {len(new_meshes)} meshes, {len(npts)} verts, raw height {nz1 - nz0:.2f} -> scale {scale:.5f}")

    def place(yaw):
        """Scale to the old height, drop the feet on the old floor, centre in x/y, yaw by `yaw`."""
        for o in new_meshes:
            o.matrix_world = (
                __import__("mathutils").Matrix.Translation(Vector((
                    (ox0 + ox1) / 2, (oy0 + oy1) / 2, oz0)))
                @ __import__("mathutils").Matrix.Rotation(yaw, 4, 'Z')
                @ __import__("mathutils").Matrix.Scale(scale, 4)
                @ __import__("mathutils").Matrix.Translation(Vector((
                    -(nx0 + nx1) / 2, -(ny0 + ny1) / 2, -nz0)))
                @ o.matrix_world
            )
        bpy.context.view_layer.update()

    # Which way each Luna faces is decided by the BACK OF THE HEAD, not by mean distance: both
    # wear a wide dress, so the distance score is nearly the same either way and it picked 180°
    # wrong once — the old Luna's back hair sits at +y, so she faces -y.
    def back_of_head(pts):
        zs = sorted(p.z for p in pts)
        cut = zs[int(len(zs) * 0.90)]           # the top tenth: head and hair
        head = [p for p in pts if p.z >= cut]
        return sum(p.y for p in head) / len(head) - sum(p.y for p in pts) / len(pts)

    old_back = back_of_head(old_pts)
    base = [o.matrix_world.copy() for o in new_meshes]
    place(0.0)
    new_back = back_of_head(world_pts(new_meshes))
    best_yaw = 0.0 if (old_back > 0) == (new_back > 0) else math.pi
    print(f"back of head: old {old_back * 1000:+.0f} mm, artist at yaw 0° {new_back * 1000:+.0f} mm "
          f"-> yaw {math.degrees(best_yaw):.0f}°")
    for o, m in zip(new_meshes, base):
        o.matrix_world = m
    place(best_yaw)
    pts = world_pts(new_meshes)
    sample = pts[:: max(1, len(pts) // 4000)]
    print(f"mean distance to the old Luna at that yaw: {sum(tree.find(p)[2] for p in sample) / len(sample) * 1000:.1f} mm")

    # weights, then the armature
    for o in new_meshes:
        mod = o.modifiers.new('weights', 'DATA_TRANSFER')
        mod.object = src
        mod.use_vert_data = True
        mod.data_types_verts = {'VGROUP_WEIGHTS'}
        mod.vert_mapping = 'POLYINTERP_NEAREST'
        mod.layers_vgroup_select_src = 'ALL'
        mod.layers_vgroup_select_dst = 'NAME'
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.datalayout_transfer(modifier=mod.name)
        bpy.ops.object.modifier_apply(modifier=mod.name)

        # Anything the surface transfer left empty (hair tips, a hem that reaches past the old
        # dress) takes the weights of the single nearest old vertex: better a stiff limb than a
        # vertex pinned at the origin.
        loose = [v for v in o.data.vertices if sum(g.weight for g in v.groups) <= 1e-6]
        for v in loose:
            _, idx, _ = tree.find(o.matrix_world @ v.co)
            for g in weighted[idx].groups:
                if g.weight <= 0:
                    continue
                name = src.vertex_groups[g.group].name
                grp = o.vertex_groups.get(name) or o.vertex_groups.new(name=name)
                grp.add([v.index], g.weight, 'REPLACE')
        still = sum(1 for v in o.data.vertices if sum(g.weight for g in v.groups) <= 1e-6)
        print(f"  {o.name!r}: {len(o.vertex_groups)} groups, nearest-vertex fallback on {len(loose)}, unweighted {still}/{len(o.data.vertices)}")

        # into the armature's own space, so no node scale is left behind
        o.data.transform(arm.matrix_world.inverted() @ o.matrix_world)
        o.matrix_world = arm.matrix_world.copy()
        o.parent = arm
        o.matrix_parent_inverse = arm.matrix_world.inverted()
        o.modifiers.new('Armature', 'ARMATURE').object = arm

    for o in old_meshes + [src]:
        bpy.data.objects.remove(o, do_unlink=True)

    # the delivery's images point at the artist's own folders: repoint them at the PNGs beside the
    # blend and pack them, or the whole Luna renders magenta
    art = os.path.join(LUNA, "source", "artist_1611")
    for img in bpy.data.images:
        if img.source != 'FILE':
            continue
        cand = os.path.join(art, os.path.basename(img.filepath))
        if os.path.exists(cand):
            img.filepath = cand
            img.reload()
    # `has_data` lies until an image is actually used — size is the honest check
    used = {n.image for o in bpy.data.objects if o.type == 'MESH' for m in o.data.materials if m and m.node_tree
            for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image}
    for i in sorted(used, key=lambda i: i.name):
        print(f"  texture {i.name}: {i.size[0]}x{i.size[1]}" + ("" if i.size[0] else "  *** NOT FOUND ***"))
    bpy.ops.file.pack_all()

    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND, compress=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.fbx(filepath=OUT_FBX, use_selection=False, apply_unit_scale=True,
                             apply_scale_options='FBX_SCALE_ALL', use_mesh_modifiers=False,
                             add_leaf_bones=False, bake_anim=False, mesh_smooth_type='FACE',
                             use_tspace=True, path_mode='COPY', embed_textures=False,
                             axis_forward='-Z', axis_up='Y')
    print("WROTE", OUT_BLEND, OUT_FBX)


main()
