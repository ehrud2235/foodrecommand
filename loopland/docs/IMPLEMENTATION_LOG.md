# LOOPLAND 구현 기록

## 현재 상태 (다음 세션은 여기부터 읽는다)

- 진행 Phase: **Phase 7 품질 검증과 마무리 — 완료**(커밋 "LOOPLAND Phase 7: final verification and report"). MVP 개발 단계는 끝났다. 최종 보고는 [FINAL_REPORT.md](FINAL_REPORT.md).
- 남은 확인 (사용자 쪽): ① Windows PC에서 `windows-start.bat` → 대시보드 → 실행기 실행(1차는 `store.ts` 누락으로 실패 → 고침, 2차 확인 대기. 결과를 TEST_PLAN 7절 USER-WIN으로 적는다), ② 실제 LLM 실행(키를 클라우드 환경의 환경변수 `ANTHROPIC_API_KEY`로 넣고 새 세션에서, 또는 사용자 PC에서), ③ Definition of Done 12번(지역·미션 목적이 구분되는지) 사람 확인.
- 다음 개발 제안: FINAL_REPORT 10절.
- 참고: 원문 설계와 지침은 `docs/source/`. CLOUD에서 Docker를 쓰려면 `dockerd`를 직접 띄우고 TEST_PLAN 7절의 빌드 방법(프록시 CA를 믿는 기반 이미지, `--network host`)을 쓴다.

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

### Phase 2. 첫 번째 탐험 시나리오 — M01 (2026-12-15)

목표: M01을 처음부터 끝까지 API로 풀 수 있다(시드 변형 3개 모두). → 달성.

만든 것
- content: `items.json`(자원 17종, M05 장치 속성 포함), `recipes.json`(조합법 7개), `clues.json`(단서 유형 20종), `objects.json`에 유리숲 오브젝트 12종의 결과 문장(`texts`). 스키마 3종 추가, 로더가 조합법·시설 참조를 검사.
- shared: `korean.ts`(받침에 맞는 조사), `schemas/api/action.params.schema.json`(행동별 params).
- server: `interaction/kit.ts`(행동 처리 상태, 자원·단서·오브젝트 조작), `interaction/actions.ts`(MOVE, INSPECT, COLLECT, COMBINE, USE, PROPOSE), `interaction/objects/forest.ts`(빛의 위상, 거울 배열, 수문, 물길), `mission/mechanics/m01.ts`(시드 변형, 단계 판정, 평가), `mission/progress.ts`(단계 진행), `evaluation/submit.ts`(제출·평가·결과물·세계 변화), `gateway/idempotency.ts`, `POST /api/agent/action`, `POST /api/agent/submit`.
- runner: `client.ts`(재시도 때 같은 Idempotency-Key), `providers/scripted/`(공용 동작 + M01 풀이), `cli.ts`(`npm run runner`, 토큰은 환경변수).
- test: `api/phase2.test.ts` 11개, `api/m01.test.ts` 7개, `unit/interaction.test.ts` 4개.

테스트 결과 (환경: CLOUD, Node 22.23.5)
- `npm run typecheck`: 오류 0. `npm test`: 57개 중 57개 통과(단위 28, API 29).
- 통과: TC-06, TC-07(이웃 아님·허용 안 된 섬), TC-08, TC-09, TC-12, TC-13, TC-14, EX-03(HTTP 행동 경로 SESSION_CLOSED), EX-04, EX-05, EX-06, EX-07, EX-09.
- M01 완주: 원인별 시드 2개씩(뿌리 6·11, 파편 3·4, 거울 1·2) 모두 통과. 행동 수 10~27.
- 추가: 행동 상한 도달 시 세션 중단, 연속 거부 5회 ERROR와 해제, 제안 상한, 세계 변화는 처음 한 번만 + 다음 세션에서 물빛 유리 수집.
- 실행 확인 (CLOUD): `npm start`(포트 4399, 임시 DB, 환경변수 운영자 키) → curl로 등록·세션(m01, 시드 6)·시작 → `npm run runner`가 27번 행동 후 제출 통과(COMPLETED), 거부 0, 재시도 0 → 운영자 API의 전역 플래그에 `forest.stream_restored`.

설계와 다르게 한 것·새로 정한 것: D-25(행동 수는 적용된 것만, 전원 소진 시 중단), D-26(문장은 콘텐츠, 판정 규칙은 코드 처리기), D-27(보이지 않는 오브젝트는 404), D-28(단계는 팀 기준, 통과하면 전 단계 완료), D-29(고친 뒤에도 증거를 얻을 수 있음), D-30(거부 응답도 같은 키로 재전송). 원문 설계를 바꾸는 것은 없다(D-26은 Phase 0 초안 DATA_MODEL의 표현을 고친 것).

고친 문제
- "(으)로", "은(는)" 같은 겹표기 → 조사 도우미로 받침에 맞게. 콘텐츠 문장 틀도 `{to:으로}` 형식 지원.
- 실행기 클라이언트 응답 타입이 unknown으로 잡혀 타입 오류 → 기본 any.

검증하지 않은 것·남은 것
- PATH_BLOCKED(닫힌 통로)를 HTTP로 확인할 미션이 아직 없다(통로가 닫힌 섬을 허용하는 미션이 없음). 단위 테스트로만 확인. Phase 4에서 M02 완료 전후 이동으로 확인한다.
- 항구·관측소 오브젝트의 행동 처리기와 CREATE는 Phase 4. 지금은 그 오브젝트를 조사하면 기본 설명만 나온다.
- 사용자 Windows PC(USER-WIN) 실행은 아직 안 함.

### Phase 3. 멀티 에이전트 협력 — M04 (2026-12-15)

목표: 여러 에이전트가 한 세션에서 상태를 따로 갖고, 메시지와 단서를 주고받아 공동 미션을 끝낸다. → 달성.

만든 것
- server: `interaction/message.ts`(`POST /api/agent/message`: 수신자 검사, 단서 사본, 처음 발견자 유지, 받는 쪽 협력 상태 갱신, 단계 판정), `interaction/clueRecipes.ts`(단서 조합), `interaction/objects/harbor.ts`·`observatory.ts`(M04 기록), `forest.ts`에 새김글·잔해 흔적·기념 명판, `mission/mechanics/m04.ts`(시드 변형, 단계, 평가, 결과물, 기념 명판 갱신), `realtime/opsChannel.ts`(Socket.IO `/ops`). 메커닉 연결점에 결과물·통과 뒤 전역 갱신을 더함. 받은함은 받는 사람 사본 id를 보여 줌.
- content: M04 기록 문장, 오브젝트 `bridge_memorial`(30번째), `clues.json`의 보정 시각 문장 틀.
- runner: `providers/scripted/m04.ts`(자기 섬 기록 → 모두에게 공유 → 장부·시계를 찾은 쪽이 보정 → 자리 1이 제출, 나머지는 세션 끝까지 대기), 섬 건너기 이동.
- test: `api/phase3.test.ts` 9개, `api/m04.test.ts` 7개, `api/realtime.test.ts` 4개, `unit/interaction.test.ts`에 단서 조합 1개.

테스트 결과 (환경: CLOUD, Node 22.23.5)
- `npm run typecheck`: 오류 0. `npm test`: 78개 중 78개 통과(단위 29, API 49).
- 통과: TC-10, TC-11, EX-08, EX-11, EX-12(남은 수지 1개를 셋이 동시에 → 1명 성공·2명 DEPLETED, 동시 행동 6개의 tick이 빠짐없이 1씩), 단서 공유·조합, M04 제출 평가(보정 안 한 시각, 순서, 원인, 증거 각각 반려), 협력 상태, 끝난 세션 메시지 거부, 실시간 채널(인증, 이벤트, 세션 방, 메시지·세계 변화).
- M04 완주: 원인 3가지 × 2인·3인 = 6개 모두 통과(테스트 안에서 에이전트들이 동시에 돎).
- 실행 확인 (CLOUD): `npm start`(포트 4399, 임시 DB, 환경변수 운영자 키) → curl로 에이전트 3개 등록, M04 세션(시드 21, 3인) 생성·시작 → `npm run runner`를 토큰마다 따로 3개 프로세스로 동시에 실행 → 모두 COMPLETED(행동 2+3+5, 거부 0, 재시도 0, 제출 1회). 운영자 API에서 단계 4개 완료, 참가자별 단서 7개, 전역 플래그 `world.bridge_memorial`과 재구성 기록 확인. 같은 서버에서 2인 세션(시드 22)도 COMPLETED(행동 6+5).
- 실행 확인 중 알게 된 것: `npm start`를 띄운 npm 프로세스만 종료하면 그 아래 node 서버가 남는다. 서버 프로세스 번호로 따로 종료했다(사용자 PC에서는 Ctrl+C가 둘 다 끝낸다).

설계와 다르게 한 것·새로 정한 것: D-31(메시지 규칙), D-32(단서 조합은 코드 규칙 + 콘텐츠 문장), D-33(M04 시각·순서·판정 규칙), D-34(기념 명판 오브젝트), D-35(실시간 채널 방 규칙, socket.io-client 추가). 원문 설계를 바꾸는 것은 없다.

고친 문제
- 단서를 나누는 메시지 뒤에 단계 판정을 하지 않아 "기록 교환" 단계가 다음 행동 때까지 완료되지 않았다(테스트가 잡음) → 단서를 담은 메시지 뒤에도 단계 판정.

검증하지 않은 것·남은 것
- 실시간 채널은 테스트용 클라이언트로만 확인했다. 대시보드 화면은 Phase 5.
- 메시지 본문 이스케이프는 대시보드 쪽 일(Phase 5에서 화면 테스트로 확인).
- 사용자 Windows PC(USER-WIN) 실행은 아직 안 함.

### Phase 4-1. M02 멈춰버린 항구 (2026-12-15)

만든 것
- server: `mission/mechanics/m02.ts`(설치 순서 변형, 제약 두 개, 단계 5개, 평가), `interaction/objects/harbor.ts`에 크레인(install·start, 튕겨 나옴), 정비 규칙, 부품 보관함(자원 고르기), 고철 더미, 작업대·용광로(조합법 안내), 케이블 리프트(전력 표시). COLLECT의 `params.item`(D-36).
- content: 항구 오브젝트 문장.
- runner: `providers/scripted/m02.ts`(제약 두 개로 순서 → 보관함 → 밤의 숲 나방 가루 → 모듈 3개 → 설치·가동 → 제출), `wait.ts`(제출하지 않는 자리의 대기, M04와 공용).
- test: `api/m02.test.ts` 11개(변형 검사, 순서 6가지 완주, 보관함, 시설 안내, 크레인 규칙, 평가와 세계 변화).

테스트 결과 (CLOUD): `npm run typecheck` 오류 0. `npm test` 89개 중 89개 통과.
실행 확인 (CLOUD): node로 서버를 직접 띄움(포트 4399, 임시 DB) → curl로 등록·M02 세션(시드 39) → `npm run runner` 행동 25, 거부 0, 재시도 0, COMPLETED, 전역 플래그 `harbor.power_restored` → 서버 프로세스 종료 확인.

설계와 다르게 한 것·새로 정한 것: D-36(COLLECT `item`), D-37(M02 판정 규칙). 원문 설계를 바꾸는 것은 없다.

검증하지 않은 것·남은 것
- PATH_BLOCKED는 여전히 HTTP로 닿지 않는다. 항구와 관측소를 함께 허용하는 자리가 없어서 이동 거부는 허용 섬 검사(AREA_NOT_ALLOWED)가 먼저 걸린다. 리프트 전력은 출구 정보와 조사 결과로만 보인다(CONTENT_DESIGN M02에 기록). 최종 보고의 남은 문제에 넣는다.
- 스크립트 기준선은 여럿이 배정되면 자리 1만 푼다. 실제 AI 여럿의 분업은 Phase 6 LLM 실행기에서 관찰.

### Phase 4-2. M03 사라진 별자리 (2026-12-15)

만든 것
- server: `mission/mechanics/m03.ts`(모양 6가지 변형, 기록 5개(오염 1), 천구의 판정, 단계 5개, 평가, 통과 뒤 전역 별자리 기록), `interaction/objects/observatory.ts`에 망원경(빈자리), 기록 캐비닛(조각 + 별 기록 단서, 빈 서랍), 관측 일지(렌즈가 깨진 해, M04 돌풍과 공용), 별자리 명판(별 개수 + 이전 발견), 천구의(PROPOSE 대상). 오브젝트 처리기에 `propose` 연결점, PROPOSE `target`(D-38). 전역 상태 `constellations`.
- content: 관측소 오브젝트 문장, 단서 유형 `star_record`(D-39).
- runner: `providers/scripted/m03.ts`(보관실 → 돔 → 회랑 한 바퀴로 모으고, 깨진 해를 뺀 합집합을 천구의로 확인한 뒤 제출).
- test: `api/m03.test.ts` 11개(변형 불변식 500 시드, 모양 6가지 완주, 캐비닛, 천구의 규칙·횟수·서버 판정 숨김, 다른 미션에서의 동작, 평가와 명판). 단위 테스트의 처리기 검사를 관측소까지 넓히고 PROPOSE 대상에 처리기가 있는지도 본다.

테스트 결과 (CLOUD): `npm run typecheck` 오류 0. `npm test` 100개 중 100개 통과. 변형 불변식은 따로 2000개 시드에서 확인(어긋남 0).
실행 확인 (CLOUD): node로 서버를 직접 띄움(포트 4399, 임시 DB) → 운영자 API로 3인 M03 세션(시드 41) → 실행기 3개 동시 실행: 자리 1 행동 11, 나머지 둘은 대기, 셋 다 COMPLETED, 거부 0, 재시도 0, 단계 5개 모두 완료, 전역 플래그 `observatory.constellation_restored`와 별자리 기록(왜가리자리, 참가자 3명). 경로를 줄인 뒤 1인 세션(시드 42) 행동 9로 COMPLETED, 명판에 앞 세션의 별자리가 나옴 → 서버 프로세스 종료 확인.

설계와 다르게 한 것·새로 정한 것: D-38(PROPOSE target과 피드백 형식), D-39(별 기록 단서), D-40(M03 판정 규칙). 원문 설계를 바꾸는 것은 없다.

검증하지 않은 것·남은 것
- 별계단 통로는 리프트와 같은 이유로 지금 미션 구성에서 건너는 미션이 없다(최종 보고의 남은 문제).
- 천구의 횟수는 대상 없는 제안과 같은 상한을 쓴다(미션 정의 `proposals_max` 4 = "천구의 가설 검증은 에이전트당 4회"). 동료에게 남기는 제안을 많이 쓰면 천구의 횟수가 줄어든다. 실제 AI가 이것 때문에 막히는지는 Phase 6에서 관찰.

### Phase 4-3. M05 새로운 장치 만들기 (2026-12-15)

만든 것
- server: `interaction/create.ts`(CREATE: 작업대 위치, 부품 검사, 뼈대, 성능 합산, 결과물 + 인벤토리 `device:<id>`), `mission/mechanics/m05.ts`(문제 3가지, 문제별 시작 키트, 성능·요구 조건 계산, 단계 5개, 평가, 통과 뒤 전역 장치 기록), `interaction/objects/harbor.ts`에 설치 현장 3곳(문제 현장 요구 조건, 설치·교체, 조사 = 시험, 앞선 장치 이름표)과 작업대 부품 속성표. 메커닉 준비 결과의 시작 자원(`inventory`), 미션 보기의 `content`, 결과물 연결점의 `existing`(장치에 평가를 붙임). USE `item`에 장치 id(D-42).
- content: 작업대·설치 현장 문장, 단서 유형 `device_test`.
- runner: `providers/scripted/m05.ts`(부품표·조합법을 조사로 읽고, 조건을 만족하는 설계를 전수 탐색해 가장 가벼운 것을 고른 뒤 모으기 → 조합 → CREATE → 설치 → 시험 → 제출).
- test: `api/m05.test.ts` 9개(30개 시드 × 물빛 유리 유무에서 설계 존재와 서버·풀이 계산 일치, 앞 6개 시드는 설계 5가지 이상; 문제 3가지 완주; 시작 키트와 부품표; CREATE 규칙; 설치·시험·교체; 다른 미션; 평가와 이후 세션의 이름표). 처리기 검사의 예외(설치 현장 3곳)를 없앰 → 오브젝트 30개 모두 처리기.

테스트 결과 (CLOUD): `npm run typecheck` 오류 0. `npm test` 109개 중 109개 통과. 설계 수는 따로 300개 시드 × 2에서 셈(풀 수 없는 경우 0).
실행 확인 (CLOUD): node로 서버를 직접 띄움(포트 4399, 임시 DB) → 2인 M05 세션(시드 2, 연락선 윈치): 자리 1 행동 21, 자리 2 대기, 둘 다 COMPLETED → 1인 세션(시드 3, 등대): 행동 18, COMPLETED. 모두 거부 0, 재시도 0. 전역 플래그 `harbor.device_installed`와 장치 기록 2개 → 서버 프로세스 종료 확인.

설계와 다르게 한 것·새로 정한 것: D-41(CREATE 규칙), D-42(USE `item` 형식 넓힘, 교체 규칙), D-43(시험 기록 단서, 문제별 시작 키트: CONTENT_DESIGN 예시 키트만으로는 배수·윈치 설계가 없어서), D-44(M05 판정, 장치 결과물에 평가를 붙임, DATA_MODEL 결과물 종류를 실제 구현대로). 원문 설계를 바꾸는 것은 없다.
그 밖에: M03 평가에 넣었던 "정보 교환" 항목이 공통 항목과 겹쳐 뺐다(커밋 "drop duplicate exchange criterion from M03").

검증하지 않은 것·남은 것
- 장치의 창의성·설계 기록 내용의 질은 자동 판정하지 않는다(설계 6-2 G). 운영자 메모는 Phase 5 갤러리 화면에서.
- 스크립트는 가장 가벼운 설계만 고른다. 실제 AI가 어떤 설계를 고르는지는 Phase 6 LLM 실행기에서 관찰.

### Phase 4-4. 콘텐츠 품질 자동 검사와 Phase 4 마무리 (2026-12-15)

만든 것
- test: `content/quality.test.ts` 31개 — 밀도(지역 3, 미션 5, 단계 3 이상, 오브젝트 30, 조합 가능한 유형 12 이상, 미션 구조 5가지), 오브젝트 겹침, 미션 변형 종류마다 완주(24 실행, 한 서버에서 이어서), 행동 종류·방문 장소·행동 분포 차이·수집 보상 조합, 세계 변화 다섯 가지가 다음 세션을 바꾸는지. 측정값은 테스트 출력의 진단 줄로 남는다.
- `package.json`: `npm run test:content`, `npm test`에 콘텐츠 품질 검사 포함.
- docs: TEST_PLAN 1·4절(D-45), REQUIREMENTS 상태.

테스트 결과 (CLOUD): `npm run typecheck` 오류 0. `npm test` 140개 중 140개 통과(약 8초).
측정값 (CLOUD): 행동 종류 M01 3~5, M02 5, M03 4, M04 3, M05 6. 방문 장소 4~5곳. 미션 간 행동 분포 차이 0.46~0.94.

Phase 4 정리
- 목표(IMPLEMENTATION_PLAN): M02·M03·M05와 항구·관측소 상호작용, 조합·제작, 발견 기록, 변형 조건, 세계 변화 → 모두 구현하고 CLOUD에서 테스트·실서버 실행으로 확인.
- 설계와 다르게 한 것·새로 정한 것: D-36~D-45. 원문 설계(docs/source)를 바꾼 것은 없다.
- 남은 문제(최종 보고에 넣음): 케이블 리프트·별계단 통로는 지금 미션 구성에서 건너는 미션이 없다(PATH_BLOCKED는 HTTP로 닿지 않고 단위 테스트로만 확인). 스크립트 기준선은 여럿이 배정되면 자리 1만 푼다(M04 제외). 장치·설계 기록의 질은 자동 판정하지 않는다.

### Phase 5. 관찰 대시보드 (2026-12-15)

목표: 운영자가 브라우저에서 세계·에이전트·미션 진행을 실시간으로 보고(화면 A~E), 콘텐츠를 관리한다(화면 F). → 달성.

5-1 운영자 API (커밋 "LOOPLAND Phase 5: operator API for the dashboard")
- server: `ops/views.ts`(개요, 콘텐츠, 로그 쪽 나누기·필터, 세션 결과물·처음 발견, 기록, 갤러리·메모, 9-5 지표, 세계 초기화), `ops/router.ts`에 overview·content·archive·gallery·metrics·events·world/reset, 세션 상세에 결과물·처음 발견, `app.ts`에 대시보드 정적 파일과 보안 헤더.
- shared: 스키마 5종(ops.events.query, ops.gallery.query, ops.gallery.patch, ops.metrics.query, ops.world.reset).
- test: `api/phase5.test.ts` 11개.

5-2~5-4 대시보드 (이번 커밋)
- web: Vite + React 19 + Phaser 3.90(`web/`). 디자인 시스템(`ui/theme.css`: 홈을 판 픽셀 패널, 버튼, 배지, 표; `ui/pixelfont.ts`: 5×7 픽셀 글꼴; `ui/kit.tsx`: 공통 부품), 그림(`art/`: 팔레트, 12×12 스프라이트 34개 = 오브젝트 30·장치·역할 3). 화면 A 대시보드(+탐험 만들기), B 세계 관찰, C 에이전트, D 미션 기록, E 발견 갤러리, F 콘텐츠, 로그인.
- 화면 B: `observer/mapArt.ts`(세 섬·바위 밑면·지역별 바닥·길·장소 타일·통로를 1/3 해상도로 그림), `observer/WorldScene.ts`(Phaser 장면: 확대·이동·미니맵, 오브젝트, 에이전트 스프라이트와 이동, 강조, 말풍선, 따라가기, 세계 변화 표시), `observer/ObserverMap.tsx`, `pages/Observer.tsx`(세션 방 구독, 실시간 로그, 단계, 빛의 위상, 오브젝트 패널, 이전 기록).
- server: overview 미션에 `min_agents`·`max_agents`.
- test: `e2e/ux.test.ts` 7개(UX-01~05, 화면 A·C·D·E·F, R-13 화면 F·E 버튼 흐름).
- package.json: react·react-dom 19.3.1, phaser 3.90.0, vite 8.4.3, @vitejs/plugin-react 6.3.1, @types/react 19.3.4, @types/react-dom 19.3.0. 스크립트 `dev:web`, `build:web`, `test:e2e`, `test:all`, `typecheck`가 화면 코드도 검사.

테스트 결과 (환경: CLOUD, Node 22.23.5, Playwright 1.63.0 + 헤드리스 Chromium)
- `npm run typecheck`: 오류 0(서버·화면).
- `npm test`: 151개 중 151개 통과(phase5 API 11개 포함).
- `npm run build:web`: 성공(스크립트 약 1.55MB, gzip 428KB. 대부분 Phaser).
- `npm run test:e2e`: 7개 중 7개 통과. UX-02 행동 → 로그·지도 갱신 33~81ms(네 번 실행).
- 실행 확인 (CLOUD): node로 서버를 직접 띄움(포트 4398, 임시 DB, 환경변수 운영자 키) → `/`가 대시보드 HTML과 CSP·nosniff·X-Frame-Options 헤더로 200 → 브라우저로 세계 관찰을 연 채 M04 3인 세션(시드 21, 22)을 실행기 프로세스 3개(`npm run runner`와 같은 `runner/src/cli.ts`)로 풂 → 로그 35줄, 단계 4개 완료, COMPLETED, 페이지 오류 0, 로그가 맨 아래를 따라감 → 서버 프로세스 종료 확인.
- 스크린샷 검토(CLOUD, 개발 중 직접 봄): 대시보드, 세계 관찰(전체·유리숲 확대·3인 진행), 기록 상세, 갤러리, 콘텐츠.

설계와 다르게 한 것·새로 정한 것: D-46(초기화 확인과 진행 중 거부), D-47(오늘 발견 수), D-48(9-5 지표 정의), D-49(대시보드 빌드·배포, 해시 주소, CSP), D-50(운영자 키는 sessionStorage), D-51(에이전트 텍스트는 글자로만), D-52(코드로 그리는 그림과 세계 변화 표시), D-53(브라우저 테스트는 data-* 상태 보고), D-54(e2e는 따로, Playwright는 의존성 밖), D-55(React 타입, overview 인원). 원문 설계를 바꾸는 것은 없다.

고친 문제
- M01에서 수문만 열었는데 지도에 물이 끝까지 흐름 → 세션 물길 상태로 흐름·일부·없음 구분.
- 빠르게 이벤트가 오면 로그가 맨 아래를 놓침(코드가 내린 스크롤을 사람이 올린 것으로 착각) → 코드 스크롤 표시를 두고 무시. UX-05가 확인.
- 세션 고르기 목록의 상태가 늦게 바뀜 → `session_update`로 목록도 갱신.
- 갤러리 카드에 내부 id(mast_strike, 자원 id)가 그대로 보임 → 콘텐츠의 오브젝트·자원 이름과 문장으로 바꿈.
- 단계 배지 ON/OFF가 뜻이 흐림 → DONE·NOW·LOCKED. 에이전트 상태·세션 줄이 로그를 가림 → 흐리게.

검증하지 않은 것·남은 것
- 사용자 Windows PC(USER-WIN)에서 대시보드를 연 결과는 없다(Phase 6 실행 파일과 함께).
- 대시보드에서 실행기 시작·중지(D-02)는 Phase 6. 지금은 실행기를 명령으로 띄운다.
- 화면 디자인의 좋고 나쁨은 자동 판정하지 않는다. 스크린샷은 `test-results/ux-*.png`(커밋하지 않음)에 남는다.
- 에이전트 상태가 세션 완료 직후 다음 요청 전까지 COLLABORATING으로 남을 수 있다(상태는 요청 때 계산, DATA_MODEL 3절). 최종 보고에 넣는다.
- 케이블 리프트·별계단 통로는 지도에서 불이 켜지는 것까지 보이지만, 지금 미션 구성에서 건너는 미션은 없다(Phase 4 남은 문제 그대로).

### Phase 6. 안정성과 실행 환경 (2026-12-15)

목표: 예외·복구 보강, 중복 요청, 보안 점검, LLM 실행기, 대시보드에서 실행기 실행, Windows 실행, Docker 실행 검증. → 달성. 실제 LLM 실행과 Windows 실행은 미검증.

6-1 복구와 부하 (커밋 "LOOPLAND Phase 6 (1/4): restart recovery and load tests")
- runner: `client.ts` 지수 백오프에 최대 대기(기본 4초, D-59).
- test: `api/phase6.test.ts` 3개(EX-10 서버 재시작, 응답을 잃은 요청 재전송, 에이전트 10명 부하).

6-2 LLM 실행기 (커밋 "LOOPLAND Phase 6 (2/4): LLM runner with Anthropic and OpenAI-compatible providers")
- runner: `providers/llm/`(types, anthropic: 공식 SDK, openai: fetch, step: 차례 JSON 스키마, prompt: 시스템 프롬프트와 관찰 글, loop: 차례 반복·예산·통계·client_meta). `cli.ts`를 공급자·모델·effort·예산·재시도·`--json` 옵션으로 다시 씀. D-58.
- package.json: `@anthropic-ai/sdk` 1.21.0.
- test: `unit/llm.test.ts`(차례 JSON 읽기), `api/llm.test.ts` 5개(가짜 모델로 M01 완주와 잘못된 답 고치기, 엉터리 모델 호출 예산, 토큰 예산, API 오류, 거부된 행동 뒤 finish, Anthropic·OpenAI 어댑터 요청 모양).

6-3 대시보드 실행 (커밋 "LOOPLAND Phase 6 (3/4): dashboard runner control")
- server: `ops/runs.ts`(RunManager: 공급자 목록, 시작·중지·조회, 토큰 새로 발급, 자식 환경 허용 목록, 출력 모으기, 끝 처리, 재시작 때 INTERRUPTED), `ops/router.ts`에 `/runs`, `app.ts`가 RunManager를 만들고 서버를 끌 때 실행기를 멈춤. 오류 코드 `PROVIDER_UNAVAILABLE`, `RUN_ACTIVE`. 스키마 `ops.run.create`, `ops.runs.query`. D-56, D-57.
- web: `pages/Runs.tsx`(실행 대화상자, 화면 B 실행기 패널, 화면 C 실행기 기록), 화면 A 세션 줄의 "실행", `api.ts`에 DELETE, 배지 색, `Modal`을 body에 붙임.
- test: `api/runs.test.ts` 4개, `e2e/ux.test.ts`에 실행기 화면 1개.

6-4 Windows·Docker·문서 (이번 커밋)
- `windows-start.bat`(+ `.gitattributes`로 CRLF), `Dockerfile`, `.dockerignore`. D-60(D-09의 "배포는 tsc 빌드"를 tsx 실행으로 바꿈).
- 문서: DECISIONS D-56~D-60, API_CONTRACT 실행기 절과 오류 코드, ARCHITECTURE 실행기·버전·폴더·보안, TEST_PLAN 3·5·6·7절 결과, REQUIREMENTS, README(Windows, Docker, 실행기 공급자와 옵션).

테스트 결과 (환경: CLOUD, Node 22.23.5)
- `npm run typecheck`: 오류 0.
- `npm test`: 165개 중 165개 통과.
- `npm run build:web` 성공, `npm run test:e2e`: 8개 중 8개 통과(Playwright 1.63.0 + 헤드리스 Chromium).
- EX-10: 재시작 808ms, 실행기 재시도 4번 뒤 완주, 적용 중복 없음. 부하: 10명·5세션, 요청 225개 모두 200, p50 16ms, p95 35ms, 최대 102ms.
- 보안 점검: `npm audit` 취약점 0. 추적 파일에서 키·토큰 모양 문자열 검색 0건. 실행 응답에 토큰 없음(테스트), 실행기 자식 환경에 운영자 키 없음(허용 목록), 이전 토큰 401(테스트).

실제 실행 확인
- DOCKER (CLOUD 안 Docker 29.9.3): 빌드 성공(735MB). 컨테이너 실행 → `/` 200, healthy, `node` 사용자. 호스트 CLI 실행기가 M01을 푸는 도중 컨테이너 재시작 → 재시도 3번 뒤 완주. 컨테이너 안 대시보드 실행 → FINISHED. 다시 재시작해도 세션·실행 기록 유지. `docker stop` 247ms, 종료 코드 0. 이 환경은 TLS 프록시 때문에 프록시 CA를 믿는 기반 이미지(`NODE_IMAGE`)와 `--network host`로 빌드했다. 공식 이미지 그대로 일반 네트워크에서 빌드하는 경로는 확인하지 못했다.
- CLOUD 실제 프로세스: `npm start`(키 없이) → 운영자 키 생성·출력·사용, Ctrl+C(프로세스 그룹 SIGINT)로 종료 → 다시 실행하면 저장된 키 확인 안내, 같은 키 200, 틀린 키 401.

설계와 다르게 한 것·새로 정한 것: D-56(대시보드 실행: 토큰 새로 발급, 자식 환경 허용 목록, INTERRUPTED, 버튼 위치), D-57(공급자 키는 서버 환경변수만, 오류 코드 둘), D-58(LLM 차례 JSON 형식, 예산, Anthropic 설정), D-59(재연결), D-60(Windows·Docker, 실행도 tsx). 원문 설계를 바꾸는 것은 없다. D-02 "영향 모듈: 화면 C"는 시작 버튼을 화면 A·B에, 기록을 화면 C에 두는 것으로 구현했다(실행이 세션 단위라서).

고친 문제
- 화면 B 패널 안에서 연 대화상자가 패널 clip-path에 잘려 지도 캔버스가 클릭을 가로챔 → `Modal`을 `document.body`에 portal로 붙임. 브라우저 테스트로 찾음.
- 서버 오류 표 문서가 검증 실패 코드를 `VALIDATION_FAILED`로 적고 있었음 → 실제 코드 `INVALID_REQUEST`로 고침.
- Anthropic SDK 1.x가 키를 `Authorization: Bearer`로 보냄 → 어댑터 시험이 두 헤더를 모두 받게 고침.

검증하지 않은 것·남은 것
- 실제 LLM 공급자 실행(키 없음). LLM 경로는 가짜 모델·가짜 HTTP 서버로만 확인.
- USER-WIN: `windows-start.bat`을 Windows에서 실행해 보지 못함. 사용자 확인이 필요하다.
- 공식 `node:22-slim` 그대로 프록시 없는 네트워크에서 Docker 빌드(이 환경에서는 프록시 때문에 확인 불가).
- 대시보드 실행기는 서버 프로세스의 자식이라 서버가 꺼지면 함께 멈춘다(재시작 뒤 INTERRUPTED로 표시, 다시 "실행"해야 함).
- 지난 Phase의 남은 문제(케이블 리프트·별계단을 건너는 미션 없음, 에이전트 상태가 완료 직후 COLLABORATING으로 남을 수 있음)는 그대로.

### Phase 7. 품질 검증과 마무리 (2026-12-15)

목표: 전체 테스트, 미션별 콘텐츠 검증, 화면 검토, 다중 에이전트 실행, 실제 환경 확인, 문서 최종 갱신, 최종 보고. → 자동으로 할 수 있는 것은 달성. USER-WIN과 실제 LLM은 미검증.

한 것
- `npm run test:all`(CLOUD): 빌드 성공, `npm test` 165/165(단위 31, API 103, 콘텐츠 31), 브라우저 8/8(UX-02 39~74ms). 타입 검사 오류 0.
- 실제 실행(CLOUD): `npm start`로 띄운 서버(임시 DB, 포트 14302)에 브라우저로 로그인 → 에이전트 10명, 다섯 미션 세션(M01·M02 1인, M03·M04 3인, M05 2인, 시드 61~65)을 만들고 화면 B의 "실행" 버튼으로 실행기를 차례로 띄움(모두 동시에 돎) → 다섯 실행 FINISHED, 세션 모두 COMPLETED, 실행마다 0.7~2.0초, 지표: 요청 89, 거부 0, 메시지 4, 공유 단서 7, 결과물 5 모두 통과, 전역 플래그 5개, 브라우저 오류 0. 서버는 SIGINT로 종료.
- 화면 검토(스크린샷 직접 봄): 대시보드(연대기 5줄, 최근 발견), 세계 관찰 다섯 미션 완료 화면(실행기 패널, 단계 모두 DONE, 지도에 물길·별계단·등대 빛), 에이전트와 실행기 기록, 기록 상세, 갤러리(다섯 종류 카드), 콘텐츠.
- 실제 LLM: Anthropic 키는 이 클라우드 환경의 네트워크 비밀값으로 저장할 수 없다(환경 설정의 환경변수로만 가능). 키가 없어 실행하지 않았다.
- 문서: FINAL_REPORT.md(지침 9장), API_CONTRACT 실행 로그 보존 설명을 실제 동작(최근 20개 실행은 끝난 뒤에도 로그 보임)에 맞춤, TEST_PLAN·REQUIREMENTS·README 갱신.

찾은 것
- 다인 M03·M05에서 스크립트 실행기는 자리 1만 행동한다(자리 2·3은 행동 0). 이미 알려진 기준선의 한계로 최종 보고 7절에 적었다.
- 갤러리의 장치 설계 문장에 `lighthouse_lamp` 같은 id가 보이는 것은 스크립트 에이전트가 쓴 글이다(화면은 에이전트 글을 그대로 보여 줌).

검증하지 않은 것: USER-WIN, 실제 LLM 공급자, 공식 기반 이미지로 일반 네트워크 Docker 빌드, Definition of Done 12번(사람 관찰).

### Phase 7 뒤: USER-WIN 1차 확인과 수정 (2026-12-15)

- 사용자 Windows PC(Node 26.13.1, 브랜치 ZIP)에서 `windows-start.bat`이 `npm start`에서 `ERR_MODULE_NOT_FOUND server/src/data/store.ts`로 실패.
- 원인: `.gitignore`의 `data`가 소스 폴더 `server/src/data/`까지 빼서 저장소 저장 계층 파일이 커밋된 적이 없었다. CLOUD 확인(테스트·실제 프로세스·Docker)은 모두 그 파일이 있는 작업 폴더에서 돌아 놓쳤다. 이전 보고의 "CLOUD 실제 실행 확인"은 작업 폴더 기준이었고, 저장소에서 받은 사본 기준은 아니었다.
- 수정: ignore 규칙을 최상위 폴더로 고정, `store.ts` 추가, 재발 방지 테스트 `test/unit/repo.test.ts`(옛 규칙에서 실패, 새 규칙에서 통과, git이 아닌 사본에서는 건너뜀을 확인).
- 확인 방법을 바꿈: 이제 푸시된 브랜치를 `git archive`로 새 폴더(공백·괄호 포함 경로)에 풀어 `npm ci`부터 다시 확인한다. 결과: 타입 검사 0, `npm test` 165/165, 빌드, 기본 설정 `npm start`, 대시보드 스크립트 실행 완주, 브라우저 8/8 (CLOUD). `npm test`는 이 테스트를 더해 166개.

