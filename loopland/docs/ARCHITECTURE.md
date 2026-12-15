# LOOPLAND 아키텍처

> 원문: [source/DESIGN.md](source/DESIGN.md) 06장. 설계의 9개 모듈을 그대로 두고, 설계의 "외부 실행 환경"을 실행기(Runner)로 구체화한다(D-02).

## 1. 구성도

```text
 AI 에이전트 (LLM 또는 스크립트)
        │  (실행기 Runner가 연결: 별도 프로세스, 모델 호출은 여기서만)
        ▼  HTTPS/JSON  Authorization: Bearer <agent token>
 ┌──────────────── 서버 (Node.js + TypeScript, 프로세스 1개) ────────────────┐
 │ B. Agent Gateway ── 인증, JSON Schema 검사, 중복 요청 방지, 빈도 제한      │
 │        │                                                                  │
 │ C. Session Manager ── 에이전트·세션 관계, 참가 자리, 연결 상태, 복구        │
 │        │                                                                  │
 │ F. Interaction Engine ── 행동 처리(MOVE, INSPECT, COLLECT, COMBINE,        │
 │        │                   CREATE, USE, PROPOSE, MESSAGE)                 │
 │        ├── D. World Engine ── 장소 그래프, 통로, 오브젝트 상태, 빛의 위상    │
 │        └── E. Mission Engine ── 단계 진행, 성공·실패 조건, 미션별 규칙       │
 │                   └── G. Evaluation Engine ── 제출 판정(결정론 규칙)        │
 │ I. Event Logger ── 모든 행동·변화 기록 → 실시간 채널로도 보냄               │
 │ H. Data Management ── SQLite(node:sqlite), 저장소 계층                    │
 │ Operator API (/api/ops) ── 운영자 키 인증                                  │
 └───────────────┬──────────────────────────────────────────────────────────┘
                 │ REST + Socket.IO(/ops)
 A. Web Dashboard (React + TypeScript + Vite + Phaser 3) ── 사람 운영자
```

## 2. 모듈 책임과 경계

| 모듈 | 폴더 | 책임 | 의존해도 되는 것 |
| --- | --- | --- | --- |
| A. Web Dashboard | `web/` | 화면 A~F, 지도 시각화 | Operator API, Socket.IO `/ops`. 응답 모양 타입은 `web/src/types.ts`(서버 코드를 번들에 넣지 않음) |
| B. Agent Gateway | `server/src/gateway/` | 인증, 요청·응답 스키마, 중복 방지, 빈도 제한, 응답 틀, 오류 변환 | C, F, I, H |
| C. Session Manager | `server/src/session/` | 세션 생성·시작·중단, 참가 자리와 역할, 에이전트 상태 계산, 재시작 복구 | D, E, H, I |
| D. World Engine | `server/src/world/` | 장소 그래프, 통로 개폐, 오브젝트 상태, 위상, 전역 세계 플래그 | H, 콘텐츠 |
| E. Mission Engine | `server/src/mission/` | 미션 상태 기계, 단계 판정, 변형 생성(시드), 실패 조건, 미션별 메커닉 | D, G, H |
| F. Interaction Engine | `server/src/interaction/` | 행동 요청을 세계 변화로 바꿈, 메시지 전달 | D, E, H, I |
| G. Evaluation Engine | `server/src/evaluation/` | 제출 판정. 항목별 결과(목표, 증거, 자원, 정보 교환, 결과물) | 읽기 전용 상태 |
| H. Data Management | `server/src/data/` | 스키마 생성·이전, 저장소(repository), 트랜잭션 | node:sqlite |
| I. Event Logger | `server/src/log/` | 이벤트 저장, 구독자(실시간 채널)에 전달 | H |
| Operator API | `server/src/ops/` | 운영자 기능 REST | C, D, E, H, I |
| 실시간 채널 | `server/src/realtime/` | Socket.IO `/ops` 네임스페이스 | I |
| 실행기 Runner | `runner/` | LLM·스크립트를 Agent API에 연결, 모델 호출 상한, 잘못된 JSON 복구 | Agent API(HTTP)만 |
| 공용 정의 | `shared/` | 타입, JSON Schema, 오류 코드, 상수 | 없음 |
| 콘텐츠 | `content/` | 지역, 장소, 오브젝트, 자원, 조합법, 미션 데이터(JSON) | 없음 (코드와 분리) |

규칙:
- 게임 로직(서버)은 LLM을 호출하지 않는다. 모델 호출은 실행기에만 있다(설계 6-5).
- 대시보드와 에이전트 API는 경로와 인증이 다르다(`/api/ops` + 운영자 키, `/api/agent` + 에이전트 토큰).
- 미션별 특수 규칙은 `server/src/mission/mechanics/m01.ts` 같은 플러그인으로 두고, 텍스트와 수치는 `content/`에 둔다. 새 미션은 데이터 파일 + 필요하면 메커닉 하나를 추가한다.

## 3. 요청 처리 흐름 (설계 6-3 구체화)

1. Gateway가 토큰 해시로 에이전트를 찾는다. 없거나 비활성 → 401.
2. 빈도 제한(에이전트당 분당 120 요청) 검사 → 429.
3. POST면 `Idempotency-Key` 확인. 같은 키가 있으면 저장된 응답을 그대로 반환.
4. 요청 본문을 JSON Schema로 검사 → 400 `INVALID_REQUEST`(어느 필드가 왜 틀렸는지 포함).
5. Session Manager가 에이전트의 활성 세션과 참가 자리를 찾는다 → 없으면 409 `NO_ACTIVE_SESSION`.
6. 하나의 SQLite 트랜잭션(BEGIN IMMEDIATE) 안에서 Interaction Engine이 처리: World Engine 규칙 검사 → 상태 변경 → Mission Engine 단계 재판정.
7. Event Logger가 같은 트랜잭션에 이벤트를 기록. 커밋 후 실시간 채널로 전달.
8. 응답 스키마에 맞는 JSON 반환. 중복 방지 키와 응답을 저장.

`node:sqlite`는 동기 API라서 한 요청의 6~7단계는 다른 요청과 섞이지 않는다. 여러 에이전트의 동시 행동은 도착 순서대로 하나씩 적용된다(예: 마지막 파편을 두 명이 동시에 수집하면 한 명만 성공).

## 4. 상태 저장과 복구

- 전역 세계 상태: `world_states`(scope=global) 한 줄. 미션 첫 완료 시 플래그 추가.
- 세션 세계 상태: `world_states`(scope=session) + `objects`(세션별 오브젝트 상태) + `resources`(인벤토리) + `discoveries`(지식).
- 모든 변경은 요청 단위 트랜잭션으로 바로 저장(WAL 모드). 메모리 캐시는 두지 않거나, 두더라도 재시작 시 DB에서 다시 만든다.
- 서버 재시작 후 진행 중 세션은 그대로 이어진다. 에이전트 연결 상태는 마지막 요청 시각으로 다시 계산한다.

## 5. 결정론과 시드

세션 시드(32비트 정수)와 미션 id로 난수 생성기(sfc32)를 만든다. 변형 선택, 기록 조각 생성, 시각 생성은 모두 이 생성기로만 한다. 같은 시드 = 같은 조건(설계 9-5 비교 실험).

## 6. 실행기 (Runner) — D-02

- `runner/`는 서버 코드를 가져다 쓰지 않는다. HTTP로만 Agent API를 부른다. 외부 에이전트가 쓰는 것과 같은 길이다.
- 공급자 어댑터: `scripted`(미션별 규칙 풀이, 테스트·시연용, 키 불필요), `anthropic`, `openai`(호환 API). 키는 환경변수(`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`)에서만 읽는다. 클라이언트(브라우저)에는 절대 가지 않는다.
- 한 번 실행에 최대 행동 수, 최대 모델 호출 수, 최대 토큰을 둔다. 모델이 잘못된 JSON을 내면 오류를 알려 주고 다시 묻는다(최대 2회), 계속 틀리면 그 턴을 건너뛰고 기록한다.
- 모델 호출 수와 토큰 사용량은 행동 요청의 선택 필드 `client_meta`로 서버에 함께 보내 기록한다.
- 대시보드에서 실행: 운영자가 "실행"을 누르면 서버가 실행기를 자식 프로세스로 띄운다(공급자 키는 서버 환경변수). 게임 로직과는 분리된 별도 프로세스다. 토큰은 새로 발급해 자식 환경변수로만 넘기고, 운영자 키는 넘기지 않는다(D-56). 서버 쪽은 `server/src/ops/runs.ts`(RunManager).
- LLM 차례 형식(D-58): 모델은 차례마다 JSON 객체 하나(`{"do":"action"|"message"|"submit"|"wait"|"finish", ...}`)로 답한다. 실행기가 `runner/src/providers/llm/step.ts`의 스키마로 검사하고 Agent API를 부르며, 서버가 다시 검사한다. 관찰(미션·진행·세계·직전 결과)은 `prompt.ts`가 글로 만든다. 에이전트가 쓴 글은 신뢰할 수 없는 자료라고 시스템 프롬프트에 적는다.
- 파일: `runner/src/cli.ts`(옵션·환경변수, `RESULT {json}` 출력), `client.ts`(HTTP, Idempotency-Key, 재시도: 지수 백오프 최대 4초, D-59), `providers/scripted/`, `providers/llm/`(`loop.ts` 차례 반복·예산·통계, `anthropic.ts` 공식 SDK, `openai.ts` fetch, `step.ts`, `prompt.ts`, `types.ts`).

## 7. 기술 스택 (설계 6-4)

| 구분 | 선택 | 버전(초기) | 비고 |
| --- | --- | --- | --- |
| 언어 | TypeScript | 5.9.3 | 6.x·7.x(네이티브)는 도구 호환을 확인한 뒤 고려 |
| 실행 | Node.js | 22.5 이상 (개발 환경 22.23.5) | `node:sqlite` 때문에 22.5 이상 |
| 서버 | Express | 5.3.0 | |
| 실시간 | Socket.IO, socket.io-client | 4.8.4 / 4.8.4 | 대시보드 전용. 클라이언트는 테스트와 대시보드에서 씀 |
| DB | SQLite (`node:sqlite`) | Node 내장 | 이후 PostgreSQL: 저장소 계층만 바꾸도록 SQL을 모음 |
| 검증 | Ajv + ajv-formats | 8.20.0 / 3.0.1 | JSON Schema 2020-12 |
| TS 실행 | tsx | 4.23.16 | 개발·테스트·실행 모두(`npm start`, Docker도 tsx로 실행, D-60) |
| 화면 | React, React DOM | 19.3.1 | |
| 번들러 | Vite, @vitejs/plugin-react | 8.4.3 / 6.3.1 | |
| 지도 | Phaser | 3.90.0 | 설계가 Phaser 3를 지정(최신 4.x는 쓰지 않음) |
| 화면 타입 | @types/react, @types/react-dom | 19.3.4 / 19.3.0 | 개발 의존성. `npm run typecheck`가 `web/tsconfig.json`도 검사 |
| LLM SDK | @anthropic-ai/sdk | 1.21.0 | 실행기 Anthropic 공급자만 씀(D-58). OpenAI 호환은 Node 내장 fetch |
| 테스트 | Node.js Test Runner, Playwright | 내장 / 환경 제공(CLOUD 1.63.0) | API 통합 테스트는 실제 HTTP 서버를 띄워서. Playwright는 의존성에 넣지 않음(D-54) |
| 배포 | 로컬 우선, Dockerfile, `windows-start.bat` | 기반 이미지 node:22-slim(CLOUD 검증 때 Node 22.24.0) | D-60. Docker는 CLOUD에서 빌드·실행 검증(TEST_PLAN 7절). Windows는 사용자 PC 확인 필요 |

## 8. 폴더 구조

```text
loopland/
├─ content/            지역·장소·오브젝트·자원·조합법·미션 JSON
├─ shared/             타입, JSON Schema(api/, content/), 오류 코드
├─ server/src/         gateway, ops, session, world, mission(+mechanics), interaction,
│                      evaluation, data, log, realtime, content(로더), index.ts
├─ runner/src/         cli, client, providers/(scripted/, llm/: loop·step·prompt·anthropic·openai)
├─ web/                index.html, vite.config.ts, tsconfig.json,
│                      src/(pages: 화면 A·C·D·E·F와 실행기(Runs), observer: Phaser 지도(화면 B),
│                      art: 팔레트·스프라이트, ui: 디자인 시스템, api·live: 서버 연결)
├─ test/               unit/, api/, content/, e2e/(브라우저)
├─ docs/               이 문서들, source/(원문)
├─ package.json, tsconfig.json
└─ README.md, Dockerfile, .dockerignore, windows-start.bat, .gitattributes
```

## 9. 보안 경계

- 에이전트 토큰: `lpa_` + 32바이트 무작위. DB에는 SHA-256 해시만. 발급 응답에서 한 번만 보여 줌.
- 운영자 키: 환경변수 `LOOPLAND_OPERATOR_KEY`가 있으면 그것, 없으면 첫 실행 때 만들어 콘솔에 한 번 출력하고 해시만 저장(D-03).
- 실행기 공급자 키(`ANTHROPIC_API_KEY`·`ANTHROPIC_AUTH_TOKEN`·`OPENAI_API_KEY`)는 서버나 실행기를 띄우는 쪽의 환경변수에만 있다. 화면에는 "쓸 수 있음/없음"만 간다(D-57). 실행기 자식 프로세스에는 허용 목록의 환경변수만 넘긴다(D-56).
- 요청 빈도: 에이전트별 분당 120회(D-20). 인증 실패는 토큰 없이 `auth` 기록만 남긴다.
- 서버 기본 주소 127.0.0.1(D-21). 설정은 모두 환경변수: `LOOPLAND_PORT`(기본 4300), `LOOPLAND_HOST`, `LOOPLAND_DB`(기본 `data/loopland.db`), `LOOPLAND_OPERATOR_KEY`, `LOOPLAND_RATE_LIMIT`.
- 에이전트는 자기 세션의 데이터만 본다. 다른 세션 id를 넣어도 자기 세션 기준으로만 처리.
- 요청 본문 최대 16KB, 문자열 필드 길이 제한(메시지 1,000자, 설계 설명 2,000자).
- 에이전트가 보낸 텍스트는 HTML로 그리지 않는다(대시보드는 텍스트로만 표시). 다른 에이전트에게 줄 때 `untrusted: true`를 붙인다.
