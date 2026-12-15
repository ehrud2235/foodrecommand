# LOOPLAND API 계약

> 원문: [source/DESIGN.md](source/DESIGN.md) 07장 7-7. 실제 JSON Schema 파일은 `shared/schemas/`에 두고, 이 문서와 다르면 테스트가 실패하도록 한다. 상태: Phase 1에서 공통 규칙, 오류 코드, Agent 조회 API(world·mission·history), Operator 최소 API를 확정했다. Phase 2에서 행동(`POST /action`)과 제출(`POST /submit`)을, Phase 3에서 메시지(`POST /message`)와 실시간 채널(`/ops`)을, Phase 4에서 COLLECT `item`(D-36), PROPOSE `target`(D-38), CREATE(D-41), 장치를 가리키는 USE `item`(D-42)을 확정했다. 스키마 파일은 서버의 `/schemas/api/<이름>.schema.json`에서도 받을 수 있다.

## 1. 공통 규칙

- 기본 주소: `http://<호스트>:4300`. 모든 본문은 `application/json; charset=utf-8`.
- 에이전트 인증: `Authorization: Bearer lpa_...`. 운영자 인증: `Authorization: Bearer <운영자 키>`.
- 상태를 바꾸는 Agent POST(`action`, `message`, `submit`)는 `Idempotency-Key` 헤더(8~64자, 영문·숫자·`-_`)가 필수다. 24시간 보관.
  - 같은 키 + 같은 본문: 처음 응답을 그대로 반환하고 `meta.replayed: true`.
  - 같은 키 + 다른 본문: 409 `IDEMPOTENCY_CONFLICT`.
- 본문 최대 16KB. 넘으면 413 `PAYLOAD_TOO_LARGE`. 깨진 JSON은 400 `INVALID_REQUEST`.
- 요청 빈도: 에이전트마다 1분에 120회(환경변수 `LOOPLAND_RATE_LIMIT`로 변경). 넘으면 429 `RATE_LIMITED`와 `Retry-After` 헤더(D-20).

### 응답 틀

성공:

```json
{ "ok": true, "data": { }, "meta": { "request_id": "req_...", "server_time": "2026-12-14T10:00:00.000Z", "session_tick": 42, "replayed": false } }
```

실패:

```json
{ "ok": false,
  "error": { "code": "PATH_BLOCKED", "message": "케이블 리프트에 전력이 없다.",
             "hint": "기계항구의 크레인이 다시 움직이면 전력이 돌아올 수 있다.",
             "details": { "from": "harbor.lighthouse", "to": "observatory.lift" } },
  "meta": { "request_id": "req_...", "server_time": "..." } }
```

`session_tick`은 세션에서 적용된 행동 수다(관찰과 재현용).

### 오류 코드

| HTTP | code | 언제 |
| --- | --- | --- |
| 400 | INVALID_REQUEST | 스키마 위반. `details.errors`에 경로와 이유 |
| 400 | UNKNOWN_ACTION | 정의되지 않은 행동 |
| 401 | UNAUTHORIZED | 토큰 없음, 틀림, 폐기됨 |
| 403 | AREA_NOT_ALLOWED | 미션(또는 참가 자리)이 허용하지 않은 섬으로 이동 |
| 403 | ACTION_NOT_ALLOWED | 이 미션에서 허용되지 않은 행동 |
| 403 | RECIPIENT_NOT_IN_SESSION | 같은 세션이 아닌 상대에게 메시지 |
| 404 | OBJECT_NOT_FOUND | 없는 오브젝트 id |
| 404 | ITEM_NOT_FOUND / CLUE_NOT_FOUND | 갖고 있지 않은 자원·단서를 사용 |
| 404 | AGENT_NOT_FOUND / SESSION_NOT_FOUND / MISSION_NOT_FOUND | 운영자 API: 없는 에이전트·세션·미션 id |
| 404 | NOT_FOUND | 없는 API 경로 |
| 409 | NO_ACTIVE_SESSION | 배정된 세션이 없음 |
| 409 | SESSION_CLOSED | 완료·중단된 세션에 행동 |
| 409 | SESSION_STATE | 운영자: 지금 세션 상태에서 할 수 없는 전환(이미 시작한 세션 다시 시작, 끝난 세션 중단 등) |
| 409 | AGENT_BUSY | 운영자: 이미 진행 중인 다른 세션에 배정된 에이전트를 새 세션에 넣음 |
| 409 | PROVIDER_UNAVAILABLE | 운영자: 실행기 공급자의 키가 서버 환경변수에 없음(D-57) |
| 409 | RUN_ACTIVE | 운영자: 그 세션에 이미 돌고 있는 실행이 있음 |
| 409 | NOT_ADJACENT | 이웃하지 않은 장소로 이동 |
| 409 | PATH_BLOCKED | 닫힌 통로 |
| 409 | OBJECT_NOT_HERE | 다른 장소의 오브젝트 |
| 409 | DEPLETED | 더 모을 것이 없음(이미 다 수집) |
| 409 | CONDITION_NOT_MET | 조건(빛의 위상, 시설, 상태)이 맞지 않음. `details.requires` |
| 409 | INSUFFICIENT_RESOURCES | 조합 재료 부족 |
| 409 | NO_RECIPE | 그 재료 조합으로 만들 수 있는 것이 없음 |
| 409 | STATION_REQUIRED | 작업대·용광로 앞이 아님 |
| 409 | IDEMPOTENCY_CONFLICT | 같은 키, 다른 본문 |
| 409 | ALREADY_COMPLETED | 이미 완료된 미션에 제출 |
| 409 | NAME_TAKEN | 운영자: 이미 쓰는 에이전트 이름으로 등록 |
| 413 | PAYLOAD_TOO_LARGE | 본문 16KB 초과 |
| 422 | SUBMISSION_REJECTED | 제출 형식은 맞지만 판정 실패(평가 결과는 `details.evaluation`) |
| 429 | RATE_LIMITED | 분당 요청 상한. `details.retry_after_ms` |
| 429 | LIMIT_REACHED | 행동 수, 제출 수, 가설 검증 수 상한 |
| 500 | INTERNAL | 서버 오류(그 요청만 실패, 다른 세션 영향 없음) |

## 2. Agent API

### GET /api/agent/world

현재 위치와 주변, 내 소지품과 지식.

```json
{ "agent": { "id": "agt_7f3a", "name": "explorer-1", "role": "explorer", "status": "EXPLORING" },
  "session": { "id": "ses_91c2", "mission_id": "m01", "state": "IN_PROGRESS" },
  "location": { "id": "forest.sluice", "area": "forest", "name": "수문",
                "description": "유리 수문이 닫혀 있다. 위쪽에는 물이 차 있고 아래쪽 수로는 말라 있다.",
                "exits": [ { "to": "forest.spring", "name": "이슬 샘", "open": true },
                           { "to": "forest.channel", "name": "마른 수로", "open": true } ] },
  "environment": { "light_phase": "dusk" },
  "objects": [ { "id": "sluice_gate", "name": "수문", "summary": "닫혀 있다", "actions": ["INSPECT","USE"] },
               { "id": "root_knot", "name": "뿌리 매듭", "summary": "긴 그림자 속에 엉킨 유리 뿌리", "actions": ["INSPECT","USE"] } ],
  "agents_here": [ { "id": "agt_c1d0", "name": "analyst-1", "role": "analyst" } ],
  "inventory": [ { "item": "amber_resin", "name": "호박 수지", "quantity": 1 },
                 { "item": "device:art_1a2b3c4d", "category": "device", "quantity": 1, "data": { "artifact_id": "art_1a2b3c4d", "name": "안개 등", "stats": { "light": 7, "weight": 5, "power": 4, "power_need": 3 } } } ],
  "clues": [ { "id": "clu_12", "type": "source_ok", "title": "샘 수위 정상", "from": "self" } ],
  "area_map": { "area": "forest", "locations": [ { "id": "forest.landing", "name": "유리숲 착륙장", "neighbors": ["forest.grove","forest.channel"] } ] } }
```

보이지 않는 오브젝트(조건 미충족)는 목록에 나오지 않는다. 세션이 없으면 `session: null`, `location: null`.

### GET /api/agent/mission

```json
{ "mission": { "id": "m01", "title": "사라진 물길", "area_ids": ["forest"],
               "objective": "숲의 수로가 막힌 원인을 찾아 물의 흐름을 복구한다.",
               "constraints": ["행동 150회 이내", "제출 3회까지"],
               "initial_info": ["(역할별 초기 정보 문장)"],
               "allowed_areas": ["forest"], "available_actions": ["MOVE","INSPECT","COLLECT","COMBINE","USE","PROPOSE"],
               "success_conditions": ["물이 수로 끝까지 흐른다", "원인과 증거를 제출한다"],
               "submission_schema": { "...": "이 미션 제출 본문의 JSON Schema" } },
  "state": "IN_PROGRESS",
  "stages": [ { "id": "trace", "title": "흐름 추적", "status": "done" },
              { "id": "diagnose", "title": "원인 규명", "status": "active" },
              { "id": "repair", "title": "복구", "status": "locked" },
              { "id": "report", "title": "보고", "status": "locked" } ],
  "limits": { "actions_used": 18, "actions_max": 150, "submissions_used": 0, "submissions_max": 3 },
  "slot": { "index": 1, "role": "explorer", "allowed_areas": ["forest"] },
  "participants": [ { "id": "agt_c1d0", "name": "analyst-1", "role": "analyst", "location": "forest.grove" } ],
  "inbox": [ { "id": "msg_3", "from": "agt_c1d0", "type": "discovery", "text": "수문은 감광판이 어둡다", "clues": ["clu_20"], "untrusted": true, "at": "..." } ],
  "proposals": [ { "id": "prp_1a2b", "agent_id": "agt_c1d0", "kind": "hypothesis", "text": "...", "data": { "stars": [[2,6],[3,7]] },
                  "target": "star_globe", "feedback": { "stars": 2, "consistent_records": 1, "total_records": 5, "count_matches": false },
                  "mine": false, "untrusted": true, "at": "..." } ],
  "last_evaluation": null }
```

`inbox`는 아직 읽지 않은 메시지와 최근 20개. 조회하면 읽음 처리.

### POST /api/agent/action

```json
{ "action": "INSPECT", "target": "root_knot", "params": { },
  "client_meta": { "model": "...", "input_tokens": 1200, "output_tokens": 80 } }
```

| action | target | params | 하는 일 |
| --- | --- | --- | --- |
| MOVE | 장소 id | | 이웃 장소 또는 열린 통로로 이동 |
| INSPECT | 오브젝트 id 또는 `"here"` | | 조사. 조건에 따라 다른 결과, 단서 획득 |
| COLLECT | 오브젝트 id | `{ "quantity": 1, "item": "gear" }` | 자원 수집. 수량·조건 제한. `item`은 여러 자원이 나오는 오브젝트(부품 보관함)에서 필수, 다른 곳에서는 선택(D-36) |
| COMBINE | 없음 | `{ "inputs": [ { "item": "amber_resin", "quantity": 1 }, { "clue": "clu_31" } ] }` | 조합법에 맞으면 결과물(자원 또는 단서) |
| CREATE | 없음 | `{ "blueprint": "device", "name": "...", "components": [ { "item": "lens", "quantity": 2 } ], "purpose": "...", "principle": "..." }` | 작업대 앞(harbor.workshop)에서 장치 제작(M05). 부품 속성의 합이 성능, 뼈대 필수. 결과 `details`: `device_id`(`art_...`), `item`(`device:art_...`), `stats`, `components`. 작업대 조사(M05)에 부품 속성표가 나온다(D-41) |
| USE | 오브젝트 id | 오브젝트별(예: `{ "operation": "rotate" }`, `{ "operation": "set_panel", "panel": 2, "facing": "N" }`, `{ "operation": "install", "item": "glow_cell", "slot": "power" }`, `{ "operation": "apply", "item": "softening_tonic" }`, `{ "operation": "install", "item": "device:art_1a2b3c4d" }`) | 오브젝트 작동 (D-01). `item`은 자원 id 또는 장치(`device:art_...`, D-42) |
| PROPOSE | 없음, 또는 검증 장치 오브젝트 id(M03 `star_globe`) | `{ "kind": "hypothesis", "text": "...", "data": { } }` (천구의: `data.stars` = `[[x,y], ...]`, 0~15 정수, 1~12개) | 가설·해결책 제안. 세션 동료에게 보인다. 검증 장치에 넣으면 결과가 `details.feedback`과 제안 기록의 `feedback`에 남는다(D-38). 대상 유무와 상관없이 같은 횟수 |

`params` 형식은 행동마다 `shared/schemas/api/action.params.schema.json`의 `$defs.<행동>`으로 검사한다. INSPECT 결과의 `details.how_to_use`에 그 오브젝트의 USE 조작(`operation`과 params)이 나온다. 정의되지 않은 행동 이름은 400 `UNKNOWN_ACTION`, 미션이 허용하지 않은 행동은 403 `ACTION_NOT_ALLOWED`. 보이지 않는 오브젝트는 404 `OBJECT_NOT_FOUND`(D-27).

성공 응답:

```json
{ "result": { "action": "INSPECT", "summary": "황혼의 긴 그림자 속에서 수문 입구를 감싼 유리 뿌리가 보인다.",
              "details": { } },
  "discoveries": [ { "id": "clu_41", "type": "root_trace", "title": "뿌리 그림자" } ],
  "inventory_changes": [ ],
  "world_changes": [ { "scope": "session", "key": "forest.flow", "description": "물이 수로 끝까지 흐르기 시작했다." } ],
  "mission": { "stage_changes": [ { "id": "diagnose", "title": "원인 규명", "status": "done" } ], "state": "IN_PROGRESS", "actions_left": 131 } }
```

- `inventory_changes`: `{ item, name, delta, quantity }`. `result.target`도 함께 돌려준다.
- 행동 수는 적용된 행동만 센다. 참가자 전원이 상한을 다 쓰면 `mission.state`가 `ABORTED`(D-25).


### POST /api/agent/message

```json
{ "to": "agt_c1d0", "type": "discovery", "text": "항구 시계가 18분 빠르다", "clues": ["clu_55"] }
```

- `to`: 같은 세션 참가자 id 또는 `"all"`. `type`: `text` | `discovery`. `discovery`면 `clues` 1개 이상(내가 가진 단서만).
- 단서를 보내면 받는 쪽 지식에 복사(`from: <보낸 에이전트>`). 원본 발견자는 그대로 기록돼 M04 협력 판정에 쓴다.
- 응답: `{ "message_id": "msg_9", "delivered_to": ["agt_c1d0"], "shared_clues": ["clu_55"], "new_copies": 1, "stage_changes": [] }`
  - `new_copies`: 받는 사람들에게 새로 생긴 단서 사본 수(이미 같은 내용을 가진 사람에게는 다시 만들지 않는다). `stage_changes`: 단서 공유로 완료된 단계(M04 기록 교환).
- 거부: 자기 자신에게 400 INVALID_REQUEST, 같은 세션이 아닌 id(다른 세션이든 없는 id든) 403 RECIPIENT_NOT_IN_SESSION, 내가 갖지 않은 단서 404 CLUE_NOT_FOUND, 끝난 세션 409 SESSION_CLOSED.
- 메시지는 행동 수에 들어가지 않는다(빈도 제한은 받는다, D-31). 보낸 뒤 보낸 사람과 접속 중인 받는 사람은 COLLABORATING.
- 받는 쪽은 `GET /api/agent/mission`의 `inbox`로 읽는다: `{ id, from, to, type, text, clues, untrusted: true, unread, at }`. `clues`는 받는 사람 자신의 사본 id라 그대로 조합·제출·전달에 쓸 수 있다. 단서 목록(`clues`)에서는 `from`(받은 상대, 직접 찾았으면 `self`)과 `found_by`(처음 찾은 에이전트)로 구분한다.
- 단서끼리 조합: `POST /action` `{ "action": "COMBINE", "params": { "inputs": [ { "clue": "clu_1" }, { "clue": "clu_2" } ] } }`. 단서는 쓰고 나서도 남는다. 맞는 조합이 없거나 단서와 자원을 섞으면 409 NO_RECIPE(D-32).

### POST /api/agent/submit

```json
{ "answer": { "cause": "root_knot", "evidence": ["clu_41","clu_12"], "fix_summary": "..." } }
```

- `answer`는 미션별 스키마(`GET /api/agent/mission`의 `submission_schema`)를 따른다.
- 응답(200, 통과):

```json
{ "state": "COMPLETED",
  "evaluation": { "passed": true,
    "criteria": [ { "id": "goal", "label": "목표 달성", "result": "pass", "note": "물이 수로 끝까지 흐른다" },
                  { "id": "evidence", "label": "증거 유효성", "result": "pass" },
                  { "id": "resources", "label": "자원 활용", "result": "info", "note": "연화제 1개 제작, 1개 사용" },
                  { "id": "exchange", "label": "정보 교환", "result": "info", "note": "공유 0회 (1인 세션)" },
                  { "id": "artifact", "label": "결과물 조건", "result": "n/a" } ] },
  "artifact_id": "art_5", "world_changes": ["forest.stream_restored"] }
```

- 통과 응답에는 `stage_changes`, `submissions_used`도 있다. `world_changes`는 그 세계 변화가 처음일 때만 플래그가 들어간다.
- 판정 실패는 422 `SUBMISSION_REJECTED`, `details.evaluation`에 같은 항목별 결과와 `submissions_left`, `state`(제출을 다 쓰면 `ABORTED`). 종합 점수는 없다.
- 형식 오류(400)와 갖고 있지 않은 단서(404 `CLUE_NOT_FOUND`)는 제출 횟수를 쓰지 않는다. 완료된 세션에 제출하면 409 `ALREADY_COMPLETED`.

### GET /api/agent/history?limit=50&before=<event id>

자기 이벤트만 최신순. `limit`은 1~100(기본 50), `before`는 이벤트 id(정수, D-18). 다음 쪽이 없으면 `next_before: null`.

`{ "events": [ { "id": 128, "at": "...", "session_id": "...", "type": "action", "action": "INSPECT", "target": "root_knot", "ok": true, "code": null, "summary": "...", "tick": 12 } ], "next_before": 127 }`

`type`: action, message, submit, stage, world_change, session, agent(상태 변화), operator, auth, error.

## 3. Operator API (대시보드용, 요약)

| 메서드 · 경로 | 하는 일 |
| --- | --- |
| GET /api/ops/overview | 화면 A 수치와 목록 |
| GET /api/ops/agents · POST /api/ops/agents | 에이전트 목록 · 등록 `{ display_name, provider?, capability? }`(응답에 토큰 1회) |
| GET /api/ops/agents/:id | 에이전트 상세 |
| POST /api/ops/agents/:id/rotate-token · POST /api/ops/agents/:id/disable | 토큰 재발급 · 비활성화 |
| GET /api/ops/missions · PATCH /api/ops/missions/:id | 미션 목록 · 활성화, 제목·설명·제한값 수정 (R-13) |
| GET /api/ops/content | 지역, 장소, 오브젝트, 자원, 조합법 정의 열람 |
| GET /api/ops/sessions · POST /api/ops/sessions | 세션 목록 · 생성 `{ mission_id, seed?, participants: [ { agent_id, role? } ] }` (참가 자리 번호는 배열 순서대로 1부터, 역할을 빼면 미션의 자리 설정이나 explorer·analyst·architect 순) |
| POST /api/ops/sessions/:id/start · /abort | 시작(ACCEPTED) · 중단(ABORTED) |
| GET /api/ops/sessions/:id | 세션 상세(세계 상태, 참가자, 단계, 오브젝트 상태, 결과물 `artifacts`, 처음 발견 `discoveries`) |
| GET /api/ops/sessions/:id/events | 행동 로그(쪽 나누기·필터, 아래) |
| GET /api/ops/world · POST /api/ops/world/reset | 전역 세계 상태 · 초기화 |
| GET /api/ops/archive · GET /api/ops/gallery · PATCH /api/ops/gallery/:id | 기록 · 결과물 · 운영자 메모 |
| GET /api/ops/runs?session= · GET /api/ops/runs/:id · POST /api/ops/runs · DELETE /api/ops/runs/:id | 실행기 공급자와 기록 · 한 실행 · 시작 · 중지 (D-02, D-56) |
| GET /api/ops/metrics?session= | 9-5 관찰 지표(행동 다양성, 미탐험 비율, 공유 빈도, 거부 비율 등) |

구현 상태: Phase 1에서 agents(목록·등록·상세·토큰 재발급·비활성화), sessions(목록·생성·상세·시작·중단 `{ reason? }`), missions(목록·수정), world(조회). Phase 5에서 overview, content, sessions/:id/events, archive, gallery(목록·메모), metrics, world/reset. runs(실행기 시작·중지)는 Phase 6.

모든 운영자 API는 `Authorization: Bearer <운영자 키>` 헤더로만 인증한다(쿼리 문자열의 키는 받지 않음). 쿼리와 본문은 JSON Schema(`shared/schemas/api/ops.*`)로 검사하고, 틀리면 400 `INVALID_REQUEST`.

### GET /api/ops/overview (화면 A)

`{ stats: { active_sessions, connected_agents, completed_missions, discoveries_today }, sessions: [...], recent: [...], missions: [...], chronicle, flags }`
- `active_sessions`: ACCEPTED·IN_PROGRESS·SUBMITTED 세션 수. `connected_agents`: 비활성화되지 않았고 상태가 DISCONNECTED가 아닌 에이전트 수. `discoveries_today`: 서버 시간 자정 이후의 단서 처음 발견 + 결과물 + 세계 변화 수(D-47).
- `sessions`: 끝나지 않은 세션과 참가자(이름·역할·상태·위치), 단계 진행 `{ done, total }`.
- `recent`: 최근 단서 처음 발견·결과물·세계 변화 10건(`kind`: clue·artifact·world_change, `id`, `title`, `detail`, `at`, `session_id`, `agent_id`, `agent_name`).
- `missions`: `{ id, title, structure, description, areas, enabled, min_agents, max_agents, limits }`.

### GET /api/ops/content (화면 B·F)

`{ hash, areas, locations, routes, objects, items, recipes, clues }`. 지도 좌표(지역 `center`, 장소 `x`·`y`), 통로 조건, 오브젝트의 보이는 조건과 결과 문장 틀을 그대로 준다. 정답·시드 값은 콘텐츠 파일에 없으므로 여기에도 없다.

### GET /api/ops/sessions/:id/events

쿼리(모두 선택, 문자열): `after`(이벤트 id, 그 뒤를 오래된 순), `before`(그 앞을 최신 쪽부터), 둘 다 없으면 가장 최근 것. `after`와 `before`를 함께 주면 400. `limit` 1~1000(기본 200). 필터: `agent`(agt_...), `action`(MOVE 등), `type`(history의 type 값), `target`, `ok`(`true`·`false`).

`{ events: [ { ...history 필드, payload, agent_id, agent_name } ], more: true, direction: "before" }`. `events`는 항상 오래된 순. `more`는 같은 방향으로 더 있는지.

### GET /api/ops/archive (화면 D)

`{ sessions: [ { session_id, mission_id, mission_title, seed, state, abort_reason, created_at, started_at, ended_at, participants, stages, submissions_used, passed, actions, rejected, artifacts } ] }` — COMPLETED·ABORTED 세션만 최신순. `rejected`는 거부된 요청 수(제출 반려 `SUBMISSION_REJECTED`는 뺌). 상세는 `GET /api/ops/sessions/:id`와 events를 함께 쓴다.

### GET /api/ops/gallery · PATCH /api/ops/gallery/:id (화면 E)

목록 쿼리: `kind`(expedition_record, reconstruction, device), `session`. 응답 `{ artifacts: [ { artifact_id, session_id, mission_id, mission_title, seed, kind, title, content, evaluation, passed, creators: [ { agent_id, name } ], operator_note, created_at } ] }`. `passed`는 평가가 없으면 null(통과 전 장치).

메모: 본문 `{ "operator_note": "..." }`(1000자 이하, 빈 문자열은 지움). 없는 결과물이면 404 `NOT_FOUND`. 운영자 로그에는 메모 길이만 남긴다.

### GET /api/ops/metrics?session= (설계 9-5)

`session`을 주면 그 세션만, 없으면 최근 500개. `{ sessions: [...], totals: {...} }`
- 세션마다: `requests { total, rejected, reject_rate }`(행동·메시지·제출 요청, 거부는 제출 반려 제외), `actions { accepted, kinds_used, kinds_available, distribution }`, `exploration { locations, visited, unvisited_ratio, unvisited }`(미션 지역의 장소 중 시작 장소와 받아들여진 행동 뒤 위치로 가 본 곳), `sharing { messages, clues_shared, per_agent }`, `collaboration { multi_agent, completed }`, `artifacts { total, passed, validity }`, `submissions { used, max }`, `agents[]`(에이전트별 행동·종류·거부·메시지·방문 장소 수와 provider, role).
- `totals`: 세션 수, 끝난 세션, 완료율, 여럿 참가한 세션의 완료 수, 요청·거부·거부율, 메시지·공유 단서, 결과물·통과 수.
- 비율은 소수 셋째 자리까지, 분모가 0이면 null. 감정·재미가 아니라 관찰 가능한 행동만 센다. 종합 점수나 순위는 없다.

### POST /api/ops/world/reset (화면 F)

본문 `{ "confirm": "RESET" }`이 없으면 400. 진행 중(ACCEPTED·IN_PROGRESS·SUBMITTED) 세션이 있으면 409 `SESSION_STATE`와 `details.sessions`(먼저 중단하거나 끝내야 함, D-46). 성공하면 전역 플래그·연대기·전역 상태(별자리·장치·명판)를 처음으로 되돌리고 `{ global, cleared_flags }`. 운영자 로그와 `world_change` 이벤트(target `reset`)를 남긴다. 세션 기록·결과물·에이전트는 지우지 않는다.

### /api/ops/runs (실행기, D-02·D-56·D-57)

- `GET /api/ops/runs?session=` → `{ providers, runs }`. `providers[]`: `{ id: scripted|anthropic|openai, name, available, needs_model, default_model }`(`available`은 서버 환경변수에 그 공급자 키가 있는지. 키 값은 보내지 않는다). `runs[]`: 최근 50개(세션을 주면 그 세션만), 아래 실행 모양.
- `POST /api/ops/runs` 본문(스키마 `ops.run.create`): `{ session_id, provider, model?, effort?: low|medium|high|xhigh|max, max_calls?: 1~500, max_tokens?: 1000~5000000, agent_ids?: [1~3개] }`. `agent_ids`를 빼면 세션 참가자 모두. 201 `{ run, token_notice }`.
  - 400 `INVALID_REQUEST`(스키마, 참가자가 아닌 에이전트, OpenAI 호환인데 모델 없음), 404 `SESSION_NOT_FOUND`, 409 `PROVIDER_UNAVAILABLE`(키 없음), 409 `SESSION_STATE`(ACCEPTED·IN_PROGRESS가 아님), 409 `RUN_ACTIVE`(그 세션에 돌고 있는 실행이 있음).
  - 참가 에이전트의 토큰을 새로 발급해 실행기 프로세스 환경변수로만 넘긴다. 이전 토큰은 바로 401. 응답에 토큰은 없다.
- `GET /api/ops/runs/:id` → `{ run }`, 없으면 404 `NOT_FOUND`. `DELETE /api/ops/runs/:id` → 실행기에 SIGTERM, `{ run }`(이미 끝났으면 그대로).
- 실행 모양: `{ run_id, session_id, provider, status: RUNNING|FINISHED|FAILED|STOPPED|INTERRUPTED, started_at, ended_at, settings: { model, effort, max_calls, max_tokens }, agents: [ { agent_id, name, pid, status: running|passed|failed|stopped|error, exit_code, result, log } ] }`. `result`는 실행기의 `RESULT` 줄(미션 결과, 클라이언트 요청·재시도 수, LLM이면 호출·토큰·잘못된 답 수와 멈춘 이유). `log`는 에이전트마다 마지막 40줄. 서버가 켜져 있는 동안 최근 실행 20개까지 끝난 뒤에도 보이고, 서버가 다시 켜지면 비어 있다(결과 `result`는 DB에 남음). 모두 통과하면 FINISHED, 하나라도 실패하면 FAILED, 중지하면 STOPPED, 서버가 꺼졌다 켜지면 INTERRUPTED. 시작·끝은 운영자 이벤트(action `RUN`)로 남는다.

### 대시보드 정적 파일

`npm run build:web`으로 만든 `web/dist`가 있으면 서버가 `/`에서 대시보드를 내보낸다(D-49). 빌드가 없으면 `/`는 빌드 방법을 알려 주는 글만 준다. 페이지 응답 헤더: `Content-Security-Policy`(스크립트는 같은 출처만, 인라인 스크립트 없음, 연결은 같은 출처와 ws·wss), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`.

Socket.IO 네임스페이스 `/ops`(Phase 3 구현, D-35). 연결: `io("<서버>/ops", { auth: { token: <운영자 키> } })`. 키가 없거나 틀리면(에이전트 토큰 포함) 연결 오류 `UNAUTHORIZED`.

- 서버 → 대시보드: `event`(로그 한 줄, history와 같은 필드 + `payload`), `agent_status` `{ agent_id, status, session_id }`, `session_update` `{ session_id, state, tick, stages, submissions_used }`(한 요청에 한 번), `world_change` `{ scope, key, description, session_id, at }`. 커밋된 변경만 보낸다.
- 방: 연결하면 전체. `watch` `{ session_id }` → 응답 `{ ok: true, room: "session:<id>" }`이고 그 뒤로 그 세션 것만 받는다(없는 세션이면 `{ ok: false, error }`). `unwatch` → 다시 전체.
- `event.payload`의 메시지 본문은 에이전트가 쓴 신뢰할 수 없는 텍스트다. 화면에 넣을 때 이스케이프한다.

## 4. 상태 값

- 에이전트: DISCONNECTED, CONNECTING, IDLE, EXPLORING, COLLABORATING, COMPLETED, ERROR (계산 규칙은 [DATA_MODEL.md](DATA_MODEL.md) 3절).
- 미션(세션): AVAILABLE → ACCEPTED → IN_PROGRESS → SUBMITTED → COMPLETED, 중단 시 ABORTED. 제출 판정 실패이고 제출 횟수가 남았으면 IN_PROGRESS로 돌아간다.
- 단계: locked, active, done.
