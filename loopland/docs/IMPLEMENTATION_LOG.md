# LOOPLAND 구현 기록

## 현재 상태 (다음 세션은 여기부터 읽는다)

- 진행 Phase: **Phase 1 핵심 엔진 — 완료** (2026-12-15). 다음은 **Phase 2 첫 번째 탐험 시나리오(M01)**.
- 다음 할 일: IMPLEMENTATION_PLAN.md Phase 2 표 순서대로. content/items.json·clues.json·recipes.json(유리숲) → interaction/(MOVE부터) → gateway idempotency와 POST action → mission 상태 기계·단계 판정 → mechanics/m01 → evaluation → submit → runner scripted m01 → 테스트(TC-06~09, 12~14, EX-03(HTTP 행동 경로), EX-04~07, EX-09, M01 시드별 완주).
- 막힌 것: 없음.
- 참고: 원문 설계와 지침은 `docs/source/`에 있다. 진행 순서와 재개 규칙은 IMPLEMENTATION_PLAN.md.

## Phase 기록

### Phase 0. 설계 검토 (2026-12-14)

조사한 것 (환경: CLOUD)
- 저장소: `ehrud2235/foodrecommand`, 브랜치 `claude/determined-wozniak-dd1tfp`. 루트에 이전 프로젝트(음식 추천 `index.html`, 잠깐정거장 `temporary-stop/`)가 있고 LOOPLAND 관련 코드는 없었다. 새 프로젝트는 `loopland/`에 둔다(D-12).
- 실행 환경: Node 22.23.5, npm 10.9.9, Playwright·Chromium 있음, Docker CLI 29.9.3 있음(데몬은 꺼져 있음), 4코어, 메모리 15GB.
- 패키지 최신 버전 확인: Phaser 최신은 4.3.0이지만 설계대로 3.90.0, TypeScript 최신 7.0.2(네이티브)이지만 5.9.3 사용 예정(D-09).

만든 것
- `docs/source/DESIGN.md`, `docs/source/AI_INSTRUCTIONS.md`: 사용자가 준 원문 그대로.
- 구현 문서 11종: PRODUCT_BRIEF, EXPERIENCE_DESIGN, CONTENT_DESIGN, REQUIREMENTS, ARCHITECTURE, API_CONTRACT, DATA_MODEL, IMPLEMENTATION_PLAN, TEST_PLAN, DECISIONS, IMPLEMENTATION_LOG.

설계 검토에서 찾은 모호한 점과 처리
| 항목 | 내용 | 처리 |
| --- | --- | --- |
| 오브젝트 조작 행동이 없음 | 거울 돌리기, 장애물 제거, 순서대로 설치를 할 행동이 8가지 중에 없음 | D-01 USE 추가 (승인됨) |
| 실행기 위치 | "외부 실행 환경"과 "운영자가 미션 실행"이 함께 있음 | D-02 (승인됨) |
| 운영자 인증 | 방식 미정 | D-03 (승인됨) |
| 언어 | 미정 | D-04 (승인됨) |
| 세션 참가 API | 7-7 목록에 없음, 3-1은 "부여된 세션" | D-05 운영자 배정 |
| 실패 상태 | 7-3에 실패 상태 없음 | D-15 ABORTED + 사유 |
| 자원 주고받기 | 메시지는 정보만(7-5) | D-13 자원은 이동 불가, 협력 미션은 정보 공유 중심으로 설계 |
| M04의 협력 강제 | 혼자 모든 섬을 돌면 협력이 필요 없음 | 참가 자리별 허용 지역(CONTENT_DESIGN M04) |
| M05 창작 평가 | AI 임의 평가 금지 | 조건 충족은 결정론 계산, 창의성은 운영자 메모 |

테스트: 코드 없음(문서 단계).

사용자 승인 (2026-12-15): D-01 USE 추가, D-02 실행기 별도 모듈 + 대시보드 실행, D-03 운영자 키, D-04 한국어 + 영어 식별자. 모두 추천안 그대로.

### Phase 1. 핵심 엔진 (2026-12-15)

목표: 에이전트 하나가 인증하고, 운영자가 만든 세션에 들어가 현재 상태를 조회한다. → 달성.

만든 것
- 설정: `package.json`(정확한 버전 고정), `tsconfig.json`, `.gitignore`.
- shared: `errors.ts`(오류 코드·HTTP 상태), `rng.ts`(시드 난수), `types.ts`, `validate.ts`(Ajv 2020-12), `schemas/content/*`(3종), `schemas/api/*`(11종).
- content: `areas.json`(섬 3, 장소 13, 통로 3), `objects.json`(29종), `missions/m01~m05.json`(전체 정의). 오브젝트 행동 결과·자원·조합법은 Phase 2·4에서 채운다.
- server: `content/loader.ts`(스키마 + 참조 검사, 틀리면 시작 안 함), `data/store.ts`(SQLite 스키마, 요청 단위 트랜잭션), `log/events.ts`, `world/world.ts`, `mission/missions.ts`, `mission/mechanics/index.ts`(시드 변형 틀), `session/agents.ts`, `session/sessions.ts`, `game.ts`(모듈 묶음), `gateway/`(respond, auth, rateLimit, agentRouter), `ops/`(operatorKey, router), `config.ts`, `app.ts`, `index.ts`.
- test: `helpers.ts`, `unit/`(rng, auth, status, world, content, schemas) 24개, `api/phase1.test.ts` 11개.

구현한 인터페이스: registerAgent(`POST /api/ops/agents`), authenticateAgent(Bearer 토큰), joinSession(운영자 배정 → `POST /api/ops/sessions/:id/start`, D-05), getAgentStatus(상태 계산·기록), getWorldState(`GET /api/agent/world`), getAreaDetail(world 응답의 `location`·`area_map`).

테스트 결과 (환경: CLOUD, Node 22.23.5)
- `npm run typecheck`: 오류 0.
- `npm test`: 35개 중 35개 통과 (단위 24, API 11).
  - TC-01, TC-02, TC-03, TC-04, TC-05, TC-15, EX-01, EX-02 통과.
  - EX-03: 종료 세션 다시 시작·중단 409, 엔진의 `requireOpen`이 SESSION_CLOSED, mission 조회에 ABORTED 표시까지 확인. HTTP 행동 경로(POST action)의 SESSION_CLOSED는 행동 API가 생기는 Phase 2에서 확인한다.
  - 추가: 요청 빈도 제한 429, 깨진 JSON 400, 16KB 초과 413, history 쪽 나누기, 인원 범위·AGENT_BUSY·비활성 미션, world·mission 응답이 응답 스키마와 일치.
- 실행 확인 (CLOUD): `npm start`(포트 4399, 임시 DB) → 첫 실행에서 운영자 키 출력 → curl로 등록 → 세션 생성·시작 → world·mission 조회 → 토큰 없으면 401 → 스키마 파일 200. 서버를 끄고 같은 DB로 다시 켜니 운영자 키를 새로 만들지 않았고 세션(ACCEPTED, 시드 2026)과 에이전트가 그대로였다.

설계와 다르게 한 것·새로 정한 것: D-18(이벤트 id 정수), D-19(운영자용 오류 코드 7개), D-20(빈도 제한을 Phase 1로), D-21(기본 주소 127.0.0.1), D-22(조회는 거부 수를 바꾸지 않음), D-23(참가자 `{agent_id, role?}`), D-24(운영자 키 16자 이상). 모두 원문 설계를 바꾸지 않는 구현 선택이고, API_CONTRACT 초안을 그에 맞게 고쳤다.

고친 문제
- Ajv를 ESM default로 가져오면 타입이 맞지 않음 → `createRequire`로 불러오도록 변경.
- 메시지·제출 스키마의 `$ref`가 기준 id를 두 번 붙여 해석됨 → 상대 경로(`action.request#...`)로 수정. 단위 테스트가 잡았다.
- Node가 `node:sqlite` 실험 기능 경고를 출력 → npm 스크립트에 `--disable-warning=ExperimentalWarning`.

검증하지 않은 것
- 사용자 Windows PC(USER-WIN) 실행: 아직 안 함. Phase 6에서 실행 파일과 절차를 준다.
- Socket.IO는 설치만 했고 아직 쓰지 않음(Phase 3·5).
- 인벤토리 항목의 `name`(API_CONTRACT 예시)은 자원 정의(items.json)가 생기는 Phase 2에서 붙는다. Phase 1 인벤토리는 항상 비어 있다.
