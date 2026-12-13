# 잠깐정거장 구현 노트

`docs/DESIGN.md`(설계 문서)를 기준으로 만든 MVP가 실제로 어떻게 짜여 있는지, 설계와 달라진 점은 무엇인지 적는다.
설계 문서의 구현 규칙("문서와 실제 구현이 달라졌다면 문서를 갱신한다")에 따라, 구현이 바뀌면 이 문서도 함께 고친다.

## 1. 구조

```
temporary-stop/
├─ shared/            서버와 화면이 함께 쓰는 정의 (바꾸면 양쪽이 같이 바뀐다)
│  ├─ constants.js    이벤트 이름, 상태 기계, 상황·표현·응원 목록, 아바타 선택지, 제한값
│  └─ map.js          마을 타일, 오브젝트, 충돌 판정(canStand, pathClear, slide)
├─ server/
│  ├─ start.js        실행 진입점 (Node 버전 확인 후 startServer 호출)
│  ├─ index.js        Express(세션 발급, 정적 파일) + Socket.IO, startServer()
│  ├─ world.js        방, 사용자 상태 기계, 이동 검증, 상호작용, 차단·신고, 빈도 제한
│  └─ db.js           SQLite 저장소 (Node 내장 node:sqlite)
├─ client/
│  ├─ index.html
│  └─ src/
│     ├─ session.js   서버 연결, 익명 세션, 월드 상태. 화면과 게임은 이것만 구독한다
│     ├─ App.jsx      화면 흐름: 첫 화면 → 아바타·상황 → 마을 → 떠난 뒤 인사
│     ├─ ui/          React 화면 (Landing, Maker, World, Hud, Screens, Avatar)
│     └─ game/        Phaser 장면(WorldScene), 코드로 그린 픽셀 아트(art.js), 키 입력(keys.js)
├─ test/
│  ├─ server.test.js  서버 통합 테스트 (TC-01~TC-09, 예외 상황, 차단·신고, 규모)
│  └─ e2e.mjs         브라우저 두 개로 하는 통합 테스트 (Client → Server → Other Client)
└─ docs/
   ├─ DESIGN.md       원래 설계 문서
   └─ IMPLEMENTATION.md
```

설계 문서 04의 시스템과 모듈의 대응:

| 설계 문서의 시스템 | 구현 |
|---|---|
| User Access System | `server/db.js`의 `session()`, `POST /api/session`, `client/src/session.js` |
| Avatar System | `shared/constants.js`의 `APPEARANCE`, `client/src/game/art.js`, `ui/Maker.jsx` |
| World System | `shared/map.js`, `client/src/game/WorldScene.js` |
| Real-time Communication System | `server/world.js`, Socket.IO |
| User Interaction System | `server/world.js`의 `interact`, `emotion`, `changeState` |
| Safety & Data System | `server/world.js`의 `block`, `report`, 빈도 제한, `bad()` / `server/db.js` |

## 2. 사용자 상태 (서버가 관리)

`DISCONNECTED → CONNECTING → LOBBY → IN_ROOM ⇄ INTERACTING → LEAVING → LOBBY`

- 상태 전이는 `shared/constants.js`의 `TRANSITIONS` 표대로만 일어난다. 표에 없는 전이는 `BAD_STATE`로 거절된다.
- `INTERACTING`은 의자·방석에 앉아 있는 동안이다. 앉아 있는 동안 이동 이벤트는 무시된다.
- 위치와 접속 상태의 최종 기준은 서버다. 화면은 먼저 움직여 보이고(예측), 서버가 거절하면 `POSITION_CORRECTED`로 되돌린다.

## 3. 실시간 이벤트

설계 문서의 6개 이벤트는 이름 그대로 쓴다. 구현하면서 필요한 보조 이벤트를 더했다.

| 이벤트 | 방향 | 내용 |
|---|---|---|
| `JOIN_ROOM` | 화면→서버 (응답 있음) | `{ appearance, status }` → `{ self, room, players, lamps, stats, now }` |
| `LEAVE_ROOM` | 양방향 | 나가기 요청 / 다른 사람에게 `{ id }` |
| `PLAYER_MOVED` | 양방향 | `{ x, y, dir, anim }` (발 위치, 월드 픽셀) |
| `PLAYER_STATE_CHANGED` | 양방향 | 상황·모습 바꾸기, 앉기·일어나기 알림 |
| `EMOTION_SENT` | 양방향 | `{ kind: 'emote' \| 'cheer', id }` (준비된 것만) |
| `USER_DISCONNECTED` | 서버→화면 | 연결이 끊긴 사람 `{ id }` |
| `PLAYER_JOINED` | 서버→화면 | 새로 들어온 사람 (추가) |
| `POSITION_CORRECTED` | 서버→화면 | 거절된 이동을 서버 위치로 되돌림 (추가) |
| `INTERACT` | 화면→서버 | `{ objectId, action: 'sit' \| 'use' \| 'stand' }` (추가) |
| `OBJECT_STATE` | 서버→화면 | 가로등이 밝아짐 `{ id, bright, now }` (추가) |
| `STATS` | 서버→화면 | 오늘 들른 사람, 함께 단 등불, 지금 머무는 사람 (추가) |
| `BLOCK_USER` / `REPORT_USER` | 화면→서버 | 차단 / 신고 (추가) |
| `NOTICE` | 서버→화면 | 안내 문구 (추가) |
| `SESSION_REPLACED` | 서버→화면 | 같은 사람이 다른 창으로 들어와 이 창을 정리함 (추가) |

요청형 이벤트는 Socket.IO 응답(ack)으로 `{ ok: true, ... }` 또는 `{ ok: false, code, text }`를 돌려준다.
거절 코드: `BAD_INPUT`, `BAD_STATE`, `TOO_FAST`, `TOO_FAR`, `FULL`, `RESTRICTED`, `NOT_FOUND`.

## 4. 익명성과 저장하는 데이터

- 가입이 없다. 첫 방문 때 서버가 무작위 토큰을 주고, 브라우저 `localStorage`에 그 토큰만 둔다. 서버는 토큰의 SHA-256 해시만 저장한다.
- 다른 사람에게 보이는 것은 입장할 때마다 새로 붙는 공개 id(10자리 16진수), 동물 별명(예: "조용한 고양이"), 아바타, 고른 상황뿐이다. 내부 게스트 id와 토큰은 밖으로 나가지 않는다.
- 저장하는 표: `guests`(토큰 해시, 처음·마지막 방문 시각, 표현 제한 시각), `blocks`, `reports`(사유는 고정 목록), `daily_stats`(날짜별 방문 수와 등불 수).
- 이름, 연락처, 취업 이력, IP는 저장하지 않는다. 세션 발급 빈도 제한을 위해 IP별 요청 수를 메모리에서 1분 동안만 센다.

## 5. 안전 장치

| 장치 | 값 (`LIMITS`) |
|---|---|
| 자유 채팅 없음 | 표현 8개, 응원 한마디 8개만 보낼 수 있다 (DEC-03). 그래서 문구 필터가 필요 없다 |
| 표현 빈도 | 1.2초에 한 번, 10초에 4번까지 |
| 상황·모습 바꾸기 | 1.5초에 한 번 |
| 이동 검증 | 초당 64px, 지연 여유 1.35배, 최대 0.75초치 누적. 벽·물·건물·막는 물건을 지나가거나 순간이동하면 되돌림 |
| 이동 폭주 | 1초에 30번 넘는 이동은 무시하고 비정상으로 센다 |
| 비정상 이벤트 | 잘못된 입력·상태·폭주·모르는 이벤트가 1분에 60번을 넘으면 연결을 끊는다 |
| 메시지 크기 | 4KB 넘는 소켓 메시지, 2KB 넘는 HTTP 본문은 받지 않는다 |
| 차단 | 차단한 사람의 모습·움직임·표현이 내 화면에서만 사라진다. 상대에게 알리지 않는다. 다시 들어와도 유지되고, "차단 모두 풀기"가 있다 |
| 신고 | 사유 3가지 중 고른다. 같은 사람의 같은 대상 신고는 30분에 한 번으로 친다. 30분 안에 서로 다른 3명이 신고하면 대상의 표현을 30분 멈춘다 |
| 중복 접속 | 같은 토큰으로 새 창이 들어오면 먼저 연 창에 `SESSION_REPLACED`를 보내고 정리한다 |
| 연결 끊김 | 다른 사람에게 `USER_DISCONNECTED`. 60초 안에 돌아오면 같은 방, 같은 자리, 같은 별명으로 돌려준다. 화면은 자동으로 다시 잇고 다시 입장한다 |
| 방 인원 | 한 방에 30명. 차면 새 정거장(방)이 열린다 |

## 6. 상호작용

- 앉기: 벤치 4개(각 2자리), 평상 방석 6개, 카페 테라스 의자 4개, 버스 정류장 의자 3자리. 한 자리에 한 사람만 앉는다. 끊기거나 나가면 자리가 빈다.
- 가로등 13개: 누르면 2분 동안 더 밝아지고, 같은 방 모두에게 보인다 (사람마다 8초에 한 번).
- 응원 등불 나무: 등불을 하나 달면 오늘의 등불 수가 모든 방에 함께 쌓이고, 나무에 등불이 하나씩 늘어난다 (최대 30개 표시, 사람마다 3분에 하나).
- 자판기(따뜻한 음료 문구), 버스 안내판, 오늘의 정거장 게시판(오늘 들른 사람·등불·지금 인원), 표지판 3개.
- 순위, 점수, 접속 시간, 합격 여부는 어디에도 보이지 않는다 (DEC-04).

## 7. 설계와 달라졌거나 아직 하지 않은 것

- 보조 이벤트를 더했다 (3절 표의 "추가").
- DB는 설계대로 SQLite지만, 별도 네이티브 모듈 없이 Node 22.5+에 들어 있는 `node:sqlite`를 쓴다. 그래서 Node 22.5 이상이 필요하다. 실행할 때 실험 기능 경고가 한 줄 나올 수 있다.
- 키보드는 Phaser 키 입력 대신 `client/src/game/keys.js`가 물리 키 위치(`KeyboardEvent.code`)로 읽는다. Windows에서 한글 입력 상태면 글자 키가 `Process`(keyCode 229)로 들어와 WASD·E가 먹지 않기 때문이다. 숫자 1~8도 같은 방식으로 읽는다.
- 픽셀 아트(타일, 캐릭터, 사물, 표현 아이콘)는 이미지 파일 없이 모두 코드로 그린다. 글꼴은 갈무리(Galmuri, OFL-1.1)를 쓴다.
- Phase 6 중 배경음악·환경음은 아직 없다. 반응형은 좁은 화면에서 패널이 겹치지 않을 정도만 맞췄다 (PC 우선).
- "부적절한 문구 및 개인정보 노출 제한"은 자유 입력을 아예 두지 않는 방식으로 해결했다.
- 운영자용 신고 검토 화면은 아직 없다. 신고는 `reports` 표에 쌓인다.

## 8. 검증

- `npm test`: 서버 통합 테스트 24개. 설계 문서 07의 TC-01~TC-09, 예외 상황 6가지(연결 끊김, 빠른 키 반복, 중복 입장, 같은 오브젝트 동시 사용, 잘못된 위치, 비정상 이벤트 반복), 차단·신고, 20명 동시 이동 전달, 30명 방 나누기, 세션 발급 빈도 제한.
- `npm run e2e`: 실제 브라우저 두 개로 입장 → 아바타 → 이동 → 충돌 → 앉기 → 표현·응원 → 상황 바꾸기 → 신고 창·차단 → 연결 끊김 복구 → 퇴장 → 중복 창 정리 → 한글 입력 상태 키 입력까지 14단계. 화면은 `test-results/`에 남는다.
