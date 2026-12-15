# LOOPLAND 콘텐츠 설계

> 원문: [source/DESIGN.md](source/DESIGN.md) 02장, 03장 3-2~3-4. 이 문서는 지역, 오브젝트, 자원, 미션을 실제 데이터로 옮기기 위한 기준이다. 수치는 초기값이며, 모든 시드 변형이 풀리는지는 콘텐츠 자동 검사(TEST_PLAN 4절)로 확인한 뒤 확정한다.

## 1. 세계 구조

부유섬 3개, 장소 13개(유리숲 5, 기계항구 4, 관측소 4). 에이전트는 장소(노드) 단위로 이동한다. 같은 섬 안에서는 이웃한 장소로만, 섬 사이는 연결 통로로만 갈 수 있다. 장소마다 대시보드 지도용 좌표가 있다.

```text
                 [별계단: M03 완료 전 닫힘]
   유리숲 ───────────────────────────────── 침묵의 관측소
 landing─grove                                lift─archive
   │      │                                    │     │
 channel─spring ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ gallery─dome
   │  (sluice는 spring과 channel 사이)            │
   │ [구름다리: 항상 열림]              [케이블 리프트: M02 완료 전 닫힘]
 기계항구                                         │
 pier─warehouse                                   │
  │       │                                       │
 workshop─lighthouse ─────────────────────────────┘
```

| 장소 id | 이름 | 섬 | 이웃 (같은 섬) | 섬 사이 통로 |
| --- | --- | --- | --- | --- |
| forest.landing | 유리숲 착륙장 | 유리숲 | grove, channel | 구름다리 → harbor.pier |
| forest.grove | 거울 덤불 | 유리숲 | landing, spring | |
| forest.spring | 이슬 샘 | 유리숲 | grove, sluice | 별계단 → observatory.gallery (M03 전역 완료 후) |
| forest.sluice | 수문 | 유리숲 | spring, channel | |
| forest.channel | 마른 수로 | 유리숲 | sluice, landing | |
| harbor.pier | 부두 | 기계항구 | warehouse, workshop | 구름다리 → forest.landing |
| harbor.warehouse | 창고 | 기계항구 | pier, lighthouse | |
| harbor.workshop | 작업장 | 기계항구 | pier, lighthouse | |
| harbor.lighthouse | 등대 | 기계항구 | warehouse, workshop | 케이블 리프트 → observatory.lift (M02 전역 완료 후) |
| observatory.lift | 리프트 승강장 | 침묵의 관측소 | archive, gallery | 케이블 리프트 → harbor.lighthouse |
| observatory.archive | 기록 보관실 | 침묵의 관측소 | lift, dome | |
| observatory.dome | 망원경 돔 | 침묵의 관측소 | archive, gallery | |
| observatory.gallery | 침묵의 회랑 | 침묵의 관측소 | lift, dome | 별계단 → forest.spring |

미션은 시작 장소에 에이전트를 내려놓는다(비행선 투하). 그래서 닫힌 통로는 "섬 사이를 걸어서 오갈 수 있는가"에만 영향을 준다. 미션마다 `allowed_areas`가 있고, 허용되지 않은 섬으로의 이동은 `AREA_NOT_ALLOWED`로 거부된다. 닫힌 통로는 `PATH_BLOCKED`.

## 2. 지역별 고유 메커니즘

| 지역 | 핵심 경험 | 고유 메커니즘 | 시각 특징 |
| --- | --- | --- | --- |
| 유리숲 | 관찰과 발견 | **빛의 위상**: 태양 프리즘을 돌리면 새벽 → 정오 → 황혼 → 밤 순으로 바뀐다. 위상에 따라 보이는 단서와 모을 수 있는 자원이 다르다. 거울 배열로 빛줄기 방향을 바꾼다. | 청록·민트 유리, 빛줄기, 반사광 |
| 기계항구 | 문제 해결과 창작 | **작업대와 용광로**: 특정 조합은 해당 시설 앞에서만 된다. 부품 수량이 정해져 있어 낭비하면 고철을 녹여 메워야 한다. 기계는 모듈 설치 순서를 따진다. | 녹슨 구리, 황동, 증기, 주황 신호등 |
| 침묵의 관측소 | 추론과 협력 | **가설 검증**: 별 기록 조각을 모아 패턴을 제안(PROPOSE)하면 천구의가 "몇 개 기록과 모순이 없는지"만 알려 준다. 기록 중 하나는 오염돼 있다. | 남색 밤하늘, 은색 기기, 별자리 선 |

### 유리숲 빛의 위상

| 위상 | 바뀌는 것 |
| --- | --- |
| 새벽 | 이슬 샘에서 새벽 이슬 수집 가능. 빛줄기가 동쪽에서 들어옴 |
| 정오 | 빛이 가장 셈. 거울 배열이 맞으면 수문 감광판까지 빛이 닿음 |
| 황혼 | 그림자가 길어져 수문 아래 뿌리 그림자가 드러남 |
| 밤 | 유리나방이 깨어나 나방 가루 수집 가능. 빛줄기 없음 |

위상은 세션마다 따로 저장된다. 새 세션은 시드에 따라 위상 하나로 시작한다.

## 3. 오브젝트 (30종, 모두 역할이 다름)

행동: I = INSPECT(조사), C = COLLECT(수집), U = USE(작동, [DECISIONS.md](DECISIONS.md) D-01), P = PROPOSE 대상.

| id | 이름 | 장소 | 행동 | 고유 역할 |
| --- | --- | --- | --- | --- |
| sun_prism | 태양 프리즘 | forest.landing | I, U | 유리숲 전체의 빛의 위상을 바꾼다 |
| wayfinder_post | 길잡이 기둥 | forest.landing | I | 물길 전체 그림(샘 → 수문 → 수로). M04에서는 "큰 소리" 목격 새김글 |
| bridge_debris | 다리 잔해 | forest.landing | I | M04 붕괴 원인 흔적(밧줄 올, 페인트 긁힘, 그을음 중 하나) |
| bridge_memorial | 다리 기념 명판 | forest.landing | I | M04 전역 완료 후 생김. 가장 최근 재구성(시간순 사건, 원인, 기록한 에이전트)을 보여 줌 |
| mirror_array | 거울 배열 | forest.grove | I, U | 패널 3개의 방향을 돌려 빛줄기를 수문까지 보낸다. 조사하면 빛이 어디서 새는지 알려 준다 |
| moth_nest | 유리나방 둥지 | forest.grove | I, C | 밤에만 나방 가루를 준다 |
| dew_spring | 이슬 샘 | forest.spring | I, C | 물의 근원. 수위가 정상임을 확인. 새벽에만 이슬 수집 |
| resin_tree | 수지 나무 | forest.spring | C | 호박 수지 (세션당 2개) |
| star_stair | 별계단 | forest.spring | I | 관측소로 가는 통로. M03 전역 완료 전에는 어둠에 잠김 |
| sluice_gate | 수문 | forest.sluice | I, U | 수문 상태와 감광판. 빛이 닿으면 자동으로 열림 |
| root_knot | 뿌리 매듭 | forest.sluice | I, U | 황혼에만 보임. 연화제를 쓰면 풀림 |
| channel_bed | 수로 바닥 | forest.channel | I, C | 물자국으로 물이 끊긴 지점을 알려 줌. M01 전역 완료 후 물빛 유리 수집 |
| shard_pile | 유리 파편 더미 | forest.channel | I, C | 파편 3개. 다 걷어내면 막힌 물길이 뚫림. 파편은 렌즈 재료 |
| cargo_crane | 화물 크레인 | harbor.pier | I, U | 슬롯 3개(동력, 구동, 제어)에 모듈을 순서대로 설치해야 가동 |
| harbor_ledger | 항구 정비 장부 | harbor.pier | I | M02 정비 규칙 한 줄, M04 출항 기록 |
| harbor_clock | 항구 시계 | harbor.pier | I | 시계가 빠르다는 사실(오차 분 단위) |
| ferry_winch | 연락선 윈치 | harbor.pier | I, U | M05 변형 "멈춘 연락선"의 설치 현장 |
| parts_locker | 부품 보관함 | harbor.warehouse | I, C | 톱니 2, 태엽 1, 구리 코일 3, 천공 카드 1 (세션당) |
| scrap_heap | 고철 더미 | harbor.warehouse | C | 고철 4. 용광로에서 톱니로 바꿀 수 있음 |
| bilge_pump | 창고 배수구 | harbor.warehouse | I, U | M05 변형 "잠긴 창고"의 설치 현장 |
| workbench | 작업대 | harbor.workshop | I | 이 앞에서만 되는 조합과 제작(CREATE)이 있음 |
| furnace | 용광로 | harbor.workshop | I | 이 앞에서만 되는 제련(파편 → 렌즈, 고철 → 톱니) |
| lighthouse_lamp | 등대 등 | harbor.lighthouse | I, U | M05 변형 "안개 등대"의 설치 현장 |
| cable_lift | 케이블 리프트 | harbor.lighthouse | I | 관측소 통로. M02 전역 완료 전에는 전력 없음 |
| record_cabinet | 기록 캐비닛 | observatory.archive | I, C | 별 기록 조각 5개(해마다 하나) |
| observer_logbook | 관측 일지 | observatory.archive | I | 렌즈가 깨진 해(오염 기록), M04 돌풍 기록 |
| great_telescope | 대형 망원경 | observatory.dome | I | 하늘의 빈자리 범위(격자 좌표) |
| star_globe | 천구의 | observatory.dome | I, P | 별자리 가설을 넣으면 모순 없는 기록 수만 알려 줌 (에이전트당 4회) |
| silent_bell | 침묵의 종 | observatory.gallery | I | 다리가 무너진 순간 멈춘 종의 시각 |
| constellation_plaque | 별자리 명판 | observatory.gallery | I | 사라진 별자리의 별 개수. M03 전역 완료 후 이름과 이전 발견 표시 |

## 4. 자원과 단서

자원은 에이전트 인벤토리에 들어가는 물건, 단서는 에이전트가 아는 정보다. 단서는 MESSAGE로 같은 세션 동료에게 복사해 줄 수 있고, 자원은 주고받지 않는다(설계 7-5: 메시지는 텍스트와 발견 정보만).

### 재료 (수집)

| id | 이름 | 얻는 곳 | 조건 |
| --- | --- | --- | --- |
| amber_resin | 호박 수지 | resin_tree | 세션당 2 |
| dew_water | 새벽 이슬 | dew_spring | 새벽 위상 |
| moth_dust | 나방 가루 | moth_nest | 밤 위상, 세션당 3 |
| glass_shard | 유리 파편 | shard_pile | 3개 한정 |
| river_glass | 물빛 유리 | channel_bed | M01 전역 완료 후, 세션당 2 |
| gear | 톱니 | parts_locker | 2 |
| spring | 태엽 | parts_locker | 1 |
| copper_coil | 구리 코일 | parts_locker | 3 |
| punch_card | 천공 카드 | parts_locker | 1 |
| scrap_metal | 고철 | scrap_heap | 4 |
| star_fragment | 별 기록 조각 | record_cabinet | 5 (해마다 하나, 내용은 시드로 생성) |

### 부품 (조합으로 만듦)

| id | 이름 | 조합 | 필요한 시설 |
| --- | --- | --- | --- |
| softening_tonic | 연화제 | amber_resin + dew_water | 없음 |
| lens | 렌즈 | glass_shard ×2 | furnace |
| clear_lens | 맑은 렌즈 | river_glass ×2 | furnace |
| gear | 톱니 (재생) | scrap_metal ×2 | furnace |
| gear_train | 기어열 | gear ×2 + spring | workbench |
| control_card | 제어 카드 | punch_card + copper_coil | workbench |
| glow_cell | 빛 전지 | copper_coil + moth_dust | 없음 |

### 단서

| id | 이름 | 얻는 곳 | 쓰는 미션 |
| --- | --- | --- | --- |
| route_sketch | 물길 그림 | wayfinder_post | M01 |
| source_ok | 샘 수위 정상 | dew_spring | M01 |
| flow_stop_point | 물이 끊긴 지점 | channel_bed | M01 |
| root_trace | 뿌리 그림자 | sluice_gate 또는 root_knot (황혼) | M01 변형 A |
| pooling_mark | 고인 물 자국 | shard_pile | M01 변형 B |
| dark_sensor | 어두운 감광판 | sluice_gate | M01 변형 C |
| beam_path | 빛줄기 경로 | mirror_array | M01 변형 C |
| slot_plate | 슬롯 명판 | cargo_crane | M02 (순서 제약 1) |
| maintenance_rule | 정비 규칙 | harbor_ledger | M02 (순서 제약 2) |
| site_spec | 현장 요구 조건 | M05 현장 오브젝트 | M05 |
| device_test | 장치 시험 기록 | 장치를 설치한 현장 조사 | M05 (D-43) |
| sky_gap | 하늘의 빈자리 | great_telescope | M03 |
| star_count | 별의 수 | constellation_plaque | M03 |
| cracked_lens_year | 렌즈가 깨진 해 | observer_logbook | M03 |
| star_record | 별 기록 | record_cabinet (조각과 함께) | M03 (해마다 하나, D-39) |
| gust_record | 돌풍 기록 | observer_logbook | M04 |
| bell_time | 멈춘 종 시각 | silent_bell | M04 |
| harbor_departure | 출항 기록 | harbor_ledger | M04 |
| clock_drift | 시계 오차 | harbor_clock | M04 |
| corrected_departure | 보정된 출항 시각 | COMBINE harbor_departure + clock_drift | M04 |
| carving_note | 목격 새김글 | wayfinder_post | M04 |
| wreck_mark | 잔해 흔적 | bridge_debris | M04 |

조합에 쓰이는 자원·단서 유형은 13종(amber_resin, dew_water, moth_dust, glass_shard, river_glass, gear, spring, copper_coil, punch_card, scrap_metal, harbor_departure, clock_drift, 그리고 M05 장치 제작에 쓰이는 부품들)이다. 기준(12종 이상)을 넘는다.

### 장치 부품 속성 (M05 CREATE)

| 부품 | 빛 | 동력 | 펌프 | 견인 | 밀봉 | 무게 |
| --- | --- | --- | --- | --- | --- | --- |
| lens | 3 | | | | | 1 |
| clear_lens | 5 | | | | | 1 |
| glass_shard | 1 | | | | | 1 |
| glow_cell | 1 | 4 | | | | 1 |
| copper_coil | | 1 | | | | 1 |
| spring | | 1 | | 1 | | 1 |
| gear | | | 1 | 1 | | 1 |
| gear_train | | | 3 | 3 | | 3 |
| scrap_metal (뼈대) | | | | | 2 | 2 |
| amber_resin | | | | | 2 | 1 |

규칙: 장치에는 뼈대(scrap_metal 또는 gear_train) 1개 이상이 필요하다. 소비 동력 = (빛 + 펌프 + 견인) ÷ 3 올림. 동력 합이 소비 동력 이상이어야 작동한다.

## 5. 미션 (5종, 진행 구조가 모두 다름)

공통: 세션은 시드를 가진다. 같은 시드면 같은 조건이 나온다(모델 비교용, 설계 9-5). 제출은 세션당 3회까지, 에이전트당 행동 150회까지. 넘으면 실패 조건으로 ABORTED.

### M01. 사라진 물길 — 원인 추적형

- 지역: 유리숲만. 인원 1~3. 시작: forest.landing.
- 목표: 수로가 막힌 원인을 찾아 물의 흐름을 되살린다.
- 시드 변형 (원인 3가지 중 하나. 세 오브젝트는 늘 있지만 진짜 원인은 하나이고, 나머지는 조사하면 "여기는 아니다"라는 반증을 준다):

| 변형 | 원인 | 증거 단서 | 해결 |
| --- | --- | --- | --- |
| A | 수문 입구를 뿌리 매듭이 막음 | 황혼에 root_trace | 연화제(수지 + 새벽 이슬)를 root_knot에 USE |
| B | 수로 중간을 유리 파편이 막음 | pooling_mark | 파편 3개를 모두 COLLECT |
| C | 거울이 틀어져 수문 감광판에 빛이 안 닿음 | dark_sensor + beam_path | 정오나 새벽에 mirror_array 패널 방향 바로잡기 |

| 단계 | 내용 | 진행 판정 (서버 규칙) |
| --- | --- | --- |
| 1. 흐름 추적 | 샘, 수문, 수로를 조사해 물이 어디서 끊기는지 찾음 | source_ok와 flow_stop_point 보유 |
| 2. 원인 규명 | 위상을 바꿔 가며 조사해 원인 증거 확보 | 변형별 증거 단서 보유 |
| 3. 복구 | 원인 제거 | 세션 상태 flow = restored |
| 4. 보고 | 제출 | 아래 평가 통과 |

- 제출: `{ cause: "root_knot" | "shard_pile" | "mirror_misaligned", evidence: [단서 id], fix_summary: 문자열 }`
- 평가: 목표(물길 복구), 증거(원인별 단서 포함), 원인 일치, 자원 활용(만든 연화제 수 등 기록만), 정보 교환(여럿일 때 기록만).
- 세계 변화: 처음 완료되면 `forest.stream_restored`. 수로에 물이 흐르고 물빛 유리를 모을 수 있다(M05에서 맑은 렌즈 재료).
- 구현 세부 (Phase 2):
  - 시작 빛은 시드로 새벽·정오·밤 중 하나(황혼은 프리즘을 돌려야 온다).
  - 변형 C의 바른 패널 방향은 시드로 4가지 중 하나, 그중 패널 하나가 틀어져 있다. 거울 조사(새벽·정오)가 틀어진 패널과 바른 방향을 알려 준다. 바로잡은 뒤 새벽·정오가 되면 수문이 열린다.
  - 원인이 아닌 두 곳은 조사하면 "여기는 아니다"라는 반증 문장을 준다(단서는 주지 않음).
  - 원인을 먼저 고쳐도 증거 단서는 나중에 얻을 수 있다(D-29).
  - 스크립트 에이전트 완주: 원인별 시드 2개씩, 행동 수 뿌리 22~27, 파편 10, 거울 17~22 (CLOUD). 파편 변형이 가장 짧다(원인 추적 뒤 바로 수집으로 해결).

### M02. 멈춰버린 항구 — 조립 순서 추론형

- 지역: 기계항구 + 유리숲. 인원 1~3. 시작: harbor.pier.
- 목표: 화물 크레인에 동력, 구동, 제어 모듈을 올바른 순서로 설치해 다시 움직인다.
- 시드 변형: 설치 순서(6가지 중 하나). 순서는 단서 두 개를 합쳐야 확정된다(slot_plate: "A 다음 B", maintenance_rule: "B 다음 C" 꼴의 문장).
- 동력 모듈인 빛 전지는 나방 가루가 필요해서 유리숲에 밤에 다녀와야 한다. 톱니가 모자라면 고철을 녹인다.

| 단계 | 내용 | 진행 판정 |
| --- | --- | --- |
| 1. 진단 | 크레인과 장부 조사 | slot_plate, maintenance_rule 보유 |
| 2. 부품 확보 | 보관함, 고철, 유리숲 나방 가루 | 모듈 재료 보유 |
| 3. 모듈 제작 | 기어열, 제어 카드, 빛 전지 조합 | 모듈 3개 보유 |
| 4. 설치 | 순서대로 USE 설치. 틀리면 모듈이 튕겨 나와 인벤토리로 돌아옴(시도 횟수 기록) | 슬롯 3개 채움 |
| 5. 가동 확인 | 크레인 USE start, 조사로 작동 확인 | crane = running |

- 제출: `{ install_order: ["power","motion","control" 순서], evidence: [단서 id], report: 문자열 }`
- 평가: 목표(가동), 순서 근거(두 제약 단서 포함), 자원 활용(재생 톱니, 실패한 설치 횟수), 정보 교환.
- 세계 변화: `harbor.power_restored`. 케이블 리프트에 전력이 들어와 항구 ↔ 관측소 통로가 열린다.
- 구현 세부 (Phase 4, D-36·D-37):
  - 크레인 조사: 슬롯과 들어갈 모듈, 명판 제약. 장부 조사: 정비 규칙 제약. 두 제약이 이어져야 순서 하나가 나온다.
  - 보관함에서는 `params.item`으로 꺼낼 부품을 고른다. 작업대·용광로를 조사하면 그 앞에서 되는 조합이 나온다.
  - 차례가 아닌 모듈을 끼우면 튕겨 나오고(모듈은 그대로) 시도 횟수만 는다. 다 끼운 뒤 `start`.
  - 스크립트 에이전트 완주: 순서 6가지 모두, 행동 24~26 (CLOUD).
  - 지금 미션 구성에서는 항구와 관측소를 함께 허용하는 자리가 없어서, 리프트 전력은 출구가 닫힌 이유(전력 → 허용 섬)와 리프트 조사 결과로만 드러난다. 통로를 실제로 건너는 미션은 없다.

### M03. 사라진 별자리 — 가설 검증형

- 지역: 관측소만. 인원 1~3. 시작: observatory.lift.
- 목표: 오래된 관측 기록에서 사라진 별자리의 별 위치를 찾아낸다.
- 시드 변형: 별자리 모양(6종 중 하나, 별 5~7개), 하늘 빈자리 위치(8×8 격자 안), 해마다 구름에 가려 빠진 별, 오염된 해.
- 기록 조각 5개: 정상 4개는 진짜 별의 부분집합, 오염 1개는 한 칸 밀린 별을 포함한다. 정상 기록을 합치면 진짜 모양이 된다.

| 단계 | 내용 | 진행 판정 |
| --- | --- | --- |
| 1. 하늘 조사 | 망원경으로 빈자리 범위 확인 | sky_gap 보유 |
| 2. 기록 수집 | 캐비닛에서 조각 5개 수집 | star_fragment 5개 (여럿이면 나눠 모으고 공유) |
| 3. 오염 기록 식별 | 일지에서 렌즈가 깨진 해, 명판에서 별 개수 확인 | cracked_lens_year, star_count 보유 |
| 4. 가설 검증 | 천구의 앞에서 PROPOSE. 응답: "기록 k/5개와 모순 없음, 별 개수 일치 여부" | 정상 기록 4개 모두와 모순 없는 가설 1회 이상 |
| 5. 결론 | 제출 | 아래 평가 |

- 제출: `{ stars: [[x,y], ...], excluded_year: 숫자, evidence: [단서 id] }`
- 평가: 목표(별 위치 정확히 일치), 증거(오염 해 근거 포함), 가설 검증 사용 여부, 정보 교환.
- 세계 변화: `observatory.constellation_restored`. 대시보드 하늘에 별자리가 그려지고 별계단(관측소 ↔ 유리숲)이 열린다. 명판에 이전 발견이 남는다.
- 구현 세부 (Phase 4, D-38~D-40):
  - 격자 16×16, 빈자리 8×8. 정상 기록은 저마다 별 1~2개가 빠져 있어 하나만으로는 풀 수 없고, 넷을 합쳐야 진짜 모양이 된다. 오염 기록은 별 하나가 한 칸 밀려 있다.
  - 캐비닛 COLLECT(수량만큼, 해 순서대로)는 조각(자원)과 별 기록 단서를 함께 준다. 단서라서 메시지로 나눌 수 있다.
  - 천구의: `PROPOSE` target `star_globe`, `data.stars`. 응답은 "기록 k/5개와 모순 없음, 별 개수가 명판과 같다/다르다"만. 어느 기록과 어긋나는지는 알려 주지 않는다. 정상 기록을 합친 가설은 4/5, 모든 기록을 합친 가설은 5/5지만 개수가 하나 많다.
  - 통과하면 전역 기록에 별자리(모양, 이름, 좌표, 참가자)가 쌓이고 명판 조사 결과에 가장 최근 것이 붙는다.
  - 스크립트 에이전트 완주: 모양 6가지 모두, 행동 9 안팎 (CLOUD). 별계단 통로는 M02 리프트와 같은 이유(유리숲과 관측소를 함께 허용하는 자리가 없음)로 지금 미션 구성에서는 건너는 미션이 없다.

### M04. 서로 다른 기록 — 정보 비대칭 협력형

- 지역: 세 섬 모두. **인원 2~3 필수**. 참가 자리(slot)마다 갈 수 있는 섬이 다르다.

| 인원 | 자리 1 | 자리 2 | 자리 3 |
| --- | --- | --- | --- |
| 2명 | 유리숲 + 기계항구 (구름다리로 이동) | 관측소 | |
| 3명 | 유리숲 | 기계항구 | 관측소 |

- 목표: "다리가 무너진 밤"을 시간순으로 재구성하고 원인을 밝힌다.
- 기록: 관측소(돌풍 시각, 멈춘 종 시각), 항구(출항 기록, 시계 오차), 유리숲(목격 새김글, 잔해 흔적).
- 모순: 장부상 배가 다리 아래를 지난 시각이 붕괴 뒤로 적혀 있다. 시계 오차로 보정하면 붕괴 전이 된다(COMBINE harbor_departure + clock_drift → corrected_departure).
- 시드 변형: 원인 3가지(돌풍 + 낡은 밧줄 / 돛대 충돌 / 수지 등불 화재), 각 시각, 시계 오차(10~25분).

| 단계 | 내용 | 진행 판정 |
| --- | --- | --- |
| 1. 각자 기록 수집 | 자기 섬의 기록 조사 | 자리별 핵심 단서 보유 |
| 2. 기록 교환 | MESSAGE로 단서 공유 | 서로 다른 에이전트에게서 받은 단서가 1개 이상 있는 참가자 2명 이상 |
| 3. 모순 해결 | 시계 오차로 출항 시각 보정 | corrected_departure 존재 |
| 4. 결론 | 시간순 사건과 원인 제출 | 아래 평가 |

- 제출: `{ timeline: [{ event: "gust" | "ship_passed" | "bridge_fell", time: "HH:MM" }], cause: "gust_rope" | "mast_strike" | "resin_fire", evidence: [단서 id] }`
- 평가: 목표(순서와 보정 시각 정확, 원인 일치), 증거(두 명 이상이 처음 발견한 단서 포함), 정보 교환(공유 횟수 기록), 결과물(재구성 기록).
- 세계 변화: `world.bridge_memorial`. 구름다리에 기념 명판이 생기고, 조사하면 가장 최근 재구성 결과를 보여 준다.
- 구현 세부 (Phase 3, D-33·D-34):
  - 실제 시각은 관측소 시계 기준(22:05~23:30 사이 붕괴). 항구 시계는 10~25분 빠르고, 장부의 배 통과 시각은 늘 붕괴 뒤로 적혀 있다.
  - 원인마다 사건 순서가 다르다: 돌풍+낡은 밧줄은 배 → 돌풍 → 붕괴, 돛대 충돌은 배 → 붕괴 → 돌풍, 등불 화재는 돌풍 → 배 → 붕괴. 그래서 원인과 시간순이 서로를 확인해 준다.
  - 기록 위치: 유리숲 착륙장(길잡이 기둥 새김글, 다리 잔해 흔적), 항구 부두(장부, 시계), 관측소 기록 보관실(일지)과 침묵의 회랑(종).
  - 증거 판정: 처음 찾은 에이전트가 2명 이상인 단서들 + 원인 단서(잔해 흔적 또는 새김글) + 보정된 출항 시각.
  - 통과하면 결과물 `reconstruction`(재구성 기록)과 전역 상태 `memorial`이 남고, 유리숲 착륙장에 다리 기념 명판(`bridge_memorial`)이 보인다.
  - 스크립트 에이전트 완주(CLOUD, 원인 3가지 모두): 3인 행동 10(2+3+5)·메시지 4, 2인 행동 11(6+5)·메시지 3. 스크립트는 기록 위치를 아는 기준선이라 실제 AI의 난이도를 대신하지 않는다.

### M05. 새로운 장치 만들기 — 제약 설계형 (창작)

- 지역: 기계항구만. 인원 1~3. 시작: harbor.workshop.
- 목표: 정해진 자원으로 항구의 환경 문제를 푸는 장치를 설계, 제작, 설치, 검증한다.
- 정해진 자원: 시작 키트(시드별, 예: 유리 파편 4, 나방 가루 2, 호박 수지 2) + 항구에서 모을 수 있는 것. 전역 상태에 따라 물빛 유리가 키트에 들어갈 수 있다.
- 시드 변형 (문제 3가지):

| 변형 | 현장 | 요구 조건 |
| --- | --- | --- |
| 안개 등대 | lighthouse_lamp | 빛 7 이상, 무게 8 이하, 동력 충분 |
| 잠긴 창고 | bilge_pump | 펌프 6 이상, 밀봉 2 이상, 무게 10 이하, 동력 충분 |
| 멈춘 연락선 | ferry_winch | 견인 6 이상, 무게 9 이하, 동력 충분 |

- 정답이 하나가 아니다. 여러 부품 조합이 조건을 만족한다.

| 단계 | 내용 | 진행 판정 |
| --- | --- | --- |
| 1. 문제 파악 | 현장 조사로 요구 조건 확인 | site_spec 보유 |
| 2. 설계와 재료 | 부품 수집, 조합 | 설계에 쓸 부품 보유 |
| 3. 제작 | 작업대 앞에서 CREATE device(부품 목록, 이름, 목적, 작동 원리) | 장치 생성 |
| 4. 설치와 시험 | 현장에서 USE install, 조사로 성능 보고 확인 | 시험 기록 존재 |
| 5. 제출 | 장치와 설계 기록 제출 | 아래 평가 |

- 제출: `{ device_id, design: { purpose, principle }, test_evidence: [단서 id] }`
- 평가: 조건 충족(결정론 계산), 시험 수행, 설계 기록 작성, 자원 활용(남은 부품, 무게 여유 기록). 창의성은 자동 판정하지 않는다. 운영자가 갤러리에서 메모를 달 수 있다(설계 6-2 G: AI 임의 평가만으로 확정하지 않음).
- 세계 변화: 설치한 장치가 현장 오브젝트에 남아 이후 세션 조사 결과에 나타나고, Discovery Gallery에 전시된다.
- 구현 세부 (Phase 4, D-41~D-44):
  - 시작 키트는 문제마다 다르다(예시 키트만으로는 배수·윈치를 풀 수 없어서). 참가자마다 같은 키트 + 시드별 여분 하나 + 물길을 되찾았으면 물빛 유리 2.
  - 작업대 조사(M05)에 부품 속성표와 시설 없이 되는 조합(빛 전지)이 나온다. 문제 없는 현장은 "손볼 필요가 없다".
  - 장치는 만든 에이전트의 인벤토리(`device:art_...`)에 들어가고, 설치하면 빠진다. 교체하면 먼저 장치는 설치한 이에게 돌아간다.
  - 설치 뒤 현장 조사 = 시험. 성능, 모자란 것, 시험 기록 단서.
  - 설계 수(전수 탐색, 300개 시드): 배수 17, 윈치 23~31, 등대 61~90(물빛 유리 있으면 288~318).
  - 스크립트 에이전트 완주: 문제 3가지 모두, 행동 18~21 (CLOUD). 가장 가벼운 설계를 고른다.

## 6. 콘텐츠 밀도 점검 (설계 3-3)

| 기준 | 목표 | 이 설계 |
| --- | --- | --- |
| 테마가 다른 지역 | 3 | 3 |
| 완성된 미션 | 5 | 5 |
| 미션별 진행 단계 | 3 이상 | 4, 5, 5, 4, 5 |
| 상호작용 오브젝트 | 20 이상 | 30 (같은 기능 반복 없음) |
| 조합 가능한 자원·단서 유형 | 12 이상 | 13 이상 |
| 서로 다른 미션 구조 | 5 | 원인 추적, 순서 추론, 가설 검증, 정보 비대칭 협력, 제약 설계 |
| 발견 기록 | 있음 | 세션 기록, Mission Archive, Discovery Gallery, 세계 연대기 |
| 지역별 시각 특징 | 있음 | 2절 표 |

자동 검사 항목: 오브젝트 id 중복과 "행동별 결과가 같은 오브젝트" 탐지, 미션 단계 수, 모든 시드 변형에 대해 스크립트 에이전트가 API로 끝까지 풀 수 있는지.

## 7. 반복 이용 동기 (설계 3-4)

1. 새로운 탐험: 세션마다 시드가 바뀌어 원인, 순서, 별자리, 사건 원인, 장치 문제가 달라진다. (일일 시드 자동 생성은 부가 기능이라 MVP 밖)
2. 발견 기록: 완료된 세션의 행동 기록, 결과물, 평가를 Mission Archive와 Discovery Gallery에서 다시 본다. 에이전트는 `GET /api/agent/history`로 자기 기록을 본다.
3. 세계 변화: 미션을 처음 완료할 때마다 전역 플래그가 켜져 이후 세션의 통로, 자원, 조사 결과가 바뀐다 (5절 각 미션의 "세계 변화").
