// LOOPLAND 픽셀 아트 팔레트(디자인 시스템). 지도, 아이콘, 화면 장식이 모두 이 색만 쓴다.
// 지역 색: 유리숲 청록·민트, 기계항구 구리·황동·주황, 관측소 남색·은색. 외곽선은 모두 ink.

export const C = {
  ink: '#120e24',
  shadow: '#231d40',
  white: '#f4f1e8',
  // 하늘
  sky0: '#0a0f2c', sky1: '#111a45', sky2: '#1b2a63', sky3: '#2b3d80',
  cloud: '#c9d4f2', cloudShade: '#8a97c4', star: '#fff6c8',
  // 섬 아래 바위
  rockLight: '#6f5d86', rock: '#4b3d63', rockDark: '#2f2645',
  // 유리숲
  forestDark: '#17534f', forest: '#25877a', forestLight: '#4cc2a6', mint: '#a6f0d4', glass: '#dcfff5', leaf: '#7fd47a',
  // 기계항구
  rust: '#6b3524', copper: '#b8693a', brass: '#d9a441', orange: '#f08a3c', wood: '#8a5a3a', woodDark: '#5e3a22', steel: '#5d6475', steelDark: '#3b3f4f',
  // 관측소
  navyDark: '#161d45', navy: '#263374', navyLight: '#3e50a3', silver: '#c3cbe0', silverDark: '#8792b5', lavender: '#a7b4f0',
  // 공통 강조
  water: '#3fa7d6', waterLight: '#9ee3ff', light: '#ffe48a', glow: '#fff3c2', amber: '#f2a93b', red: '#e05a4f', violet: '#b88cff', skin: '#f2c79a',
} as const;

export type AreaId = 'forest' | 'harbor' | 'observatory';

/** 지역별 땅·길·바닥 타일 색 */
export const AREA_STYLE: Record<AreaId, { ground: string; groundLight: string; groundDark: string; path: string; tileA: string; tileB: string; accent: string; label: string }> = {
  forest: { ground: C.forest, groundLight: C.forestLight, groundDark: C.forestDark, path: C.mint, tileA: C.mint, tileB: C.glass, accent: C.mint, label: '유리숲' },
  harbor: { ground: C.wood, groundLight: C.brass, groundDark: C.woodDark, path: C.brass, tileA: C.copper, tileB: C.wood, accent: C.orange, label: '기계항구' },
  observatory: { ground: C.navy, groundLight: C.navyLight, groundDark: C.navyDark, path: C.silverDark, tileA: C.silver, tileB: C.navyLight, accent: C.silver, label: '침묵의 관측소' },
};

/** 역할 색(에이전트 망토) */
export const ROLE_COLOR: Record<string, string> = { explorer: C.orange, analyst: C.water, architect: C.brass };
export const ROLE_LABEL: Record<string, string> = { explorer: '탐험가', analyst: '분석가', architect: '설계자' };

/** 에이전트를 구분하는 색(자리 순서). 로그 줄과 지도 이름표가 같은 색을 쓴다. */
export const AGENT_COLORS = ['#ff7a59', '#59c3ff', '#ffd25a', '#9bf07a', '#e58cff', '#ff9fb8'];

/** 스프라이트 문자 → 색. '.'은 투명. */
export const PIXEL: Record<string, string> = {
  k: C.ink, w: C.white, g: C.glass, m: C.mint, t: C.forestLight, T: C.forest, F: C.forestDark, l: C.leaf,
  b: C.brass, c: C.copper, o: C.orange, r: C.rust, d: C.wood, D: C.woodDark, e: C.steel, E: C.steelDark,
  s: C.silver, S: C.silverDark, n: C.navy, N: C.navyDark, L: C.navyLight, v: C.lavender,
  u: C.water, U: C.waterLight, y: C.light, Y: C.glow, a: C.amber, x: C.red, h: C.skin, p: C.rock, P: C.rockDark, q: C.rockLight, i: C.violet,
};
