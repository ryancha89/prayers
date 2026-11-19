# 치즈 (수호신 치즈냥이) — 작업 기록

## 2026-11-01 · 1장 세트와 치즈 첫 제작

요청: 스토리 자료(1장 제작 패키지)를 읽고 방을 3D 모델링·텍스처링, 대화형 스토리로 앱에 넣기.

### 원본

`references/` — 사용자 제공 1장 제작 패키지(2026-10-31) 그대로: 공간 배치(01), 첫 만남(02), 거절 분기(03),
출근 배웅(04), 공통 동작(05) 그림, 삼면도·표정, 동작 제작표(KO md), 고정 대사·장소 CSV.
기준 우선순위(패키지 READ_ME): 몸 비율 = 삼면도, 얼굴·무늬 = 표정 그림, 시선·동작 = 동작 제작표. 카메라 = 사용자.

### 한 일 (모두 코드로 재현 가능)

- `scripts/cheese_cat.py` — 치즈. 메타볼 몸통(앉기 `sit` / 식빵 자세 `loaf`) → 메시 → 정점 색(주황 · 진한 줄무늬 ·
  크림색 턱받이/주둥이/발). 눈·눈꺼풀·코·ω 입·수염·귀·꼬리는 별도 오브젝트라 표정(`idle/blink/talk/smug`)만
  바꿔 다시 만든다.
- `scripts/build_cheese_home.py` — 거실(7×4.6m, 천장 2.5m)·현관문(복도 쪽으로 열림)·공용 복도·초인종·창(밖은 numpy로
  그린 햇빛 든 나무)·창가 원목 벤치+초록 방석·3인 소파·커피 테이블·화분(초록이)·스탠드·액자. 절차 텍스처: 원목
  마루(브릭 노드 판재+웨이브 결), 복도 타일, 패브릭(노이즈 범프), 벽 플라스터. Cycles(Metal), AgX Medium High Contrast.
  플레이어 시점 5컷(세로 1170×2080): `door`, `room`, `sofa`, `doorstep`, `nap` + 얼굴 크롭(눈 깜빡임·말하기·능청).
- `scripts/export_story_assets.py` — 렌더 → 앱 에셋(`src/features/story/assets/cheese/*.jpg`) + `plates.ts` 생성.
  얼굴 크롭 위치를 플레이트와 픽셀 비교로 ±3px 검증해 맞춘다.
- `scripts/preview_cat.py` — 정면·측면·후면·¾·얼굴 턴어라운드 (`previews/cat/`).

재생성:

```sh
B=/Applications/Blender.app/Contents/MacOS/Blender
$B -b --python-exit-code 1 --python 3d-modeling/cheese/scripts/preview_cat.py -- 3d-modeling/cheese/previews/cat sit idle
$B -b --python-exit-code 1 --python 3d-modeling/cheese/scripts/build_cheese_home.py -- 3d-modeling/cheese/output/plates   # ~15분, fast 인자 = 저해상도
python3 -I 3d-modeling/cheese/scripts/export_story_assets.py 3d-modeling/cheese/output/plates .
```

편집용 원본: `output/plates/cheese_home.blend` (소파 컷 카메라·치즈 포함).

### 렌더로 확인한 것

- 메타볼 크기: 원소의 `radius`는 보이는 반지름이 아니다. stiffness 2·threshold 0.6에서 단독 공의 표면은 반지름의
  0.574배(실측). 첫 렌더에서 몸이 조각조각 떨어진 원인. threshold 0.3 → 0.685배로 나눠서 넣는다.
  타원체 `size_x/y/z`는 반지름의 배율(절대 길이 아님), 캡슐 `size_x`는 절대 반길이.
- 정점 색 계단: 메타볼 해상도 0.007에서 턱받이·줄무늬 경계가 1170px 플레이트에서 계단처럼 보였다 → 0.0042.
- 눈: 먼 컷(소파)에서 반쯤 감은 눈꺼풀이 '감은 눈'으로 읽혀 눈과 눈동자를 키우고 눈꺼풀을 올렸다. 표정 그림의
  무거운 윗눈꺼풀 인상은 유지.
- Freestyle 외곽선(알파 .55)은 폰 크기에서 거의 보이지 않으면서 렌더를 CPU 병목으로 만들어(빠른 5컷 6분) 껐다.
- 문: 경첩이 오른쪽(x=3.35)이고 문짝이 -X로 뻗으므로 복도 쪽(-Y)으로 열리려면 +Z 회전. 처음엔 반대로 돌려 거실 쪽으로
  열린 문이 화면을 막았다. 안에서 밖을 볼 때 경첩은 화면 왼쪽에 온다(배치도와 일치).

### 아직 아닌 것

- 리그·애니메이션 없음. 앱의 움직임은 플레이트 위 얼굴 크롭 교체(깜빡임/입/능청)와 느린 줌(켄 번스)뿐이다.
  동작표의 C01~C12를 실시간으로 하려면 리그 + Unity 이식이 필요하다.
- 털 표현은 정점 색 + 약한 SSS. 털 카드/헤어 파티클은 없다.
- 후면 무늬는 참고서에서도 '검토용 초안' — 이번 렌더 컷에 뒷모습은 나오지 않는다.
- 2~7장 장소(창가 방석 장면, 비 오는 현관, 꿈속 골목, 보호소)는 미제작.

## 2026-11-16 — the artist's Cheese

A modelled Cheese arrived (`Cat.rar`, 16-11): a chibi monk cat — straw hat, robe, prayer beads,
yin-yang — 5 meshes, 17 k vertices, one 8 MB atlas, authored in centimetres at 71.3 cm. He stands
0.713 m, within 3 cm of the procedural Cheese's sitting height (0.684 m), so he needed no rescaling
beyond cm → m.

What he arrived without: **no armature, no vertex groups, no shape keys, one painted face.**

1. `scripts/rig_artist_cat.py` → `source/cat_artist_rigged.blend`. A 10-bone skeleton
   (Root / Hips / Spine / Chest / Head / Hat + two legs) measured from the delivery, bound with
   automatic weights. The heat map leaves pockets empty (inside the robe, under the paws — 1241
   vertices on the body mesh); those copy the nearest weighted vertex, so **0 are left unweighted**.
   The delivery also carries image blocks pointing at the artist's own folders, and `pack_all()`
   refuses the whole file over them — they are dropped first.
2. `scripts/artist_cat.py` answers the same call as `cheese_cat.build_cat(coll, pose, expr)` and
   poses that rig: `sit` for four plates, `loaf` for the nap. `build_cheese_home.py` now takes
   `cat=artist` (the default is still the procedural cat), and `head_rect` walks every mesh under
   the root instead of expecting `Cheese_Body`, since the artist's meshes hang off the armature.
3. Expressions. His face is painted into the atlas and the UVs are scattered per polygon — one eye's
   44 faces span the whole 0..1 square — so there is no island to repaint.
   - `blink` is **dropped**: his eyes are already shut in a happy ^^ and there is nothing to close.
     `StoryScene` falls back to the idle crop for any variant a plate does not carry, so the story
     still runs; the blink timer in `StoryScreen` simply shows idle.
   - `talk` and `smug` are **modelled**: a small dark mouth just off the muzzle (nose tip measured at
     (0, −9.49, 54.27); the head surface is at y −8.9 at z 52). It rides the Head bone the way the
     skinned meshes do — plain parent + armature modifier + one vertex group. Bone parenting puts
     the child at the bone's TAIL and fights the rig's 0.01 scale; the first try put his mouth on
     his chest.

Traps worth keeping: `place_cat()` overwrites the ROOT's scale with its own 0.95, so the cm → m
scale must go on the armature (or the meshes), never the root — at root level it silently made a
67 m cat and the plate rendered as an empty room.

## 2026-11-17 — the cat goes into Unity

The live talk (`cat_chat/live`) needs a cat who answers in real time; a plate cannot look at you,
turn its head, or keep its mouth in time with a line the server wrote a second ago. So:

1. `scripts/export_cheese_unity.py` writes the rigged artist cat as one FBX into the Unity project's
   character layout (`Saju/Assets/Art/1.character/cheese/`), plus the atlas. Three decisions are in
   its docstring; two traps are worth repeating here:
   - **The sit is baked as the rest pose** (`pose.armature_apply`). He has no clips, so a bind pose
     of the standing monk would put a standing cat in a room whose every plate has him sitting.
   - **Baking the pose moves the geometry off the floor.** `artist_cat` measures the POSED cat and
     drops him onto z = 0; after the bake the undeformed vertices sit 7.8 cm higher, so the floor is
     found again *after* the bake and only the ARMATURE is moved — moving the armature and its mesh
     children both shifted him twice (floor ended at −0.078 instead of 0).
   Verified by re-importing the FBX: `CheeseRig` 10 bones, 6 skinned meshes incl. `Cheese_Mouth`,
   0.713 m tall, floor at 0, materials `CheeseArtist` + `Cheese_MouthMat`.
2. `build_cheese_home.py` takes **`nocat`**: the room rendered with nobody in it. The Unity room
   hangs that plate behind the 3D cat, and a plate with the painted cat still in it would put two
   cats in the same room. `output/plates_nocat/sofa.png` → `Saju/Assets/Art/2.environment/cheeseroom/`.
3. Unity side: `CheeseImport` (importer + materials + prefab), `CheeseRoomBuilder` (the plate's own
   camera — 2.668 m out, 0.66 m up, 14.7° down, 52° lens, cat at 0.95), `CheesePerformer` (the mouth
   scaled by the line's envelope, head to the player, chest lean, breath) and the `CHEESE_*` bridge.

## 2026-11-17 (chiều) — the torn sleeves: automatic weights put his paws on the Head bone

The Unity room and every `sit` plate showed the same thing: the white cuff flattened into a shard,
the paw drifting away from the sleeve, the whiskers and the hat brim left behind. The model is
innocent — at REST the sleeves are whole (rendered both ways to compare), so it is the binding.

`ARMATURE_AUTO`'s heat map cannot reach into a closed sleeve or under a paw; `rig_artist_cat.py`
filled those 1241 pockets by copying the NEAREST WEIGHTED VERTEX, and inside a sleeve the nearest
vertex is the ruff hanging over the shoulder. Measured on the old binding:

  · body mesh, z 20–30 cm (the cuffs and the paws): 1685 vertices driven by **Head**, weight 1.0,
    two dozen centimetres below the neck. The `sit` pose turns Head by only 0.04 rad, but the
    neighbouring cloth is on Chest/Hips — the cuff is pulled apart between them.
  · the hat's brim (mesh `.002`, z 36–50): driven by **Chest**. It would stay behind the moment the
    head turns, which Unity's CheesePerformer does on every line.
  · the beads and the whiskers: driven by **Thigh_L/R**, which the sit swings 83°.

`_sanitise()` now overrules proximity with anatomy, per mesh: a mesh whose vertices are ALL above
z 36 is head furniture (hat, whiskers, face parts) and is pinned to `Head`; below the neck
(z < 40) no vertex may be driven by Head/Hat, above the hips (z > 20) none by Thigh/Shin — those
weights move to the chain bone for that height (Chest ≥ 30, Spine ≥ 22, else Hips). The height cuts
leave hard seams, so a `vertex_group_smooth` (factor 0.5, ×4) and a normalise finish the pass.

After: no Head weight below z 40 on the body, the hat 100 % Head, no leg weight on the beads. The
sleeves come through the sit whole. Re-exported to Unity (`export_cheese_unity.py`) and the story
plates re-rendered, since they carried the same tear since 16-11.

## 2026-11-19 — the mouth that never opened, and the sofa he could not be seated on

Two complaints from the live talk: his mouth does not match what he is saying, and he does not sit
on the sofa properly. Both were real, both silent, and neither was in the model.

1. **The lip sync drove the wrong axis, through the wrong pivot.** `Cheese_Mouth` is bone-parented
   with its world matrix restored (17-11), which leaves its OBJECT ORIGIN at the cat's own origin,
   half a metre below his face. Scaling that transform therefore MOVES the mouth instead of
   opening it. Measured in the built Unity scene: at scale 0 the ellipsoid sat at the centre of his
   skull, at 1 it stood 10 cm proud of the muzzle — so the lip sync pistoned a full-size black oval
   in and out of his head, which from the room's one camera is either invisible or a flicker.
   And the axis was wrong too: the FBX carries Blender's conversion in the object's ROTATION, not
   in its vertices, so the height is local **Z** (2.8 cm) while local Y is the 1.8 cm depth. The
   runtime scaled Y. Fixed on the Unity side — `CheeseImport` now hangs the mouth under
   `Cheese_MouthPivot`, an empty at the geometry's centre, and that is what is scaled, on Z.
   Verified by render: 0 / 0.12 / 0.45 / 1 give a mouth that grows 0 → 2.6 cm with its centre fixed
   to the millimetre. If the mouth is ever re-exported, the clean fix is here: set its origin to
   its own geometry in `export_cheese_unity.py` and the pivot becomes unnecessary.
2. **`nocat` left the cushion pristine.** The backdrop was rendered with the cat removed from the
   scene, so the sofa in the picture had no dent and no shadow in it; a 3D cat composited onto it
   cannot read as sitting on it however exactly he is placed. `build_cheese_home.py nocat` now
   keeps him in the room with `visible_camera = False`: the lens cannot see him, every other ray
   can, and the seat carries his shadow again. Re-rendered `output/plates_nocat/sofa.png` →
   `Saju/Assets/Art/2.environment/cheeseroom/`.

How the placement was measured, since "he looks like he is floating" is not a number: build the
Unity scene, render it at the plate's framing, render it again with the cat hidden, and take the
difference — that is the 3D cat's silhouette. The drawn cat's silhouette is `plates_artist/sofa.png`
minus the old (catless) `plates_nocat/sofa.png`. Then find the shift that maximises their overlap.
He was 23 px — 29 mm — to the RIGHT of where he is drawn and exactly right vertically. The sideways
error is the plate's own camera: it is aimed a little past him (`sofa`: cat at x 5.80, aim at 5.76)
and the Unity room put him dead on the view axis. After the correction: 1 px.

3. **The grade was eating the picture's own colour.** Measured once he was aligned on the plate to
   the pixel (so the patches compared are the same patches of the same cat): the cushion is R−B +57
   in the plate file and came out +45 on screen, his robe +78 → +60, his face +84 → +67. Neutral
   tonemapping plus bloom at saturation 2 desaturates everything, including the photograph the room
   IS — which is most of what made a correctly placed cat read as a grey model in a warm room.
   Saturation 25 and exposure 0.12 reproduce the backdrop to within a point; the key/fill/rim were
   cooled (1, 0.90, 0.75) and dropped to 0.85× because the previous tint, once the saturation was
   right, turned his white paws and sleeves orange. Known compromise, written in the builder: the
   drawn render has a very warm face (+84) and cooler white paws (+46), which one directional key
   cannot do at once — a warm bounce aimed at the face is the next move.

Still open, spotted while measuring: his WHISKERS render as dark dashes rather than fine white
strands (thin single-sided strips on a Cull Off URP/Lit material, so half of them are shaded as
back faces), and the atlas has no alpha to card them with. Cosmetic, a few pixels on a phone.
