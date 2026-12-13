# 잠깐정거장 (Temporary Stop)

> 잠깐 쉬어가도 괜찮은 곳.

취업 준비로 지친 청년들이 익명의 픽셀 아바타로 작은 밤 동네에 모여, 말 대신 준비된 표현과 응원 한마디로 서로의 존재를 확인하고 쉬어 가는 2D 탑다운 웹 공간이다.

- 가입 없이 들어온다. 들어오면 동물 별명이 하나 붙는다.
- 아바타(머리 모양·색, 피부, 옷, 소품)를 고르고, 원하면 오늘의 상황을 머리 위에 작게 띄운다.
- 방향키나 WASD로 걷고, E로 벤치·평상·정류장 의자에 앉거나 가로등을 밝히고 등불 나무에 응원 등불을 단다.
- 1~8로 표현을 보내고, 응원 한마디를 고를 수 있다. 자유 채팅, 순위, 평가는 없다.
- 불편한 사람은 차단(내 화면에서만 사라짐)하거나 신고할 수 있다.

설계는 [docs/DESIGN.md](docs/DESIGN.md), 실제 구현과 달라진 점은 [docs/IMPLEMENTATION.md](docs/IMPLEMENTATION.md)에 있다.

## 기술

React 19 + Phaser 3 (화면), Node.js + Express 5 + Socket.IO 4 (서버), SQLite (`node:sqlite`, Node 22.5 이상). 픽셀 아트는 모두 코드로 그리고, 글꼴은 [갈무리](https://github.com/quiple/galmuri)(OFL-1.1)를 쓴다.

## 내 컴퓨터에서 실행

Node.js 22.5 이상이 필요하다 (https://nodejs.org 의 LTS 버전이면 된다). Windows, macOS, Linux 모두 같다.

### Windows에서 가장 쉬운 방법

`temporary-stop` 폴더의 `windows-start.bat`을 더블클릭한다. 패키지 설치, 화면 빌드, 서버 실행을 차례로 하고 브라우저에서 http://localhost:3000 을 열어 준다. 창을 닫으면 서버가 꺼진다.

처음 실행하면 Windows 방화벽이 Node.js의 네트워크 접근을 물어본다. 같은 와이파이의 친구도 들어오게 하려면 "개인 네트워크"를 허용한다.

### 터미널로 실행 (Windows PowerShell, 명령 프롬프트, macOS·Linux 터미널)

명령을 한 줄씩 실행한다. Windows에 기본으로 들어 있는 PowerShell 5.1은 `&&`로 명령을 잇지 못하니 나눠서 입력한다.

```bash
cd temporary-stop
```

```bash
npm install
```

개발 모드 (서버 3000번 + 화면 5173번, 파일을 고치면 바로 반영):

```bash
npm run dev
```

브라우저에서 http://localhost:5173 을 연다. 창을 두 개(하나는 시크릿 창) 열면 두 사람으로 들어가 볼 수 있다.

배포용으로 한 번에 실행 (화면을 빌드해서 서버가 함께 내보낸다):

```bash
npm run build
```

```bash
npm start
```

http://localhost:3000 을 연다. 같은 와이파이의 친구는 `http://<내 컴퓨터 IP>:3000` 으로 들어올 수 있다 (Windows에서는 `ipconfig`의 IPv4 주소).

### 들어오는 쪽 (참여하는 사람)

설치할 것은 없다. Windows·macOS의 Chrome, Edge, Firefox, Safari 최신 버전에서 주소만 열면 된다.
키는 글자가 아니라 키보드 위치로 읽어서, 한글 입력 상태(한/영)여도 WASD·E·숫자키가 그대로 먹는다.

## 테스트

서버 통합 테스트 (설계 문서의 TC-01~TC-09와 예외 상황):

```bash
npm test
```

브라우저 두 개로 하는 통합 테스트 (Playwright와 Chromium 필요, 화면은 `test-results/`에 저장). 먼저 빌드한 뒤 실행한다:

```bash
npm run build
```

```bash
npm run e2e
```

## 설정 (환경 변수)

| 이름 | 기본값 | 뜻 |
|---|---|---|
| `PORT` | `3000` | 서버 포트 |
| `HOST` | (모든 주소) | 열어 둘 주소 |
| `DB_PATH` | `data/stop.db` | SQLite 파일 위치 |
| `TRUST_PROXY` | (꺼짐) | 프록시 뒤에서 돌릴 때 `1` (세션 발급 빈도 제한이 실제 접속 주소를 쓰도록) |
| `CORS_ORIGIN` | (없음) | 화면을 다른 주소에서 띄울 때 허용할 주소 (쉼표로 여러 개) |

## 클라우드에 올릴 때

Node 22.5 이상을 돌릴 수 있고 디스크가 유지되는 곳이면 된다 (Render, Railway, Fly.io, 작은 VPS 등).
빌드 명령은 `npm install && npm run build`, 시작 명령은 `npm start`, `DB_PATH`는 유지되는 디스크 경로로 둔다.
웹소켓을 지원해야 하고, 한 대(한 프로세스)로 돌린다는 가정으로 만들어져 있다. `Dockerfile`도 들어 있다.

## 저장하는 것과 저장하지 않는 것

저장: 익명 입장 열쇠의 해시, 차단 목록, 신고(고정된 사유), 날짜별 방문 수와 등불 수.
저장하지 않음: 이름, 연락처, 취업 이력, IP, 대화(자유 채팅이 없다).
