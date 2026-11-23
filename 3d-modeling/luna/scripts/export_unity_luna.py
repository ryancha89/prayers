"""Export the artist's Luna into the Saju Unity project's character layout.

    /Applications/Blender.app/Contents/MacOS/Blender -b --python \
        3d-modeling/luna/scripts/export_unity_luna.py

Input  : output/artist/luna_artist_rigged.blend — the 16-11 delivery skinned onto the 176-bone
         skeleton that f_char_003 (Go Yunjung) also carries, so HER clips drive this body.
Output : Saju/Assets/Art/1.character/f_char_luna/0.model/Luna_Avatar.fbx + 1.textures/*.png

WHY A SCRIPT AND NOT A HAND EXPORT
The delivery's own names are `fantasy+dress+3d+model.001` … `Material.007`, which say nothing and
would become the FBX material names Unity remaps against — the f_char_003 import already lost a
pass to a remap table keyed on names nobody had read off the asset. Each mesh is identified here
by its texture and its height above the floor (verified by rendering each group on its own), and
renamed before the export, so the names in Unity are the names in this file.

    Female_Anime_2_skin            Face.png   z 1.56..1.76  → Face_Geo     / luna_face
    fantasy+dress+3d+model1        Body.png   z 0.04..1.59  → Body_Geo     / luna_body
    fantasy+dress+3d+model.003     Hair.png   z 0.64..1.80  → Hair_Geo     / luna_hair
    fantasy+dress+3d+model1_2.001  Dress.png  z 0.00..1.55  → Dress_Geo    / luna_dress
    fantasy+dress+3d+model.006     a1.png     z 0.70..1.62  → Jewelry_Geo  / luna_jewelry
    fantasy+dress+3d+model.001     a2.png     z 1.46..1.75  → Ribbon_Geo   / luna_trim
    fantasy+dress+3d+model.002     a2.png     z 0.13..0.32  → Shoes_Geo    / luna_trim

The two a2 meshes (the hair ribbon and the shoes) share one texture, so they share one material —
the same call f_char_003's two hair meshes got.

TEXTURES ARE CAPPED AT 2048 ON THE WAY OUT. Four of the six are 4096² and Dress.png alone is 10 MB;
the project ships phones (EmbeddedTextureBudgetTests), and a 4K map that Unity imports at 2048
anyway is 10 MB of repository for nothing. The originals stay in source/artist_1611/.

BASE COLOUR ONLY. The delivery has no normal, metallic or roughness maps — unlike f_char_003's set
there is nothing to pack into a MAS, and inventing one would be inventing a surface.
"""
import bpy
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
BLEND = HERE / 'output/artist/luna_artist_rigged.blend'
UNITY = Path('/Users/admin/Documents/Work/Prayers/Saju/Assets/Art/1.character/f_char_luna')
MODEL = UNITY / '0.model'
TEX = UNITY / '1.textures'
MAX_TEXTURE = 2048

# delivery mesh name → (Unity mesh name, material name, the image that proves it is this mesh)
PARTS = {
    'Female_Anime_2_skin':           ('Face_Geo',    'luna_face',    'Face.png'),
    'fantasy+dress+3d+model1':       ('Body_Geo',    'luna_body',    'Body.png'),
    'fantasy+dress+3d+model.003':    ('Hair_Geo',    'luna_hair',    'Hair.png'),
    'fantasy+dress+3d+model1_2.001': ('Dress_Geo',   'luna_dress',   'Dress.png'),
    'fantasy+dress+3d+model.006':    ('Jewelry_Geo', 'luna_jewelry', 'a1.png'),
    'fantasy+dress+3d+model.001':    ('Ribbon_Geo',  'luna_trim',    'a2.png'),
    'fantasy+dress+3d+model.002':    ('Shoes_Geo',   'luna_trim',    'a2.png'),
}
# image name in the blend → the file written into Unity
TEXTURES = {
    'Face.png':  'luna_Face_BaseColor.png',
    'Body.png':  'luna_Body_BaseColor.png',
    'Hair.png':  'luna_Hair_BaseColor.png',
    'Dress.png': 'luna_Dress_BaseColor.png',
    'a1.png':    'luna_Jewelry_BaseColor.png',
    'a2.png':    'luna_Trim_BaseColor.png',
}


def image_of(mat):
    """The one image a delivered material samples. They are single-texture materials; if that ever
    stops being true this returns the first and the caller's assertion catches the mismatch."""
    if not mat or not mat.use_nodes:
        return None
    for node in mat.node_tree.nodes:
        if node.type == 'TEX_IMAGE' and node.image:
            return node.image
    return None


def clean_weights(meshes, armature, max_dist, max_influences):
    """Drop each vertex's influences from distant bones, keep the strongest few, renormalise.

    Pure data API: the vertex-group operators are all weight-paint-mode operators and cannot run in
    `blender -b`. Distances are measured to the bone SEGMENT (head..tail), not to its head, or a
    long bone like the spine looks far away from the ribs it drives.
    """
    from mathutils import Vector

    bones = {}
    for b in armature.data.bones:
        bones[b.name] = (b.head_local.copy(), b.tail_local.copy())

    for obj in meshes:
        names = [g.name for g in obj.vertex_groups]
        dropped = kept = 0
        # group index -> the bone segment it drives (groups with no bone are dropped outright)
        seg = {i: bones.get(n) for i, n in enumerate(names)}
        per_group = {}          # group index -> [(vertex index, weight), …]
        for v in obj.data.vertices:
            co = v.co
            scored = []
            for g in v.groups:
                s = seg.get(g.group)
                if s is None or g.weight <= 0:
                    continue
                head, tail = s
                ab = tail - head
                t = 0.0 if ab.length_squared == 0 else max(0.0, min(1.0, (co - head).dot(ab) / ab.length_squared))
                d = (co - (head + ab * t)).length
                scored.append((g.group, g.weight, d))
            near = [(gi, w) for gi, w, d in scored if d <= max_dist]
            if not near and scored:
                # Everything is far: keep the closest one rather than leave the vertex unweighted,
                # which would pin it to the origin and stretch the mesh into the floor.
                gi, w, _ = min(scored, key=lambda x: x[2])
                near = [(gi, w)]
            dropped += len(scored) - len(near)
            near.sort(key=lambda x: -x[1])
            near = near[:max_influences]
            total = sum(w for _, w in near) or 1.0
            kept += len(near)
            for gi, w in near:
                per_group.setdefault(gi, []).append((v.index, w / total))

        # `VertexGroup.add(..., REPLACE)` only replaces that ONE group's value. It does not remove
        # memberships in the groups filtered out above, so the old far-shoulder/fingertip weights
        # survived this pass and still pulled sleeve vertices into metre-long spikes in Unity.
        # Clear every old membership first, then rebuild exactly the filtered set.
        vertex_indices = [v.index for v in obj.data.vertices]
        for vg in obj.vertex_groups:
            vg.remove(vertex_indices)
        for gi, pairs in per_group.items():
            vg = obj.vertex_groups[gi]
            for vi, w in pairs:
                vg.add([vi], w, 'REPLACE')
        print(f'  {obj.name}: dropped {dropped} far influences, kept {kept}')


def rigid_bind(obj, bone_name, vertex_indices):
    """Bind a disconnected prop region rigidly to one bone.

    Luna's star wheel and wrist ornaments live in the same Jewelry_Geo as her necklace. Nearest
    body transfer assigns different spokes to hip/thigh/hand bones, so the wheel unfolds into long
    bars as soon as the hand rises. A held prop must move as one piece with the hand.
    """
    if not vertex_indices:
        return
    for group in obj.vertex_groups:
        group.remove(vertex_indices)
    target = obj.vertex_groups.get(bone_name) or obj.vertex_groups.new(name=bone_name)
    target.add(vertex_indices, 1.0, 'REPLACE')
    print(f'  {obj.name}: rigid-bound {len(vertex_indices)} verts to {bone_name}')


def main():
    bpy.ops.wm.open_mainfile(filepath=str(BLEND))
    MODEL.mkdir(parents=True, exist_ok=True)
    TEX.mkdir(parents=True, exist_ok=True)

    # The preview rig in this blend (5 lights + a camera) is for check renders, not for Unity.
    for obj in [o for o in bpy.data.objects if o.type in {'LIGHT', 'CAMERA'}]:
        bpy.data.objects.remove(obj, do_unlink=True)

    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    assert len(meshes) == len(PARTS), f'expected {len(PARTS)} meshes, found {[o.name for o in meshes]}'

    written = {}
    for obj in meshes:
        assert obj.name in PARTS, f'unknown mesh {obj.name} — the delivery changed, re-identify it'
        mesh_name, mat_name, expect = PARTS[obj.name]
        img = image_of(obj.data.materials[0] if obj.data.materials else None)
        assert img is not None and img.name == expect, \
            f'{obj.name} samples {img.name if img else None}, expected {expect} — names are stale'

        # Pack the image out at the cap, into Unity, once per image (Ribbon and Shoes share a2).
        if img.name not in written:
            out = TEX / TEXTURES[img.name]
            if max(img.size) > MAX_TEXTURE:
                scale = MAX_TEXTURE / max(img.size)
                img.scale(int(img.size[0] * scale), int(img.size[1] * scale))
            img.filepath_raw = str(out)
            img.file_format = 'PNG'
            img.save()
            written[img.name] = out
            print(f'TEXTURE {out.name} {tuple(img.size)}')

        obj.data.materials[0].name = mat_name
        obj.name = mesh_name
        obj.data.name = mesh_name

    # THE ARMATURE NODE IS CALLED `Body`, AND IT IS WHERE THE ANIMATOR GOES.
    # Blender exports a skinned mesh at the FBX root and the armature as its own node, so Luna's
    # bones sit one level deeper than f_char_003's (whose Maya export has `Root_Character` at the
    # root). A clip binds by PATH: f_char_003's curves are "Root_Character/…", so an Animator on
    # the FBX root would drive nothing on her and say nothing about it — this project's oldest
    # silent failure. With the Animator on this node the paths line up exactly, and the name keeps
    # the convention that the Animator lives on `Body`.
    armature = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    armature.name = 'Body'
    print(f'BONES {len(armature.data.bones)} root={[b.name for b in armature.data.bones if not b.parent]}')


    # ⚠️ APPLY OBJECT SCALE FIRST — THE DELIVERY IS A CENTIMETRE RIG WEARING A 0.01 OBJECT SCALE.
    # Every object in the blend sits at scale 0.01 and `Root_Character` is 102.75 units long: the
    # fit shrank the objects instead of applying the scale. Exported that way, Unity gets an
    # armature node at scale 0.01 with hundred-unit bones — she LOOKS right, because the two cancel
    # out in the bind pose, and she COLLAPSES the moment a clip plays: f_char_003's curves are in
    # metres, so her head lands at y 0.01 instead of 1.11 and the preview camera films her skirt.
    # Nothing errors; the path check still reports 176/176, because the paths are fine and the
    # UNITS are not.
    #
    # Applying scale puts the bone lengths in metres, which is also the space f_char_003's clips
    # were authored in — the whole premise of borrowing her set.
    bpy.ops.object.select_all(action='DESELECT')
    for obj in meshes + [armature]:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = armature
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    assert abs(armature.scale.x - 1.0) < 1e-5, f'armature still at scale {armature.scale.x}'
    root = armature.data.bones['Root_Character']
    assert root.length < 10, f'Root_Character is {root.length:.1f} long — still a centimetre rig'
    print(f'SCALE applied; Root_Character length {root.length:.3f} m')

    # ⚠️ CLEAN THE TRANSFERRED WEIGHTS BEFORE EXPORT — THE SLEEVES SHATTER WITHOUT IT.
    # The fit gives each new vertex the weights of the nearest old surface. Luna's garment reaches
    # far past the body those weights came from (bell sleeves, a floor-length skirt, ribbons), so a
    # handful of vertices latch onto a bone nowhere near them — a fingertip, the far shoulder. They
    # sit still in the bind pose and FLY the moment that bone moves: her first preview sheets had a
    # pink spike the length of her forearm crossing the frame, and the model measured perfectly
    # while doing it.
    #
    # The cut is by DISTANCE, not by smoothing: `bpy.ops.object.vertex_group_smooth` needs a
    # weight-paint context and refuses to run headless ("poll() failed, context is incorrect"), and
    # distance is the more honest rule anyway — a vertex has no business being driven by a bone it
    # is a metre away from. 0.45 m keeps a skirt panel bound to the leg it hangs from (measured at
    # ~0.35 m on this dress) and drops anything reaching across the body.
    clean_weights(meshes, armature, max_dist=0.45, max_influences=4)

    jewelry = next(obj for obj in meshes if obj.name == 'Jewelry_Geo')
    rigid_bind(jewelry, 'Hand_Jnt_R',
               [v.index for v in jewelry.data.vertices if v.co.x < -0.25 and v.co.z < 1.10])
    rigid_bind(jewelry, 'Hand_Jnt_L',
               [v.index for v in jewelry.data.vertices if v.co.x > 0.25 and 1.05 < v.co.z < 1.20])

    # THE MESHES BECOME CHILDREN OF THE ARMATURE, so the FBX ROOT is the armature node.
    # Exported as siblings, Unity gets an extra node above the skeleton and f_char_003's clips —
    # which bind to "Root_Character/…" — hang one level too deep. f_char_003's own export has the
    # skeleton at the root; matching her shape here is what lets one Animator setup serve both.
    # matrix_parent_inverse keeps each mesh exactly where it already is.
    for obj in meshes:
        obj.parent = armature
        obj.matrix_parent_inverse = armature.matrix_world.inverted()

    for obj in bpy.data.objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = armature

    fbx = MODEL / 'Luna_Avatar.fbx'
    bpy.ops.export_scene.fbx(
        filepath=str(fbx),
        use_selection=True,
        object_types={'ARMATURE', 'MESH'},
        add_leaf_bones=False,          # a leaf per bone doubles the rig and breaks clip paths
        bake_anim=False,               # the clips come from f_char_003, not from here
        # ⚠️ FBX_SCALE_ALL, AND IT ONLY MEANS "scale 1 in Unity" NOW THAT THE RIG IS IN METRES.
        # The FBX file's own unit is centimetres, so the exporter has to put the 100 somewhere:
        # with FBX_SCALE_NONE it lands on the armature NODE, and Unity imports a skeleton at scale
        # 100 — her head then samples to y 111 instead of 1.11. FBX_SCALE_ALL writes it into the
        # file's unit header instead, which Unity reads and cancels, leaving every node at 1.
        # (Before the scale was applied, this same flag produced 0.01 — the mirror image of the
        # same bug. The flag is not the fix; the rig being in metres is.)
        apply_scale_options='FBX_SCALE_ALL',
        path_mode='STRIP',             # Unity binds the textures itself, from 1.textures/
        mesh_smooth_type='FACE',
    )
    print(f'FBX {fbx} {fbx.stat().st_size // 1024} KB')
    print('MESHES ' + ', '.join(sorted(m for m, _, _ in PARTS.values())))


main()
