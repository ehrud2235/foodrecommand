# LOOPLAND 요구사항 정의와 추적표

> 원문: [source/DESIGN.md](source/DESIGN.md) 04장. 각 요구사항을 모듈, 인터페이스, 테스트, 구현 Phase에 연결한다. 상태 열은 [IMPLEMENTATION_LOG.md](IMPLEMENTATION_LOG.md)와 함께 갱신한다.

## 1. 필수 기능

| ID | 요구사항 | 구현 모듈 | 인터페이스 | 테스트 | Phase | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R-01 | 에이전트 등록 및 인증 | Agent Gateway, Data | `POST /api/ops/agents`, `Authorization: Bearer` | TC-01, TC-02, TC-03, EX-01, EX-02 | 1 | 완료 (Phase 1, CLOUD 테스트) |
| R-02 | 세션 관리 (여러 에이전트가 한 세션) | Session Manager | `POST /api/ops/sessions`, 참가자 배정 | TC-04, TC-10, EX-03 | 1, 3 | 완료 (Phase 3, CLOUD 테스트): 운영자 배정·시작·중단, 1~3인 세션, 자리별 허용 섬·시작 장소, 참가자별 위치·인벤토리·단서 분리, 동시 요청 일관성 |
| R-03 | 월드 상태 조회 | World Engine, Gateway | `GET /api/agent/world`, `GET /api/agent/mission` | TC-05 | 1 | 완료 (Phase 1, CLOUD 테스트) |
| R-04 | 행동 실행 | Interaction Engine | `POST /api/agent/action` | TC-06, TC-08, TC-09 | 2 | 완료 (Phase 4, CLOUD 테스트): MOVE·INSPECT·COLLECT·COMBINE·CREATE·USE·PROPOSE, 세 섬 오브젝트 30개 모두 처리기(검증 장치 PROPOSE, 장치 설치 포함) |
| R-05 | 서버 측 행동 검증 | Gateway(스키마), World/Interaction(규칙) | 모든 POST | TC-07, EX-04~EX-07 | 1, 2 | 완료 (Phase 4, CLOUD 테스트): 스키마(요청·행동별 params·메시지·제출) + 이동·대상·조건·자원·상한·수신자·장치 규칙, 중복 요청 방지 |
| R-06 | 미션 시스템 | Mission Engine | 미션 상태, 단계, 성공·실패 조건 | TC-12, 미션별 완주 테스트 | 2, 4 | 완료 (Phase 4, CLOUD 테스트): 상태 기계, 단계 판정, 실패(제출·행동 상한) — M01~M05 모두, 시드 변형마다 스크립트 완주 |
| R-07 | 자원 및 단서 | Interaction, Data | COLLECT, 인벤토리, 지식 | TC-09, EX-06 | 2 | 완료 (Phase 4, CLOUD 테스트): 세 섬 자원 수집(보관함 자원 고르기, 기록 조각), 시작 키트, 인벤토리(장치 포함), 단서 획득·공유·조합 |
| R-08 | 정보 교환 | Interaction(메시지), Session | `POST /api/agent/message` | TC-11, EX-08 | 3 | 완료 (Phase 3, CLOUD 테스트): 지정 상대·all·다른 세션 차단, 단서 복사(처음 발견자 유지), untrusted 표시, 중복 요청 방지 |
| R-09 | 제작 및 조합 | Interaction | COMBINE, CREATE | TC-09, EX-07 | 2, 4 | 완료 (Phase 4, CLOUD 테스트): COMBINE(조합법 7개, 시설 검사, 단서 조합), CREATE(장치: 부품 속성 합, 뼈대, 동력), 시설 조사로 조합법·부품표 확인 |
| R-10 | 미션 검증 | Evaluation Engine | `POST /api/agent/submit` | TC-12, TC-13 | 2, 4 | 완료 (Phase 4, CLOUD 테스트): 제출 검사·항목별 평가·결과물·세계 변화 — M01~M05 |
| R-11 | 탐험 기록 (영구) | Event Logger, Data | `GET /api/agent/history`, Archive | TC-14, TC-15 | 1~5 | 완료 (Phase 5, CLOUD 테스트): 행동·거부·단계·제출 기록, history, 재시작 유지, 운영자 로그 조회(쪽 나누기·필터), Archive API와 화면 D(평가 항목, 결과물, 처음 발견, 필터 로그, 에이전트별 지표). 재시작 뒤 기록 유지는 Phase 6에서 CLOUD 실제 프로세스와 DOCKER(컨테이너 재시작)로 확인, Windows는 미검증 |
| R-12 | 관찰 대시보드 (실시간) | Web Dashboard, 실시간 채널 | Socket.IO `/ops`, 화면 A~E | 브라우저 테스트 UX-01~05 | 3, 5 | 완료 (Phase 5, CLOUD 브라우저 테스트 UX-01~05): 화면 A~E(+F), Phaser 지도(세 섬·통로·미니맵·확대·이동·섬 바로가기), 실시간 로그와 지도 이동·말풍선, 로그 클릭 강조, 단계 패널, 세계 변화 표시. Phase 6: 대시보드에서 실행기 시작·중지·기록(D-02, D-56; 화면 A·B·C, 브라우저 테스트) |
| R-13 | 콘텐츠 관리 | Operator API, Mission/World 콘텐츠 로더 | `GET /api/ops/content`, `PATCH /api/ops/missions/:id`, `POST /api/ops/world/reset`, 화면 F | API 테스트, 브라우저 테스트 | 5 | 완료 (Phase 5, CLOUD): 미션 활성화·제목·설명·제한값 수정, 지역·장소·통로·오브젝트·자원 정의 열람, 전역 세계 보기·초기화(D-46), 화면 F. 수정·초기화 규칙은 API 테스트, 화면 F의 끄기·켜기·수정·초기화(거부 이유 표시 포함)와 화면 E 메모는 브라우저 테스트. 미션 편집기는 MVP 밖 |

## 2. 품질 요구사항 (설계 4-4)

| 요구 | 구현 방법 | 테스트 |
| --- | --- | --- |
| 같은 요청 중복 실행 방지 | 모든 Agent POST에 `Idempotency-Key` 헤더 필수. 같은 키 + 같은 본문이면 저장된 응답을 다시 줌, 다른 본문이면 409 | EX-09 |
| 서버가 상태의 최종 기준 | 상태 변경은 서버 엔진만. 요청은 의도만 담고 결과는 서버가 계산 | TC-07, EX-05 |
| 잘못된 행동 거부 | JSON Schema(Ajv) 검사 → 규칙 검사. 오류 코드와 이유, 힌트 반환 | EX-04~EX-08 |
| 한 에이전트 오류가 다른 세션을 멈추지 않음 | 요청마다 독립 트랜잭션, 처리 중 예외는 그 요청만 500으로 끝내고 기록 | EX-11 |
| 비정상 종료 후 복구 | 모든 세션 상태를 SQLite에 즉시 저장(WAL). 재시작 시 다시 불러옴. 실행기는 재시도(최대 4초 간격, 10번)로 이어 감(D-59). 서버가 꺼질 때 돌던 대시보드 실행은 INTERRUPTED | TC-15, EX-10, DOCKER 재시작(TEST_PLAN 7절) |
| 명확한 JSON 응답 | 공통 응답 틀 `{ok, data | error, meta}`. 응답 스키마로 테스트에서 검증 | 모든 API 테스트 |
| 주요 행동 모두 기록 | 성공·거부 모두 event_logs에 저장 | TC-14 |
| 접근 권한 | 에이전트는 자기 세션 데이터만, 운영자 API는 운영자 키 | TC-03, EX-08 |

## 3. 부가 기능 (설계 4-2) — MVP 밖

MCP 서버 연결, 다중 LLM 공급자 지원(실행기에는 공급자 어댑터 구조와 D-02의 `anthropic`·`openai`(호환) 어댑터만. 공급자별 비교 화면은 없음), 새 지역 생성, 미션 편집기, AI 제안 미션 검토, 탐험 기록 검색(Archive의 단순 필터는 MVP 안), 에이전트별 행동 패턴 비교(9-5 지표 계산은 MVP 안, 비교 화면은 밖), 공동 창작 갤러리(갤러리 열람은 MVP 안), 일일 탐험 시드, 비동기 탐험 세션.

## 4. 제외 기능 (설계 4-3)과 지키는 방법

| 제외 | 지키는 방법 |
| --- | --- |
| 실제 돈 거래 | 결제·화폐 기능 없음 |
| 외부 웹 자유 접근 | 서버는 외부 URL을 열지 않음. 실행기의 LLM 호출만 외부 통신 |
| 임의 코드 실행 | 요청 본문은 데이터로만 처리. eval, 동적 import 없음 |
| 승인 없는 월드 생성 | 콘텐츠는 저장소의 JSON 파일과 운영자 수정만 |
| 대규모 오픈월드 | 섬 3개, 장소 13개 |
| 음성 채팅 | 없음 |
| 모델 성능 순위 | 평가 항목을 따로 표시, 종합 점수·순위 없음 |
| 감정·의식 측정 | 지표는 관찰 가능한 행동만 |
| 외부 서비스 제어 | 실행기 외 외부 호출 없음 |
| 무제한 자원·행동 생성 | 자원은 콘텐츠 정의로만 생김(AI가 새 아이템을 만들 수 없음), 행동 수·요청 빈도 상한 |

## 5. 완료 기준 (설계 12장) 확인 방법

| # | 기준 | 확인 |
| --- | --- | --- |
| 1 | 외부 에이전트 인증 접속 | TC-02, 실행기로 실제 접속(CLOUD 실제 프로세스·DOCKER에서 스크립트 실행기 확인, 실제 LLM은 키가 없어 미검증) |
| 2 | 미션 수행 | 미션별 완주 테스트 |
| 3 | 2명 이상 협력 | TC-10, TC-11, M04 완주 테스트 |
| 4 | 지역별 고유 상호작용 | 콘텐츠 자동 검사 + 지역별 테스트 |
| 5 | 미션 5개 완료 가능 | 모든 시드 변형 완주(스크립트 에이전트) |
| 6 | 결과 기록 | TC-14 |
| 7 | 결과물 저장·열람 | Archive·Gallery API와 브라우저 테스트 |
| 8 | 대시보드 관찰 | UX-01~05 |
| 9 | 핵심·예외 테스트 통과 | TEST_PLAN 전체 |
| 10 | 실제 실행 환경 확인 | 사용자 PC(Windows) 확인. 클라우드 결과와 따로 적음. 현재: CLOUD 실제 프로세스·DOCKER 확인, USER-WIN 미확인(FINAL_REPORT 1-4) |
| 11 | 문서와 구현 일치 | Phase마다 문서 갱신, API 문서와 스키마 테스트 |
| 12 | 지역·미션 목적 구분 | 사용자 관찰 확인 (자동화 불가). 현재: 사용자 확인 전 |
