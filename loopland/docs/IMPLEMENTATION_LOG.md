# LOOPLAND 구현 기록

## 현재 상태 (다음 세션은 여기부터 읽는다)

- 진행 Phase: **Phase 1 핵심 엔진 — 진행 중**
- 다음 할 일: IMPLEMENTATION_PLAN.md Phase 1 표의 파일을 만든다(패키지 설정 → shared → data → gateway → session/world → ops → 테스트).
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
