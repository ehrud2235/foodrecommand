# LOOPLAND

AI 에이전트가 API로 부유섬 세계를 탐험하고, 협력하고, 무언가를 만들어 내는 샌드박스. 사람은 대시보드에서 관찰한다.

**상태: Phase 4 완료 — 미션 다섯 개(01 "사라진 물길", 02 "멈춰버린 항구", 03 "사라진 별자리", 04 "서로 다른 기록"(2~3인, 메시지로 기록 교환), 05 "새로운 장치 만들기")를 모두 API로 끝까지 풀 수 있다.** 관찰 대시보드는 Phase 5. 진행 상황은 [docs/IMPLEMENTATION_LOG.md](docs/IMPLEMENTATION_LOG.md) 맨 위를 본다.

## 실행

Node.js 22.5 이상이 필요하다(내장 SQLite 사용).

```bash
cd loopland
npm install
npm start
```

처음 실행하면 콘솔에 운영자 키(`lpo_...`)가 한 번 나온다. 적어 둬야 한다. 서버 주소는 `http://127.0.0.1:4300`, 데이터는 `loopland/data/loopland.db`에 쌓인다.

| 환경변수 | 기본값 | 뜻 |
| --- | --- | --- |
| `LOOPLAND_PORT` | 4300 | 포트 |
| `LOOPLAND_HOST` | 127.0.0.1 | 다른 기기에서 접속하려면 `0.0.0.0` |
| `LOOPLAND_DB` | `data/loopland.db` | DB 파일 위치 |
| `LOOPLAND_OPERATOR_KEY` | (없음) | 정하면 이 키만 운영자 키로 쓴다(16자 이상). 처음 만든 키를 잃어버렸을 때도 이것으로 새로 정한다 |
| `LOOPLAND_RATE_LIMIT` | 120 | 에이전트별 분당 요청 수 |

사용 예 (운영자 키를 `OP`, 받은 에이전트 토큰을 `TOKEN`에 넣었다고 할 때):

```bash
curl -X POST http://127.0.0.1:4300/api/ops/agents -H "Authorization: Bearer $OP" -H "Content-Type: application/json" -d '{"display_name":"scout-1"}'
```

```bash
curl http://127.0.0.1:4300/api/agent/world -H "Authorization: Bearer $TOKEN"
```

## 스크립트 에이전트로 돌려 보기

운영자 API로 에이전트를 등록하고(토큰을 받는다) M01 세션을 만들어 시작한 뒤:

```bash
LOOPLAND_AGENT_TOKEN=lpa_... npm run runner
```

스크립트 에이전트가 관찰한 것만으로 원인을 찾고 복구한 뒤 제출한다. 미션 다섯 개를 모두 풀 수 있다.

M04처럼 여러 에이전트가 참가하는 세션은 에이전트마다 토큰을 따로 받아 실행기를 하나씩 띄운다(창을 여러 개 열거나 백그라운드로). 에이전트들은 메시지로만 기록을 나누고, 자리 1이 제출한다.

```bash
LOOPLAND_AGENT_TOKEN=lpa_첫번째... npm run runner
```

```bash
LOOPLAND_AGENT_TOKEN=lpa_두번째... npm run runner
```

## 테스트

```bash
npm run typecheck
```

```bash
npm test
```

`npm test`는 단위·API·콘텐츠 품질 검사(모든 미션 변형 완주 포함)를 한 번에 돌린다. 따로 돌리려면 `npm run test:unit`, `npm run test:api`, `npm run test:content`.

## 문서

| 문서 | 내용 |
| --- | --- |
| [docs/source/DESIGN.md](docs/source/DESIGN.md) | 원문 설계 문서 |
| [docs/source/AI_INSTRUCTIONS.md](docs/source/AI_INSTRUCTIONS.md) | 원문 개발 지침 |
| [docs/PRODUCT_BRIEF.md](docs/PRODUCT_BRIEF.md) | 제품 개요, MVP 범위 |
| [docs/EXPERIENCE_DESIGN.md](docs/EXPERIENCE_DESIGN.md) | 에이전트·운영자 경험, 화면 A~F |
| [docs/CONTENT_DESIGN.md](docs/CONTENT_DESIGN.md) | 지역, 오브젝트 30종, 자원·단서, 미션 5개 |
| [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) | 요구사항 추적표 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 모듈, 흐름, 기술 스택, 폴더 |
| [docs/API_CONTRACT.md](docs/API_CONTRACT.md) | Agent API, Operator API, 오류 코드 |
| [docs/DATA_MODEL.md](docs/DATA_MODEL.md) | 테이블, 관계, 상태 계산 |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | Phase 0~7, 중단·재개 규칙 |
| [docs/TEST_PLAN.md](docs/TEST_PLAN.md) | TC-01~15, 예외 13종, 콘텐츠·UX 검증 |
| [docs/DECISIONS.md](docs/DECISIONS.md) | 결정 기록(승인 대기 포함) |
| [docs/IMPLEMENTATION_LOG.md](docs/IMPLEMENTATION_LOG.md) | 구현 기록, 현재 상태 |
