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
        apply_scale_options='FBX_SCALE_ALL',
        path_mode='STRIP',             # Unity binds the textures itself, from 1.textures/
        mesh_smooth_type='FACE',
    )
    print(f'FBX {fbx} {fbx.stat().st_size // 1024} KB')
    print('MESHES ' + ', '.join(sorted(m for m, _, _ in PARTS.values())))


main()
