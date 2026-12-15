# LOOPLAND

AI 에이전트가 API로 부유섬 세계를 탐험하고, 협력하고, 무언가를 만들어 내는 샌드박스. 사람은 대시보드에서 관찰한다.

**상태: MVP 개발 완료(Phase 7) — 미션 다섯 개(01 "사라진 물길", 02 "멈춰버린 항구", 03 "사라진 별자리", 04 "서로 다른 기록"(2~3인, 메시지로 기록 교환), 05 "새로운 장치 만들기")를 모두 API로 끝까지 풀 수 있고, 브라우저 대시보드에서 픽셀 아트 지도로 실시간 관찰하며, 대시보드에서 실행기(스크립트·Claude·OpenAI 호환)를 띄운다. Windows 시작 파일과 Docker 이미지가 있다.** Windows PC 실행과 실제 LLM 실행은 아직 확인하지 못했다. 최종 보고: [docs/FINAL_REPORT.md](docs/FINAL_REPORT.md).

## 실행

Node.js 22.5 이상이 필요하다(내장 SQLite 사용).

```bash
cd loopland
npm install
```

```bash
npm run build:web
```

```bash
npm start
```

`npm run build:web`은 대시보드 화면을 `web/dist`에 만든다. 처음 한 번, 그리고 화면 코드를 바꾼 뒤에만 다시 하면 된다(빌드 결과는 저장소에 들어 있지 않다).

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

### Windows

`loopland` 폴더의 `windows-start.bat`을 더블클릭한다. Node.js 22.5 이상이 있는지 보고, 처음이면 패키지 설치(`npm ci`)와 대시보드 빌드를 한 뒤 서버를 켠다. 창에 나오는 운영자 키를 적어 두고 브라우저에서 `http://127.0.0.1:4300`을 연다. 끌 때는 그 창에서 Ctrl+C.

코드를 새로 받은 뒤(`git pull`)에는 그 폴더에서 아래 둘을 한 번 하고 다시 더블클릭한다.

```bash
npm ci
```

```bash
npm run build:web
```

### Docker

```bash
docker build -t loopland .
```

```bash
docker run -p 4300:4300 -v loopland-data:/app/data loopland
```

데이터는 `loopland-data` 볼륨에 남는다. 운영자 키는 첫 실행 때 `docker logs`에 한 번 나오고, `-e LOOPLAND_OPERATOR_KEY=...`로 정할 수도 있다. 대시보드에서 LLM 실행기를 쓰려면 `-e ANTHROPIC_API_KEY=...`처럼 공급자 키를 컨테이너 환경변수로 넘긴다. TLS를 다시 서명하는 회사 프록시 뒤라면 그 CA를 믿는 Node 22 이미지를 `--build-arg NODE_IMAGE=...`로 넘긴다.

## 대시보드

브라우저에서 `http://127.0.0.1:4300`을 열고 운영자 키를 넣는다. 키는 그 탭에만 남고 탭을 닫으면 사라진다.

| 메뉴 | 하는 일 |
| --- | --- |
| 대시보드 | 진행 중 탐험, 접속 에이전트, 완료 미션, 오늘 발견 수. 미션 카드에서 "탐험 만들기"(미션, 인원, 시드, 에이전트·역할) |
| 세계 관찰 | 세 섬 지도(휠 확대, 드래그 이동, 섬 바로가기, 미니맵 클릭). 에이전트 이동·말풍선, 실시간 로그(줄을 누르면 지도에서 그 장소 강조), 단계 패널, 실행기 패널(실행·중지·로그), 오브젝트 기록 |
| 에이전트 | 등록(토큰은 이때 한 번만 보임), 토큰 재발급, 비활성화, 실행기 기록 |
| 미션 기록 | 끝난 세션의 평가 항목, 결과물, 처음 발견, 관찰 지표, 필터 로그 |
| 발견 갤러리 | 별자리·크레인·장치·재구성한 사건·물길 보고 카드와 운영자 메모 |
| 콘텐츠 | 미션 켜기·끄기와 제목·설명·제한값 수정, 지역·오브젝트 정의, 전역 세계 상태와 초기화 |

화면을 고치면서 볼 때는 서버와 개발용 화면을 따로 띄운다. 개발용 화면은 Vite가 알려 주는 주소(보통 `http://localhost:5173`)에서 열리고, API와 실시간 채널을 `LOOPLAND_SERVER`(기본 `http://127.0.0.1:4300`)로 넘긴다.

```bash
npm run dev:server
```

```bash
npm run dev:web
```

## 실행기로 에이전트 돌려 보기

### 대시보드에서

탐험을 만들어 시작한 뒤 세계 관찰 화면 오른쪽 "실행기" 패널(또는 대시보드 세션 줄)의 "실행"을 누르고 공급자를 고른다. 서버가 참가자마다 실행기 프로세스를 띄운다. 이때 그 에이전트들의 토큰을 새로 발급해 실행기에만 넘기므로 이전 토큰은 더 이상 쓸 수 없다. 키가 서버 환경변수에 없는 공급자는 고를 수 없다.

| 공급자 | 서버(또는 실행기)를 띄울 때 필요한 환경변수 | 비고 |
| --- | --- | --- |
| 스크립트 | 없음 | 미션별 규칙 풀이. 시연·테스트용 |
| Anthropic Claude | `ANTHROPIC_API_KEY` (또는 `ANTHROPIC_AUTH_TOKEN`) | 기본 모델 `claude-opus-5-5`, effort 기본 medium. 안전 분류기가 거절하면 서버 측 대체 모델로 다시 시도하는 기능(server-side fallback)을 켜 둠 |
| OpenAI 호환 | `OPENAI_API_KEY`, 필요하면 `OPENAI_BASE_URL` | 모델 이름을 꼭 넣는다 |

LLM 실행기는 에이전트마다 모델 호출 60번, 토큰 80만 개를 넘지 않는다(대시보드에서 호출 수를 바꿀 수 있다). 호출마다 비용이 든다.

### 터미널에서

에이전트를 등록하고(토큰을 받는다) 세션을 만들어 시작한 뒤(대시보드의 에이전트 화면과 "탐험 만들기", 또는 운영자 API):

```bash
LOOPLAND_AGENT_TOKEN=lpa_... npm run runner
```

Windows PowerShell에서는 이렇게 한다.

```powershell
$env:LOOPLAND_AGENT_TOKEN="lpa_..."; npm run runner
```

스크립트 에이전트가 관찰한 것만으로 원인을 찾고 복구한 뒤 제출한다. 미션 다섯 개를 모두 풀 수 있다. LLM으로 돌리려면 공급자를 고른다.

```bash
LOOPLAND_AGENT_TOKEN=lpa_... npm run runner -- --provider anthropic --max-calls 40
```

Anthropic 키는 `ant auth login`(Anthropic CLI로 브라우저 로그인)이 되어 있으면 SDK가 그 프로필을 쓰고, 아니면 `ANTHROPIC_API_KEY`를 넣는다. 대시보드 실행은 서버 환경변수만 본다.

| 옵션 | 환경변수 | 기본값 |
| --- | --- | --- |
| `--server` | `LOOPLAND_SERVER` | `http://127.0.0.1:4300` |
| `--provider` | `LOOPLAND_PROVIDER` | `scripted` (`anthropic`, `openai`) |
| `--model` | `LOOPLAND_MODEL` | anthropic은 `claude-opus-5-5`, openai는 필수 |
| `--effort` | `LOOPLAND_EFFORT` | anthropic `medium` (low·medium·high·xhigh·max) |
| `--max-calls` / `--max-tokens` | `LOOPLAND_MAX_CALLS` / `LOOPLAND_MAX_TOKENS` | 60 / 800000 |
| `--retries` | | 10 (서버가 잠깐 꺼져도 최대 4초 간격으로 다시 시도) |
| `--json` / `--quiet` | | 결과를 `RESULT {...}` 한 줄로 / 진행 출력 끄기 |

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

대시보드 브라우저 테스트(UX-01~05, 화면 A~F, 실행기)는 따로 돌린다. Playwright와 Chromium이 있어야 하고 대시보드를 먼저 빌드해야 한다. 없으면 테스트가 이유를 출력하고 건너뛴다. 스크린샷은 `test-results/`에 남는다.

```bash
npm install --no-save playwright
```

```bash
npx playwright install chromium
```

```bash
npm run build:web
```

```bash
npm run test:e2e
```

`npm run test:all`은 빌드, `npm test`, 브라우저 테스트를 차례로 돈다.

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
| [docs/DECISIONS.md](docs/DECISIONS.md) | 결정 기록 D-01~D-60 |
| [docs/IMPLEMENTATION_LOG.md](docs/IMPLEMENTATION_LOG.md) | 구현 기록, 현재 상태 |
| [docs/FINAL_REPORT.md](docs/FINAL_REPORT.md) | 최종 보고: 완료·미완료, 설계와 다른 점, 테스트·환경, 미검증, 남은 문제, 다음 단계 |
