// 서버와 클라이언트가 함께 쓰는 정의. 여기 값을 바꾸면 양쪽이 같이 바뀐다.

export const TILE = 16;
export const SPEED = 64; // 월드 픽셀/초

// 실시간 이벤트 이름 (설계 문서 04/05의 이벤트 목록 + 보조 이벤트)
export const EV = Object.freeze({
  JOIN_ROOM: 'JOIN_ROOM',
  LEAVE_ROOM: 'LEAVE_ROOM',
  PLAYER_MOVED: 'PLAYER_MOVED',
  PLAYER_STATE_CHANGED: 'PLAYER_STATE_CHANGED',
  EMOTION_SENT: 'EMOTION_SENT',
  USER_DISCONNECTED: 'USER_DISCONNECTED',
  PLAYER_JOINED: 'PLAYER_JOINED',
  POSITION_CORRECTED: 'POSITION_CORRECTED',
  INTERACT: 'INTERACT',
  OBJECT_STATE: 'OBJECT_STATE',
  STATS: 'STATS',
  BLOCK_USER: 'BLOCK_USER',
  REPORT_USER: 'REPORT_USER',
  NOTICE: 'NOTICE',
  SESSION_REPLACED: 'SESSION_REPLACED',
});

// 사용자 상태 (설계 문서 04: 상태 관리)
export const ST = Object.freeze({
  DISCONNECTED: 'DISCONNECTED',
  CONNECTING: 'CONNECTING',
  LOBBY: 'LOBBY',
  IN_ROOM: 'IN_ROOM',
  INTERACTING: 'INTERACTING',
  LEAVING: 'LEAVING',
});

export const TRANSITIONS = Object.freeze({
  DISCONNECTED: ['CONNECTING'],
  CONNECTING: ['LOBBY', 'DISCONNECTED'],
  LOBBY: ['IN_ROOM', 'DISCONNECTED'],
  IN_ROOM: ['INTERACTING', 'LEAVING'],
  INTERACTING: ['IN_ROOM', 'LEAVING'],
  LEAVING: ['LOBBY', 'DISCONNECTED'],
});

export const STATUSES = [
  { id: 'none', label: '표시 안 함' },
  { id: 'rejected', label: '오늘 서류 탈락' },
  { id: 'interview', label: '면접을 보고 왔어요' },
  { id: 'waiting', label: '결과를 기다리는 중' },
  { id: 'preparing', label: '취업 준비 중' },
  { id: 'resting', label: '오늘은 그냥 쉬고 싶어요' },
];

export const EMOTES = [
  { id: 'wave', label: '손 흔들기' },
  { id: 'heart', label: '마음' },
  { id: 'pat', label: '토닥토닥' },
  { id: 'tea', label: '따뜻한 차' },
  { id: 'nod', label: '끄덕끄덕' },
  { id: 'sparkle', label: '반짝' },
  { id: 'music', label: '흥얼흥얼' },
  { id: 'sleepy', label: '졸려요' },
];

export const CHEERS = [
  { id: 'c1', text: '오늘도 수고했어요' },
  { id: 'c2', text: '여기 있어 줘서 다행이에요' },
  { id: 'c3', text: '천천히 가도 괜찮아요' },
  { id: 'c4', text: '결과가 어떻든 당신 탓이 아니에요' },
  { id: 'c5', text: '같이 기다릴게요' },
  { id: 'c6', text: '밥은 챙겨 먹었어요?' },
  { id: 'c7', text: '잠깐 쉬어 가요' },
  { id: 'c8', text: '응원하고 있어요' },
];

export const REPORT_REASONS = [
  { id: 'spam', label: '같은 표현을 계속 보내요' },
  { id: 'follow', label: '따라다니며 불편하게 해요' },
  { id: 'other', label: '그 밖의 불쾌한 행동' },
];

export const APPEARANCE = Object.freeze({
  hairStyle: ['짧은 머리', '단발', '긴 머리', '곱슬', '묶은 머리'],
  hair: ['#2b2230', '#5b3a29', '#8a5a34', '#c9a063', '#6d6a78', '#9b3d3d'],
  skin: ['#f6d7b8', '#eac4a0', '#d6a27c', '#a8714f'],
  top: ['#d9826b', '#e8c46a', '#6f9e7a', '#5f86b5', '#8c6bb0', '#e9e1d2', '#3f4a5c', '#c55a7a'],
  acc: ['없음', '비니', '안경', '목도리', '헤드폰'],
});

export const DEFAULT_APPEARANCE = { hairStyle: 0, hair: 0, skin: 1, top: 0, acc: 0 };

export const LIMITS = Object.freeze({
  roomCap: 30,
  emoteCooldownMs: 1200,
  emoteBurst: 4, // 10초 안에 최대 4번
  emoteWindowMs: 10_000,
  stateCooldownMs: 1500,
  interactCooldownMs: 400,
  lanternCooldownMs: 3 * 60_000,
  lampCooldownMs: 8_000,
  lampBrightMs: 2 * 60_000,
  reconnectGraceMs: 60_000,
  reportWindowMs: 30 * 60_000,
  reportThreshold: 3,
  restrictMs: 30 * 60_000,
  badEventsPerMinute: 60,
  moveBudgetSec: 0.75, // 이동 허용량을 몇 초치까지 모아 둘 수 있는지
  moveTolerance: 1.35, // 지연·떨림을 감안한 속도 여유
  interactRange: 26,
});

export const isAppearance = (a) =>
  a && typeof a === 'object' &&
  Object.keys(APPEARANCE).every((k) => Number.isInteger(a[k]) && a[k] >= 0 && a[k] < APPEARANCE[k].length);

export const cleanAppearance = (a) => {
  const o = {};
  for (const k of Object.keys(APPEARANCE)) o[k] = a[k];
  return o;
};

export const statusLabel = (id) => (STATUSES.find((s) => s.id === id) || STATUSES[0]).label;
