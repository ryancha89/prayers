# Blender 캐릭터 제작 노하우

## 루나 개선에서 직접 확인한 내용 (2026-10-19)

### 긴 머리: 실루엣을 먼저 만들기

기존 `CO_Hair_Long`의 여러 투명 카드는 얼굴 확대에서 겹침·거친 윤곽을 보였다. 큰 실루엣을 담당하는 긴 머리를 끝이 가늘어지는 타원 단면 메시로 바꾸고, 큰 웨이브 위에 작은 웨이브와 길이 차이를 줬다. 평면 카드의 투명 겹침은 없어졌지만 메시 수와 폴리곤이 증가했다. 모바일용 최종본에서는 그룹 병합·LOD·노멀 베이크를 별도로 검토한다.

첫 수정에서는 폭이 넓고 매끈한 앞쪽 머리 다발이 굵은 줄처럼 보였다. 폭과 두께를 줄이고 네 갈래로 나누며 위상을 다르게 주니 실루엣이 자연스러워졌다. 가는 하이라이트 메시도 두꺼우면 흰 줄처럼 보여 반경을 줄였다. 현재 결과는 스타일화한 메시 헤어이며 원화의 가는 잔머리를 완전히 재현한 것은 아니다.

### 텍스처 머리와 단색 머리의 색 맞추기

기존 앞머리에는 이미지 텍스처가 있고 새 긴 머리는 Principled Base Color를 사용한다. 비슷해 보이는 RGB 숫자를 넣어도 색 공간·조명 때문에 밝기가 맞지 않았다. 같은 카메라·같은 조명의 얼굴 렌더에서 직접 비교해 새 재질을 어둡게 조정했다. 거칠기와 반사도 함께 조정해야 색만 바꿨을 때 생기는 플라스틱 광택을 줄일 수 있다.

### 기존 리그의 좌표계

새 장식은 월드 미터 단위로 제작한 뒤 `rig.matrix_world.inverted()`를 곱해 리그 공간으로 옮긴다. parent inverse와 basis를 초기화하고 Armature modifier를 부여한다. 현재 루나의 리그 공간은 센티미터 규모이므로 변환 후 Solidify 두께 `.12`는 월드 약 `0.0012m`에 해당한다. 같은 코드를 다른 스케일의 리그에 사용할 때 두께를 다시 계산해야 한다.

### 부유하는 목 장식 제거

기존 초커 오브젝트에는 목 밴드·체인·어깨에 걸친 하단 칼라가 연결되지 않은 여러 조각으로 합쳐져 있었다. 정점 높이만으로 자르면 목걸이까지 손상되므로 연결 컴포넌트별 폭·최대 높이를 확인해 하단 칼라 세 조각만 제거했다. 남색 목 밴드와 원래 목걸이는 유지했다.

### 검사 범위를 구분하기

`validation.json`은 본 이름·부모·rest matrix 보존, 가중치 합, 잘못된 본 이름, 비정상 좌표, 이미지 패킹을 검사한다. 이것만으로 애니메이션 중 머리·소매 충돌이나 FBX 재질 호환성을 보장하지 않는다. 정지 Blender 작업본과 런타임 승인 결과는 별개다.

### 정면에서 자연스러워도 측면에서 떠 보일 수 있다

앞쪽 머리의 Y 좌표를 한 번에 가슴 앞으로 이동시키는 식은 정면에서 문제가 작아 보이지만 측면에서는 얼굴 앞에 큰 아치를 만들었다. 머리·목·가슴·허리 높이에 맞춘 여러 Y 기준점을 보간해 수정했다. 뒤에서는 중앙 머리가 없는 양 갈래가 원화의 반묶음 헤어와 달라 보여, 중앙에 이어지는 긴 머리를 추가했다.

목걸이에는 충돌할 때만 밀어내는 함수가 쓰였는데, 이미 몸에서 멀리 있는 점은 그대로 남았다. 몸과 얼굴을 합친 BVH에 정면에서 ray cast해 체인의 모든 점을 실제 피부 위에 놓고 작은 간격만 더하는 방식으로 바꿨다. 장식이 피부를 따라야 한다면 충돌 회피와 표면 투영을 구분한다.

### 뒷머리를 채우는 것과 자연스럽게 연결하는 것은 다르다

짧은 기존 머리 아래에 긴 튜브를 더하면 뒤통수에 가로 이음매와 굵은 줄 같은 다발이 생긴다. 기존 짧은 뒷머리를 제거하고, 정수리에서 두상 곡면을 따라 내려오는 얇은 머리층으로 대체하니 이음매를 제거할 수 있었다. 뿌리·중간·끝을 하나의 흐름으로 만들고, 머리끝만 점차 좁힌다. 앞뒤 재질의 색과 거칠기도 함께 맞춰야 한다. 원본 앞머리의 구운 하이라이트가 새 머리와 다른 색이면 조명만 조정해서는 경계가 사라지지 않는다.

두피 안감을 구 전체로 만들면 앞쪽이 눈을 가린다. 정면 헤어라인은 앞머리 위로 후퇴시키고, 측후면만 귀 뒤까지 내려오게 한다. 렌더 전에 정면에서 경계를 확인한다.

### 모바일용 병합과 아틀라스

머리·불투명 옷·장신구·시스루를 각각 합치되, 게임이 이름으로 찾는 얼굴·몸·입·눈썹은 보존했다. 투명 겹침이 필요 없는 안치마는 불투명하게 바꾸고, 서로 가까운 남색·아이보리 패널은 하나의 표면에 패턴으로 표현했다. 앉는 자세에서 보이던 패널 관통을 줄이면서 메시도 줄일 수 있었다.

Blender에서 `mesh.materials.clear()`를 호출하면 폴리곤의 재질 인덱스가 초기화된다. 슬롯 교체 전 각 폴리곤 인덱스를 저장하고 다시 적용하지 않으면 남색 초커가 금색으로 바뀌는 등 잘못된 재질이 붙는다.

앞머리처럼 겹친 조형은 일괄 Decimate에서 구멍과 검은 경계가 드러날 수 있다. 근접용 앞머리와 얼굴은 보존하고 긴 머리·의상·작은 장식을 나누어 감량한다. 아틀라스 변경 시 Unity의 이전 UV용 노멀·마스크 맵도 함께 제거하거나 다시 구워야 한다.

### 저장 성공과 검사 성공을 구분하기

Blender는 Python 예외가 나도 기본 설정에서 프로세스 종료 코드가 0일 수 있다. 자동화에는 `--python-exit-code 1`을 넣고, 검사 시작 시 이전 보고서를 지운다. FBX와 텍스처 SHA256을 보고서에 저장하여 이전 파일의 성공 결과와 새 파일을 혼동하지 않게 한다.

같은 `.blend`를 OS의 열기 명령으로 선택하면 기존 창에 이미 로드된 예전 데이터가 남을 수 있다. 모델 확인용 스크립트에서 `bpy.ops.wm.open_mainfile`로 실제 파일을 다시 읽고 파일 경로·수정 시각을 기록한다. 검토 화면이 최신인지 확인하는 것도 검증의 일부다.

## 불상 교체에서 확인한 내용 (2026-10-30)

박물관 OBJ에는 UV 경계에 중복 정점과 원 제작 환경의 절대 이미지 경로가 남아 있었다. 사본에서 근접 정점을 접합하고 자동 노멀을 재계산하면 금속 표면의 패치 경계를 줄일 수 있다. 새 금장 재질로 교체한 뒤 사용하지 않는 수입 재질과 이미지 자리표시자를 제거해야 `pack_all()`이 존재하지 않는 원본 이미지 때문에 실패하지 않는다. 공개 원본 ZIP/OBJ와 출처·이용 조건은 따로 보존한다.

실측 모델에서 유실된 손을 재구성할 때 사진의 정면 위치만 보고 손목을 잡으면 깊이 방향의 틈을 놓치기 쉽다. 접합 뒤 남은 경계 루프의 중심과 범위를 측정하고 사선·측면에서 확인해야 한다. 법의나 손의 형식은 공식 자료에 근거해 선택하되, 직접 만든 보완 부위를 원 유물의 고증 복원이라고 표현하지 않는다.

받침과 닫집은 각각 하반신과 머리를 가릴 수 있다. 얼굴만 확대해 확인하지 말고, 불신 전체와 실제 사찰 배치를 함께 렌더해 시야와 높이를 조정한다.

## 치즈(메타볼 고양이)에서 직접 확인한 내용 (2026-11-01)

### 메타볼 반지름은 보이는 크기가 아니다

`MetaElement.radius`는 영향 범위다. stiffness 2, threshold 0.6에서 단독 BALL의 표면은 반지름의 약 0.574배였다
(radius 0.2 → 지름 0.2295, 스크래치 측정). threshold 0.3이면 0.685배. 원하는 '보이는 반지름'을 그 비율로 나눠 넣어야
몸통·머리·다리가 이어진다. ELLIPSOID의 `size_x/y/z`는 반지름에 곱하는 배율이고(기본 1.2/0.8/1.0이 아니라 직접 지정),
CAPSULE의 `size_x`는 절대 반길이다. 반지름에 곱한 값을 size로 넣으면 원소가 거의 사라진다.

### 정점 색으로 무늬를 칠할 때의 해상도

메타볼을 메시로 바꾼 뒤 정점 위치·노멀로 무늬(줄무늬·턱받이)를 계산하면 UV 없이 빠르게 칠할 수 있다. 대신 경계가
정점 간격만큼 계단진다. 해상도 0.007m는 세로 2080px 렌더에서 보였고 0.0042m에서 사라졌다. 경계는 if 대신
smoothstep으로 섞어야 한다.

### 플레이트 위 표정 교체

같은 카메라·같은 시드로 얼굴 영역만 렌더 보더(use_crop_to_border)로 다시 그리면 전체 프레임을 다시 렌더하지 않고
표정 크롭을 얻는다. Blender는 보더를 정수 픽셀로 자르고(y는 아래에서부터) 디노이즈도 그 영역만 하므로, 앱에 놓을
위치는 원본 플레이트와 픽셀 비교로 검증한다(export_story_assets.py). idle 크롭도 항상 덮어 두면 경계가 표정마다 같다.

## Automatic weights on delivered clothed models (2026-11-17, Cheese)

A delivered model with sleeves, a hat and layered robes cannot be bound with
`parent_set(type='ARMATURE_AUTO')` and left alone. The heat map needs a surface it can see from the
bone; inside a sleeve, under a paw, between robe layers it sees nothing, and those vertices come
back with no weight at all. Filling them from the nearest weighted vertex — the obvious fix — is
what actually breaks the model: inside a sleeve the nearest vertex is the collar hanging over the
shoulder, so a whole paw ends up driven by `Head`, 25 cm below the neck. Nothing shows at rest. The
first pose tears the cuff off the sleeve.

Check it numerically before rendering: histogram the dominant bone per 5 cm height band per mesh. A
bone appearing far outside its own segment (Head below the collar, Thigh above the hips, Chest on a
hat brim) is the bug, and it is invisible in a rest render.

The fix that held: overrule proximity with anatomy. A mesh whose vertices are all above the collar
is head furniture — pin it to the head bone. Below the neck, no Head/Hat weight; above the hips, no
leg weight; move those to the chain bone for that height. Then `vertex_group_smooth` to blend the
hard height cuts and normalise. For a vertical chain rig this is cheaper and far more stable than
hand-painting a delivery you did not model.
