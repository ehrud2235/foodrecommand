# LOOPLAND 최종 보고 (MVP, 2026-12-15)

> 지침 9장 형식. 기준은 원문 설계 [source/DESIGN.md](source/DESIGN.md) 12장 Definition of Done. 모든 결과에 환경을 붙인다: CLOUD(클라우드 리눅스 컨테이너), DOCKER(CLOUD 안의 Docker), USER-WIN(사용자 Windows PC), LLM(실제 모델 공급자).

## 0. 한눈에

- 미션 다섯 개가 모두 API로 끝까지 풀리고(모든 시드 변형), 2~3명이 한 세션에서 메시지로 협력하며, 운영자는 브라우저 대시보드에서 픽셀 아트 지도로 실시간 관찰하고 대시보드에서 실행기를 띄운다. — CLOUD·DOCKER에서 확인.
- Definition of Done 12개 중 10개는 CLOUD에서 확인했다. 2개는 사용자 확인이 필요하다: 10번(실제 실행 환경)의 Windows PC 부분, 12번(사람이 보았을 때 지역·미션의 목적이 구분되는가).
- 검증하지 못한 것: Windows PC 실행, 실제 LLM 공급자 실행(키 없음), 프록시 없는 일반 네트워크에서 공식 기반 이미지로 Docker 빌드.

## 1. 구현 완료된 요구사항

### 1-1. 필수 기능 (설계 4-1)

| ID | 요구 | 결과 | 환경·근거 |
| --- | --- | --- | --- |
| R-01 | 에이전트 등록·인증 | 완료. 토큰 `lpa_` + 해시 저장, 재발급·비활성화 | CLOUD, `test/api/phase1`, `test/unit/auth` |
| R-02 | 세션 관리 | 완료. 운영자 배정, 1~3인, 자리별 허용 섬·시작 장소 | CLOUD, phase3·m04 테스트 |
| R-03 | 월드 상태 조회 | 완료. `GET /api/agent/world`, `/mission` | CLOUD |
| R-04 | 행동 실행 | 완료. MOVE·INSPECT·COLLECT·COMBINE·CREATE·USE·PROPOSE(+ MESSAGE), 오브젝트 30개 모두 처리기 | CLOUD |
| R-05 | 서버 측 검증 | 완료. JSON Schema(요청·행동별 params·메시지·제출) + 규칙 검사, 중복 요청 방지 | CLOUD, EX-04~09 |
| R-06 | 미션 시스템 | 완료. 상태 기계, 단계 판정, 실패 조건, 미션별 메커닉 5개 | CLOUD, 변형별 완주 |
| R-07 | 자원·단서 | 완료. 자원 17종, 단서 유형 22종, 시작 키트, 단서 조합 | CLOUD |
| R-08 | 정보 교환 | 완료. 지정 상대·전체, 단서 사본(처음 발견자 유지), `untrusted` 표시 | CLOUD |
| R-09 | 제작·조합 | 완료. 조합법 7개(시설 검사), 단서 조합, 장치 CREATE | CLOUD |
| R-10 | 미션 검증 | 완료. 항목별 결정론 평가, 결과물, 세계 변화 | CLOUD |
| R-11 | 탐험 기록 | 완료. 모든 행동·거부·단계·제출 기록, history, Archive. 재시작 뒤 유지 | CLOUD, DOCKER |
| R-12 | 관찰 대시보드 | 완료. 화면 A~F, Phaser 지도, 실시간 로그·이동·말풍선, 세계 변화 표시, 실행기 시작·중지 | CLOUD 브라우저(Playwright) |
| R-13 | 콘텐츠 관리 | 완료. 미션 켜기·끄기·수정, 정의 열람, 전역 세계 초기화(화면 F) | CLOUD 브라우저 |

### 1-2. 품질 요구 (설계 4-4)

중복 실행 방지(Idempotency-Key, EX-09), 서버가 최종 기준, 잘못된 행동 거부, 한 에이전트 오류 격리(EX-11), 비정상 종료 뒤 복구(EX-10, DOCKER 재시작), 명확한 JSON 응답 틀, 주요 행동 기록, 접근 권한(에이전트는 자기 세션만, 운영자 키) — 모두 CLOUD 테스트로 확인.

### 1-3. 콘텐츠 밀도 (설계 3-3)

| 기준 | 실제 |
| --- | --- |
| 테마가 다른 지역 3개 | 유리숲, 기계항구, 침묵의 관측소(장소 13, 통로 3) |
| 완성된 미션 5개 | M01 사라진 물길, M02 멈춰버린 항구, M03 사라진 별자리, M04 서로 다른 기록(2~3인), M05 새로운 장치 만들기 |
| 미션별 3단계 이상 | 4·5·5·4·5단계 |
| 오브젝트 20개 이상 | 30개(겹침 자동 검사) |
| 조합 가능한 자원·단서 유형 12개 이상 | 자원 17 + 단서 유형 22 |
| 행동을 다르게 유도하는 구조 5종 | 원인 추적, 순서 추론, 가설 검증, 정보 비대칭 협력, 제약 설계(행동 분포 차이 자동 검사) |
| 발견 기록 시스템 | Archive(화면 D), Gallery(화면 E) |
| 지역별 시각적 특징 | 지역별 바닥 무늬·소품·색, 코드로 그린 스프라이트 34개 |

### 1-4. Definition of Done (설계 12장)

| # | 기준 | 상태 | 근거 |
| --- | --- | --- | --- |
| 1 | 외부 에이전트 인증 접속 | 충족 (CLOUD·DOCKER, 스크립트 실행기) | 별도 프로세스 실행기가 HTTP로 접속. 실제 LLM 접속은 미검증 |
| 2 | 미션 수행 | 충족 | 모든 미션·변형 완주 |
| 3 | 2명 이상 협력 | 충족 | M04 2·3인: 자리마다 다른 섬만 갈 수 있고 메시지로 기록을 합쳐야 풀림 |
| 4 | 지역별 고유 상호작용 | 충족 | 콘텐츠 품질 테스트(겹침, 행동 분포) |
| 5 | 다섯 미션 완료 가능 | 충족 | 변형 종류마다 완주(24실행), 시드 2000개 불변식(M03) |
| 6 | 결과가 서버에 기록 | 충족 | event_logs, 재시작 유지 |
| 7 | 결과물 저장·재확인 | 충족 | Gallery·Archive API와 화면 |
| 8 | 별도 대시보드 관찰 | 충족 (CLOUD 브라우저) | UX-01~05 |
| 9 | 핵심·예외 테스트 통과 | 충족 (CLOUD) | 165 + 브라우저 8 |
| 10 | 실제 실행 환경 확인 | **부분** | CLOUD 실제 프로세스·DOCKER 확인. USER-WIN 1차는 파일 누락으로 실패 → 고침, 2차 대기(5절) |
| 11 | 설계 문서와 구현 일치 | 충족 | 달라진 것은 DECISIONS D-01~D-60에 기록, API 문서의 오류 코드 표를 테스트가 대조 |
| 12 | 사람이 보았을 때 목적 구분 | **사용자 확인 필요** | 자동 판정 불가. 스크린샷은 `npm run test:e2e` 뒤 `test-results/` |

## 2. 구현되지 않은 요구사항

- 설계 4-2 부가 기능은 MVP 범위 밖이라 만들지 않았다: MCP 서버 연결, 새 지역 생성, 미션 편집기(수정은 제목·설명·제한값만), AI 제안 미션 검토, 탐험 기록 검색(Archive는 단순 필터만), 에이전트별 행동 패턴 비교 화면(9-5 지표 계산은 있음), 공동 창작 갤러리(열람·메모만), 일일 탐험 시드, 비동기 탐험 세션.
- 다중 LLM 공급자는 D-02대로 `anthropic`, `openai`(호환) 두 어댑터만 있다. 공급자별 비교 화면은 없다.
- 설계 3-4의 "매일 또는 일정 주기마다 새로운 조건의 미션"은 시드 기반 변형(운영자가 시드를 고름)까지만 있다. 자동 일일 시드는 부가 기능이라 없다.
- 설계 4-3 제외 기능은 모두 들어가지 않았다(REQUIREMENTS 4절의 지키는 방법).

## 3. 설계와 다르게 구현된 부분

전체 목록과 이유·영향·테스트는 [DECISIONS.md](DECISIONS.md). 원문 설계를 바꾼 것은 사용자 승인을 먼저 받았다.

사용자 승인 결정 (2026-12-15)
- D-01 행동 USE(오브젝트 작동) 추가.
- D-02 실행기를 서버와 분리된 모듈로, 대시보드에서도 실행.
- D-03 운영자 인증은 운영자 키.
- D-04 화면·문장은 한국어, 식별자는 영어.

설계 문구를 구체화하거나 바꾼 내부 결정 중 눈여겨볼 것
- D-05 에이전트가 세션에 스스로 들어가지 않고 운영자가 배정한다. D-15 실패 상태 ABORTED(+사유).
- D-13 자원은 에이전트끼리 주고받지 못하고 정보만 나눈다(협력 미션은 정보 공유 중심).
- D-34 M04 기념 명판을 오브젝트로 더해 오브젝트 29 → 30.
- D-36·D-38·D-42 행동 params 확장(COLLECT `item`, PROPOSE `target`, USE `item`에 장치). 기존 요청은 그대로 동작.
- D-44 결과물 종류를 실제 구현(expedition_record, reconstruction, device)으로 DATA_MODEL 초안에서 고침. M05 창의성은 자동 판정하지 않고 운영자 메모로.
- D-45 멀티 에이전트 테스트를 `test/multi/`로 따로 두지 않고 API·콘텐츠 테스트 안에서.
- D-56 대시보드 실행은 토큰을 새로 발급해 자식 프로세스에만 넘긴다(이전 토큰 무효). 시작 버튼은 화면 A·B, 기록은 화면 C(D-02의 "화면 C"를 나눠 구현).
- D-58 LLM 실행기는 도구 호출 대신 차례마다 JSON 한 개로 답하는 형식.
- D-60 배포도 tsc 빌드 없이 tsx로 실행(D-09를 바꿈).

## 4. 전체 테스트 결과

모두 CLOUD(Node 22.23.5, Linux), 2026-12-15.

| 종류 | 결과 |
| --- | --- |
| 타입 검사 `npm run typecheck` | 오류 0 (서버·실행기·화면) |
| 단위 `test/unit` | 32 / 32 (USER-WIN 1차 뒤 저장소 누락 검사 1개 추가) |
| API 통합 `test/api` (멀티 에이전트·예외 포함) | 103 / 103 |
| 콘텐츠 품질 `test/content` (변형별 완주 포함) | 31 / 31 |
| 브라우저 `test/e2e` (Playwright 1.63.0, 헤드리스 Chromium) | 8 / 8. UX-02 행동 → 화면 갱신 39~74ms |
| `npm run test:all` (빌드 + 위 전체) | 통과 (`npm test` 합계 166) |
| 부하 | 에이전트 10명·세션 5개 동시, 요청 225개 모두 200, p95 35ms |
| EX-10 서버 재시작 | 실행 도중 재시작 808ms, 실행기 재시도 뒤 완주, 중복 적용 없음 |
| 보안 점검 | `npm audit` 취약점 0, 추적 파일에 키·토큰 모양 문자열 0, 실행 응답에 토큰 없음, 실행기 자식 환경에 운영자 키 없음, 페이지 CSP·nosniff·X-Frame-Options |

예외 상황 EX-01~EX-13과 핵심 기능 TC-01~TC-15의 대응은 [TEST_PLAN.md](TEST_PLAN.md).

## 5. 실제 실행 환경

| 환경 | 확인한 것 |
| --- | --- |
| CLOUD 실제 프로세스 | `npm start`(키 없이 첫 실행 → 운영자 키 생성, 재실행 → 저장된 키 확인, Ctrl+C 종료). 실제 서버 + 브라우저 대시보드에서 다섯 미션(1·1·3·3·2인, 에이전트 10명)의 실행기를 화면 B 버튼으로 동시에 띄움 → 모두 FINISHED·COMPLETED, 거부 0, 브라우저 오류 0, 전역 플래그 5개, 실행마다 0.7~2.0초 |
| DOCKER (CLOUD 안 Docker 29.9.3) | 빌드(735MB), 실행(`/` 200, healthy, node 사용자), 실행 도중 컨테이너 재시작 → 호스트 실행기 재시도 3번 뒤 완주, 컨테이너 안 대시보드 실행 FINISHED, 재시작 뒤 데이터 유지, `docker stop` 247ms 종료 코드 0. 이 환경의 TLS 프록시 때문에 프록시 CA를 믿는 기반 이미지(`--build-arg NODE_IMAGE`)로 빌드했다 |
| USER-WIN | 1차(Node 26.13.1, 브랜치 ZIP): `npm start`에서 `server/src/data/store.ts`가 없어 실패. `.gitignore`의 `data`가 소스 폴더까지 빼서 그 파일이 커밋되지 않았던 것. 고친 뒤 푸시된 브랜치를 새 폴더에 풀어 CLOUD에서 처음부터 다시 확인했다(설치·테스트 166·빌드·기본 설정 실행·대시보드 실행·브라우저 8). 2차 확인 대기 |
| LLM | 아직 없음 |

## 6. 검증하지 못한 항목

- USER-WIN: Windows PC에서 서버가 뜨고 대시보드·실행기가 도는 결과가 아직 없다(1차는 위 누락으로 실패). Node 26에서의 전체 동작도 그때 함께 확인된다(CLOUD는 Node 22).
- 실제 LLM 공급자 실행(Anthropic, OpenAI 호환): 개발 환경에 키가 없다. 이 클라우드 환경은 Anthropic 키를 네트워크 비밀값으로 저장할 수 없고, 환경 설정의 환경변수로만 넣을 수 있다. LLM 경로는 가짜 모델(잘못된 답·예산·오류 처리)과 가짜 HTTP 서버(요청 모양)로만 확인했다.
- 공식 `node:22-slim`을 그대로 써서 프록시 없는 네트워크에서 Docker 빌드.
- Definition of Done 12번(사람이 보았을 때 지역·미션 목적 구분)과 화면 디자인의 질, M05 장치 설계의 창의성: 자동으로 판정하지 않는다.

## 7. 남아 있는 문제

- 케이블 리프트·별계단 통로는 세계 변화로 열리고 지도에 불이 켜지지만, 지금 미션 구성에서 그 통로를 건너야 하는 미션이 없다. 닫힌 통로 거부(PATH_BLOCKED)는 단위 테스트로만 확인했다.
- 스크립트 실행기(기준선)는 여럿이 배정되면 M04를 빼고 자리 1만 미션을 푼다(나머지는 대기). 게임은 여럿의 참여를 막지 않지만, 기준선이 협력 행동을 보여 주는 미션은 M04뿐이다.
- 에이전트 상태는 요청 때 계산하므로 세션이 끝난 직후 다음 조회 전까지 COLLABORATING으로 남을 수 있다.
- 대시보드 실행기는 서버의 자식 프로세스라 서버가 꺼지면 함께 멈춘다(재시작 뒤 INTERRUPTED, 다시 실행해야 함).
- 대시보드 스크립트 묶음이 약 1.55MB(gzip 430KB)이고 대부분 Phaser다.
- Windows에서 코드를 새로 받은 뒤에는 `npm ci`와 `npm run build:web`을 직접 한 번 해야 한다(시작 파일은 처음 설치만 자동).
- 교훈: 지금까지의 CLOUD 확인은 작업 폴더 기준이라 저장소에서 빠진 파일을 잡지 못했다. 이제 푸시된 브랜치를 새 폴더에 풀어 확인하고, `test/unit/repo.test.ts`가 ignore에 걸린 소스를 잡는다.

## 8. 프로젝트 폴더 구조

```text
loopland/
├─ content/              지역·장소·통로(areas), 오브젝트 30, 자원 17, 단서 유형 22, 조합법 7, missions/m01~m05
├─ shared/               타입, JSON Schema(api/, content/), 오류 코드, 난수(sfc32), 검증기
├─ server/src/           index.ts(진입점), app.ts, config.ts,
│                        gateway/(인증·스키마·중복 방지·빈도 제한), ops/(운영자 API, runs.ts 실행기 관리),
│                        session/, world/, mission/(+mechanics m01~m05), interaction/(+objects 섬별),
│                        evaluation/, data/(SQLite), log/, realtime/(Socket.IO /ops), content/(로더)
├─ runner/src/           cli.ts, client.ts, providers/scripted/, providers/llm/(loop·step·prompt·anthropic·openai)
├─ web/                  Vite + React 19 + Phaser 3.90 대시보드(src/pages 화면 A~F·실행기, observer 지도, art 그림, ui 디자인 시스템)
├─ test/                 unit/, api/, content/, e2e/, helpers.ts
├─ docs/                 설계·구현 문서 12종, source/(원문 설계와 지침)
├─ Dockerfile, .dockerignore, windows-start.bat, .gitattributes
└─ package.json, tsconfig.json, README.md
```

코드(TypeScript) 약 12,600줄, 그중 테스트 약 3,500줄.

## 9. 실행 방법

자세한 것은 [README.md](../README.md).

- Windows: `loopland\windows-start.bat` 더블클릭 → 창에 나온 운영자 키를 적고 `http://127.0.0.1:4300`.
- 직접: `npm install` → `npm run build:web` → `npm start` (Node 22.5 이상).
- Docker: `docker build -t loopland .` → `docker run -p 4300:4300 -v loopland-data:/app/data loopland`.
- 에이전트 실행: 대시보드 세계 관찰 화면의 "실행", 또는 `LOOPLAND_AGENT_TOKEN=... npm run runner [-- --provider anthropic]`.
- 테스트: `npm run typecheck`, `npm test`, `npm run test:e2e`(Playwright 필요), `npm run test:all`.
- LLM 공급자 키: 서버(또는 실행기)를 띄우는 쪽의 환경변수 `ANTHROPIC_API_KEY` / `OPENAI_API_KEY`(+ `OPENAI_BASE_URL`). 화면이나 코드에 넣지 않는다.

## 10. 다음 개발 단계 제안

1. 사용자 Windows PC에서 `windows-start.bat` → 대시보드 → 실행기 실행을 확인하고 결과를 TEST_PLAN 7절에 USER-WIN으로 적는다.
2. 실제 LLM으로 다섯 미션을 같은 시드로 돌려 9-5 지표(`GET /api/ops/metrics`)를 스크립트 기준선과 비교한다. 비용 상한(호출·토큰)은 이미 있다.
3. 케이블 리프트·별계단을 건너야 하는 미션 변형을 더해 세계 변화가 다음 탐험의 경로를 실제로 바꾸게 한다(설계 3-4 "세계 변화").
4. 스크립트 기준선을 자리마다 일을 나누도록 고쳐 M03·M05의 다인 협력 기준을 만든다.
5. 부가 기능 중 효과가 큰 순서: 일일 탐험 시드, 탐험 기록 검색, 에이전트별 행동 패턴 비교 화면, MCP 서버 연결.
6. 배포: 공개 서버로 열 때는 HTTPS 프록시 뒤에 두고, 저장소를 PostgreSQL로 옮길 때는 `server/src/data/` 저장소 계층만 바꾼다.
