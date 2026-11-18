"""Cheese for Unity: the rigged artist cat as one FBX, sitting, with a mouth Unity can move.

The app has shown him as RENDERED PLATES since 11-01 — stills from this same Blender set, with his
face swapped between three crops. That is why he cannot look at you, cannot turn his head and
cannot keep his mouth in time with a voice the server only wrote a second ago. Live talking
(cat_chat/live) needs a cat who answers in real time, so he goes into the engine.

What this writes (the project's own character layout, like FemaleChar03Import's):

    Saju/Assets/Art/1.character/cheese/0.model/Cheese.fbx
    Saju/Assets/Art/1.character/cheese/1.textures/cheese_atlas.png

Decisions worth keeping:

  · THE SIT IS BAKED AS THE REST POSE. There are no animation clips for him — the delivery had no
    armature at all (see WORKLOG 16-11) and `rig_artist_cat.py` built one by hand. A bind pose of
    the standing monk would put a standing cat in a room whose every plate has him sitting, so the
    `sit` pose from `artist_cat.POSES` is applied as the rest pose before export. Unity then needs
    no clip to show him right, and a later idle clip can still be authored on the same skeleton.
  · THE MOUTH IS A MESH, NOT A BLEND SHAPE. His face is painted into the atlas and the UVs are
    scattered per polygon, so an expression cannot come from the texture, and the delivery has no
    shape keys to make one from (WORKLOG, 16-11). `artist_cat` already models the open mouth as a
    small dark ellipsoid riding the Head bone; it is exported as `Cheese_Mouth`, and the runtime
    (CheesePerformer) scales it by the loudness of the line being spoken. Scale 0 is a closed
    mouth, so one object does the whole lip sync.
  · METRES, AND HIS FEET ON ZERO. The delivery is authored in centimetres (71.3 units tall); the
    0.01 is applied to the geometry here so the FBX needs no scale factor on the Unity side —
    0.713 m of cat. Baking the pose into the rest pose moves the geometry away from where the
    posed cat stood (measured: 7.8 cm of float), so the floor is found again AFTER the bake, from
    the undeformed vertices the FBX actually carries. A character whose origin is not his feet
    cannot be placed on a chair by its seat height.

    B=/Applications/Blender.app/Contents/MacOS/Blender
    $B -b --factory-startup --disable-autoexec -P 3d-modeling/cheese/scripts/export_cheese_unity.py
"""
import os
import shutil
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import artist_cat  # noqa: E402  (needs HERE on the path)

UNITY = os.path.abspath(os.path.join(HERE, "..", "..", "..", "..", "Saju", "Assets", "Art", "1.character", "cheese"))
MODEL = os.path.join(UNITY, "0.model")
TEXTURES = os.path.join(UNITY, "1.textures")
ATLAS = os.path.abspath(os.path.join(HERE, "..", "source", "cat_artist_1611.png"))


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def main():
    pose = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "sit"
    clear()
    coll = bpy.context.scene.collection
    root = artist_cat.build_cat(coll, pose=pose, expr="talk", name="Cheese")

    arm = next(o for o in root.children if o.type == 'ARMATURE')
    meshes = [o for o in arm.children if o.type == 'MESH']

    # Bake the pose into the skeleton, so the FBX's bind pose is the cat as the room shows him.
    #
    # BOTH HALVES OR NEITHER. `pose.armature_apply` makes the pose the new REST pose — and the mesh
    # data is still the one the artist authored, so it binds to the new rest with no deformation at
    # all and the cat stands up again. (Measured: the sit is 0.700 m, and the FBX came out 0.713 m —
    # the standing height — and he stood on the sofa in the first Unity render.) So each mesh's
    # armature modifier is APPLIED first, while the pose is on, which writes the posed shape into
    # the mesh; the modifier is then put back, and only then does the rest pose follow.
    for m in meshes:
        mod = next((x for x in m.modifiers if x.type == 'ARMATURE'), None)
        if mod is None:
            continue
        name, target = mod.name, mod.object
        bpy.ops.object.select_all(action='DESELECT')
        bpy.context.view_layer.objects.active = m
        m.select_set(True)
        bpy.ops.object.modifier_apply(modifier=name)
        again = m.modifiers.new(name, 'ARMATURE')
        again.object = target

    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='POSE')
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode='OBJECT')

    # Centimetres → metres on the geometry itself: the armature carries the 0.01, and an FBX whose
    # numbers are already metres cannot be imported at the wrong size by a stray scale factor.
    arm.parent = None
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=True)
    bpy.data.objects.remove(root, do_unlink=True)

    # The names the delivery's meshes carry ('cute+cat+3d+model.003') would become GameObject names
    # in every scene he is in; number them in the delivery's own order instead.
    for i, m in enumerate(m for m in meshes if m.name != 'Cheese_Mouth'):
        m.name = f"Cheese_Mesh{i}"
        m.data.name = m.name

    # THE MOUTH IS PARENTED TO THE BONE, NOT SKINNED TO THE ARMATURE.
    #
    # It went out as one more skinned mesh, and Unity imports a skinned mesh as a
    # SkinnedMeshRenderer — which is drawn from its BONES and ignores its own transform entirely.
    # So CheesePerformer scaled a transform nothing read: the modelled open mouth stayed a black
    # ball on his muzzle through every state, in the saved scene and in the app (seen on the
    # simulator, 18-11). Bone-parenting makes it a plain MeshRenderer hanging off `Head` in Unity,
    # where scale 0 really is a shut mouth and the lip sync works as this file's header says.
    mouth = next((m for m in meshes if m.name == 'Cheese_Mouth'), None)
    if mouth is not None:
        for x in list(mouth.modifiers):
            if x.type == 'ARMATURE':
                mouth.modifiers.remove(x)
        keep = mouth.matrix_world.copy()
        mouth.parent = arm
        mouth.parent_type = 'BONE'
        mouth.parent_bone = 'Head'
        bpy.context.view_layer.update()
        mouth.matrix_world = keep          # bone parenting hangs it off the bone's TAIL; put it back
        bpy.context.view_layer.update()

    # Stand him on zero: the lowest vertex the FBX will carry, not the posed one measured earlier.
    # ONLY the armature moves — the meshes are its children, and moving both shifted him twice.
    floor = min((m.matrix_world @ v.co).z for m in meshes for v in m.data.vertices)
    arm.location.z -= floor
    bpy.context.view_layer.update()

    os.makedirs(MODEL, exist_ok=True)
    os.makedirs(TEXTURES, exist_ok=True)
    out = os.path.join(MODEL, "Cheese.fbx")
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.fbx(
        filepath=out,
        use_selection=True,
        apply_unit_scale=True,
        global_scale=1.0,
        apply_scale_options='FBX_SCALE_NONE',
        object_types={'ARMATURE', 'MESH'},
        use_mesh_modifiers=False,          # the armature modifier IS the skinning; do not bake it
        add_leaf_bones=False,              # Unity reads them as extra bones nothing drives
        bake_anim=False,                   # there are no clips
        path_mode='STRIP',                 # the texture is copied below, not embedded
        axis_forward='-Z', axis_up='Y',    # Unity's axes
    )
    if os.path.exists(ATLAS):
        shutil.copyfile(ATLAS, os.path.join(TEXTURES, "cheese_atlas.png"))

    size = os.path.getsize(out) / 1024
    zs = [(m.matrix_world @ v.co).z for m in meshes for v in m.data.vertices]
    print(f"[export_cheese_unity] {out} ({size:.0f} KB), {len(meshes)} meshes, pose {pose}, "
          f"{max(zs):.3f} m tall, floor at {min(zs):+.4f}, "
          f"mouth: {'yes' if any(m.name == 'Cheese_Mouth' for m in meshes) else 'NO'}")


if __name__ == "__main__":
    main()
