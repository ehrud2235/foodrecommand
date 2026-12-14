# LOOPLAND 구현 계획

> 원문: [source/DESIGN.md](source/DESIGN.md) 08장, 지침: [source/AI_INSTRUCTIONS.md](source/AI_INSTRUCTIONS.md) 3장. Phase마다 목표 확인 → 범위·파일 → 인터페이스 → 구현 → 단위 테스트 → 통합 테스트 → 실행 확인 → 문서 갱신 → 커밋 순서로 진행한다. Phase 하나 = 커밋 하나 이상. 진행 상황은 [IMPLEMENTATION_LOG.md](IMPLEMENTATION_LOG.md) 맨 위 "현재 상태"에 적는다.

## 중단과 재개 규칙

- 작업 중 토큰이나 세션이 끝날 것 같으면 지금 하던 단계에서 멈추고, 그때까지 된 것을 커밋·푸시하고 IMPLEMENTATION_LOG의 "현재 상태"에 다음 할 일을 적는다.
- 다음 세션은 IMPLEMENTATION_LOG "현재 상태" → 이 문서의 해당 Phase → 관련 설계 문서 순으로 읽고 이어 간다.
- 승인이 필요한 결정(DECISIONS.md의 "승인 대기")은 사용자 답을 받기 전까지 그 결정에 기대는 구현을 하지 않는다.

## Phase 0. 설계 검토 (지금)

- 저장소·환경 확인, 원문 보관(`docs/source/`), 구현 문서 11종 작성, 모호한 점과 위험 정리, 승인받을 결정 확정.
- 완료 조건: 문서 11종 커밋, 승인 대기 결정에 사용자 답.

## Phase 1. 핵심 엔진

| 항목 | 내용 |
| --- | --- |
| 목표 | 에이전트 하나가 인증하고, 운영자가 만든 세션에 들어가 현재 상태를 조회한다 |
| 파일 | package.json, tsconfig, shared/(타입, 오류 코드, schemas/api, schemas/content), content/areas.json·objects.json(골격)·missions/m01.json(골격), server/src/{index, app, config, gateway/*, ops/(agents, sessions 최소), session/, world/, data/, log/} |
| 인터페이스 | registerAgent, authenticateAgent, joinSession(운영자 배정), getAgentStatus, getWorldState, getAreaDetail |
| 단위 테스트 | 토큰 해시·검증, 스키마 검사, 장소 그래프 이웃·통로, 시드 난수 재현성, 상태 계산 |
| 통합 테스트 | TC-01, TC-02, TC-03, TC-04, TC-05, TC-15(재시작 후 유지), EX-01, EX-02, EX-03 |
| 실행 확인 | 서버 실행, curl로 등록 → 세션 → world 조회 |
| 커밋 | "LOOPLAND Phase 1: core engine (auth, sessions, world state)" |

## Phase 2. 첫 번째 탐험 시나리오 (M01 완성)

| 항목 | 내용 |
| --- | --- |
| 목표 | M01을 처음부터 끝까지 API로 풀 수 있다(시드 변형 3개 모두) |
| 파일 | interaction/(MOVE, INSPECT, COLLECT, COMBINE, USE*, PROPOSE), mission/(상태 기계, 단계 판정, mechanics/m01), evaluation/, gateway/(idempotency, rate limit), content/ 유리숲 전체, runner/(client, scripted 공급자 m01) |
| 테스트 | TC-06~TC-09, TC-12, TC-13, TC-14, EX-04~EX-07, EX-09, M01 시드별 완주(스크립트 에이전트) |
| 커밋 | "LOOPLAND Phase 2: Mission 01 playable end to end" |

\* USE는 D-01 승인 후. 승인되지 않으면 M01 해결 방식을 다시 설계한다.

## Phase 3. 멀티 에이전트 협력

| 항목 | 내용 |
| --- | --- |
| 목표 | 여러 에이전트가 한 세션에서 상태를 따로 갖고, 메시지와 단서를 주고받아 공동 미션을 끝낸다 |
| 파일 | session/(참가 자리, 자리별 허용 지역), interaction/message, mission/mechanics/m04, 이벤트 실시간 채널 기반, runner scripted m04 |
| 테스트 | TC-10, TC-11, EX-08, EX-11, EX-12(동시 행동), M04 2인·3인 완주 |
| 커밋 | "LOOPLAND Phase 3: multi-agent sessions and messaging (Mission 04)" |

## Phase 4. 콘텐츠 확장

| 항목 | 내용 |
| --- | --- |
| 목표 | M02, M03, M05와 기계항구·관측소 상호작용, 조합·제작, 발견 기록, 변형 조건, 세계 변화 |
| 파일 | content/ 항구·관측소, mechanics/m02·m03·m05, CREATE, 전역 세계 플래그, artifacts, runner scripted m02·m03·m05, test/content(밀도·풀림 검사) |
| 테스트 | 미션별 완주(모든 변형), 콘텐츠 품질 자동 검사(TEST_PLAN 4절), 세계 변화가 다음 세션에 반영 |
| 커밋 | 미션 단위로 나눠서 커밋 가능 |

## Phase 5. 관찰 대시보드

| 항목 | 내용 |
| --- | --- |
| 목표 | 화면 A~F, 실시간 관찰, 지도 확대·이동·미니맵, 로그와 지도 연결 |
| 파일 | web/ 전체, server/src/ops 나머지, realtime/, 픽셀 아트 디자인 시스템 |
| 테스트 | UX-01~05 브라우저 테스트(Playwright), Operator API 테스트 |
| 커밋 | "LOOPLAND Phase 5: operator dashboard and world observer" |

## Phase 6. 안정성과 실행 환경

| 항목 | 내용 |
| --- | --- |
| 목표 | 예외 처리 보강, 재시작·복구, 중복 요청, 보안 점검, Windows 실행, Docker 실행 검증, 외부 에이전트(LLM 실행기) 연동 |
| 파일 | runner providers(anthropic, openai), 실행기 대시보드 연동(D-02), windows-start.bat, Dockerfile, README |
| 테스트 | EX-10(연결 끊김·재시작), 부하(에이전트 10개 동시), 잘못된 JSON 응답 처리, Docker 빌드·실행(데몬을 켤 수 있으면), LLM 실행(키가 있으면) |
| 커밋 | "LOOPLAND Phase 6: resilience, Windows and Docker, LLM runner" |

## Phase 7. 품질 검증과 마무리

- 전체 테스트, 미션별 콘텐츠 검증, 화면 검토(스크린샷), 다중 에이전트 실행, 실제 환경(사용자 Windows PC) 확인 요청, 문서 최종 갱신, 최종 보고(지침 9장 항목).

## 위험과 대응 (설계 10장 + 구현 위험)

| 위험 | 대응 |
| --- | --- |
| 미션이 실제로 안 풀리는 시드 | 모든 변형을 스크립트 에이전트로 자동 완주 검사 |
| LLM 키가 없어 실제 AI 연동을 검증 못 함 | 스크립트 공급자로 API 경로는 검증, LLM 연동은 키를 받으면 검증하고 그 전까지 "미검증"으로 보고 |
| Docker 데몬이 개발 환경에 없음 | Phase 6에서 데몬 실행 시도. 안 되면 Dockerfile은 "미검증"으로 보고 |
| 사용자 PC(Windows) 검증은 AI가 못 함 | 실행 파일과 절차를 주고 사용자 확인 결과를 따로 기록 |
| 콘텐츠 양에 비해 Phase 5 화면 작업이 큼 | 지도는 섬 3개 고정 배치, 디자인 시스템(팔레트·외곽선)부터 만들고 재사용 |
| 토큰·세션 한도 | Phase 중간이라도 단위가 끝날 때마다 커밋, 재개 규칙 |
