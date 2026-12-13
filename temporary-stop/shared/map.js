// 잠깐정거장 마을 맵. 서버(충돌 검증)와 클라이언트(그리기)가 같은 데이터를 쓴다.
import { TILE } from './constants.js';

export const MAP_W = 48;
export const MAP_H = 30;

// 타일 문자
// . 잔디  p 돌길·광장  s 보도  = 도로  - 도로 차선  ~ 연못  w 평상 마루  k 카페 테라스
// R 카페 지붕  Q 집 지붕  # 벽  W 불 켜진 창  D 문  h 산울타리  f 화단  T 나무
export const BLOCK_TILES = new Set(['~', 'R', 'Q', '#', 'W', 'D', 'h', 'f', 'T']);

function paint() {
  const g = Array.from({ length: MAP_H }, () => Array(MAP_W).fill('.'));
  const R = (x, y, w, h, c) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (j >= 0 && j < MAP_H && i >= 0 && i < MAP_W) g[j][i] = c;
  };
  const P = (list, c) => list.forEach(([x, y]) => R(x, y, 1, 1, c));

  // 도로와 보도
  R(0, 19, MAP_W, 1, 's');
  R(0, 20, MAP_W, 3, '=');
  R(0, 21, MAP_W, 1, '-');
  R(0, 23, MAP_W, 1, 's');
  R(25, 18, 6, 1, 's'); // 정류장 앞

  // 공원 산책로와 광장
  R(2, 10, 44, 2, 'p');
  R(22, 2, 2, 17, 'p');
  R(19, 7, 8, 7, 'p');

  // 연못
  R(27, 3, 5, 3, '~');
  R(28, 6, 3, 1, '~');

  // 평상 쉼터 (마루와 산울타리)
  R(3, 3, 7, 4, 'w');
  R(2, 2, 9, 1, 'h');
  R(2, 2, 1, 6, 'h');
  R(10, 2, 1, 5, 'h');

  // 카페 '잠깐'
  R(35, 1, 11, 3, 'R');
  R(35, 4, 11, 2, '#');
  P([[36, 4], [37, 4], [38, 4], [42, 4], [43, 4], [44, 4], [36, 5], [38, 5], [42, 5], [44, 5]], 'W');
  P([[40, 5]], 'D');
  R(35, 6, 11, 3, 'k');

  // 길 건너 집들
  R(3, 25, 8, 2, 'Q');
  R(3, 27, 8, 1, '#');
  P([[4, 27], [5, 27], [9, 27]], 'W');
  P([[7, 27]], 'D');
  R(37, 25, 8, 2, 'Q');
  R(37, 27, 8, 1, '#');
  P([[38, 27], [42, 27], [43, 27]], 'W');
  P([[40, 27]], 'D');
  R(14, 25, 5, 1, 'f');
  R(28, 25, 5, 1, 'f');

  // 나무
  P([
    [13, 3], [15, 5], [13, 7], [17, 3], [19, 4], [25, 3], [33, 3], [33, 6], [16, 8],
    [14, 14], [13, 16], [17, 16], [30, 15], [33, 13], [34, 16], [28, 16],
    [2, 13], [5, 15], [8, 13], [10, 16], [3, 17], [40, 13], [43, 15], [45, 12], [38, 16], [46, 9],
    [12, 4], [20, 26], [24, 27], [33, 27], [46, 25], [1, 25], [13, 27],
  ], 'T');

  // 가장자리 숲 (도로 구간은 보이지 않는 벽)
  R(0, 0, MAP_W, 1, 'T');
  R(0, MAP_H - 1, MAP_W, 1, 'T');
  for (let y = 0; y < MAP_H; y++) {
    if (y < 19 || y > 23) { g[y][0] = 'T'; g[y][MAP_W - 1] = 'T'; }
  }
  return g.map((r) => r.join(''));
}

export const TILES = paint();

const c = (t) => t * TILE + TILE / 2; // 타일 중심 픽셀

// 상호작용 오브젝트. rect는 타일 단위 [x, y, w, h]
const seat = (tx, ty, dir, standTy = ty, oy = 2) => ({ x: c(tx), y: c(ty) + oy, dir, sx: c(tx), sy: c(standTy) + oy });

export const OBJECTS = [
  { id: 'bench-1', type: 'bench', rect: [17, 9, 2, 1], block: true, seats: [seat(17, 9, 'down', 10), seat(18, 9, 'down', 10)] },
  { id: 'bench-2', type: 'bench', rect: [27, 13, 2, 1], block: true, seats: [seat(27, 13, 'down', 14), seat(28, 13, 'down', 14)] },
  { id: 'bench-3', type: 'bench', rect: [31, 7, 2, 1], block: true, seats: [seat(31, 7, 'down', 8), seat(32, 7, 'down', 8)] },
  { id: 'bench-4', type: 'bench', rect: [6, 12, 2, 1], block: true, seats: [seat(6, 12, 'down', 13), seat(7, 12, 'down', 13)] },

  { id: 'soban', type: 'soban', rect: [6, 4, 1, 1], block: true },
  { id: 'mat-1', type: 'mat', rect: [5, 4, 1, 1], block: false, seats: [seat(5, 4, 'right')] },
  { id: 'mat-2', type: 'mat', rect: [7, 4, 1, 1], block: false, seats: [seat(7, 4, 'left')] },
  { id: 'mat-3', type: 'mat', rect: [6, 3, 1, 1], block: false, seats: [seat(6, 3, 'down')] },
  { id: 'mat-4', type: 'mat', rect: [6, 5, 1, 1], block: false, seats: [seat(6, 5, 'up')] },
  { id: 'mat-5', type: 'mat', rect: [3, 6, 1, 1], block: false, seats: [seat(3, 6, 'down')] },
  { id: 'mat-6', type: 'mat', rect: [9, 6, 1, 1], block: false, seats: [seat(9, 6, 'down')] },

  { id: 'table-1', type: 'table', rect: [37, 7, 1, 1], block: true, seats: [seat(36, 7, 'right'), seat(38, 7, 'left')] },
  { id: 'table-2', type: 'table', rect: [42, 7, 1, 1], block: true, seats: [seat(41, 7, 'right'), seat(43, 7, 'left')] },

  { id: 'shelter', type: 'shelter', rect: [25, 17, 6, 1], block: true, seats: [seat(26, 18, 'down', 18, -2), seat(28, 18, 'down', 18, -2), seat(30, 18, 'down', 18, -2)] },
  { id: 'bus-sign', type: 'busSign', rect: [31, 19, 1, 1], block: true },
  { id: 'vending', type: 'vending', rect: [32, 18, 1, 1], block: true },
  { id: 'board', type: 'board', rect: [24, 18, 1, 1], block: true },

  { id: 'lantern-tree', type: 'lanternTree', rect: [22, 9, 2, 2], block: true },

  ...[[21, 6], [24, 6], [21, 14], [24, 14], [12, 9], [34, 12], [9, 9], [39, 9], [6, 18], [14, 18], [20, 18], [36, 18], [44, 18]]
    .map(([x, y], i) => ({ id: 'lamp-' + (i + 1), type: 'lamp', rect: [x, y, 1, 1], block: true })),

  { id: 'sign-rest', type: 'sign', rect: [11, 9, 1, 1], block: true, text: '평상 쉼터' },
  { id: 'sign-cafe', type: 'sign', rect: [34, 9, 1, 1], block: true, text: '카페 잠깐' },
  { id: 'sign-park', type: 'sign', rect: [18, 14, 1, 1], block: true, text: '작은 공원' },
];

export const OBJECT_BY_ID = new Map(OBJECTS.map((o) => [o.id, o]));

export const SPAWN = { x: c(28), y: c(19) + 2 };

// 충돌 격자: 막힌 타일 + 막는 오브젝트
export const GRID = (() => {
  const grid = new Uint8Array(MAP_W * MAP_H);
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      if (BLOCK_TILES.has(TILES[y][x]) || x === 0 || y === 0 || x === MAP_W - 1 || y === MAP_H - 1) grid[y * MAP_W + x] = 1;
    }
  }
  for (const o of OBJECTS) {
    if (!o.block) continue;
    const [x, y, w, h] = o.rect;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) grid[j * MAP_W + i] = 1;
  }
  return grid;
})();

export const WORLD_W = MAP_W * TILE;
export const WORLD_H = MAP_H * TILE;

// 발 위치(x, y) 기준 충돌 상자: 가로 10px, 세로 5px
export function canStand(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const pts = [[x - 5, y - 5], [x + 4, y - 5], [x - 5, y - 1], [x + 4, y - 1]];
  for (const [px, py] of pts) {
    const tx = Math.floor(px / TILE);
    const ty = Math.floor(py / TILE);
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return false;
    if (GRID[ty * MAP_W + tx]) return false;
  }
  return true;
}

// 두 점 사이를 촘촘히 확인해 벽을 뚫고 지나가지 못하게 한다
export function pathClear(x0, y0, x1, y1) {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.max(1, Math.ceil(d / 3));
  for (let i = 1; i <= n; i++) {
    if (!canStand(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n)) return false;
  }
  return true;
}

// 축별로 미끄러지며 움직이기 (클라이언트 예측과 서버 보정이 같은 규칙을 쓴다)
export function slide(x, y, dx, dy) {
  let nx = x, ny = y;
  if (dx && canStand(x + dx, y)) nx = x + dx;
  if (dy && canStand(nx, y + dy)) ny = y + dy;
  return [nx, ny];
}

export function distToRect(x, y, rect) {
  const [rx, ry, rw, rh] = rect.map((v) => v * TILE);
  const dx = Math.max(rx - x, 0, x - (rx + rw));
  const dy = Math.max(ry - (y - 3), 0, (y - 3) - (ry + rh));
  return Math.hypot(dx, dy);
}

// 발 위치에서 가장 가까운 상호작용 대상
export function nearestObject(x, y, range = 12) {
  let best = null, bd = Infinity;
  for (const o of OBJECTS) {
    if (o.type === 'soban') continue;
    let d = distToRect(x, y, o.rect);
    if (o.seats) for (const s of o.seats) d = Math.min(d, Math.hypot(s.sx - x, s.sy - y) - 4, Math.hypot(s.x - x, s.y - y) - 4);
    if (d <= range && d < bd) { bd = d; best = o; }
  }
  return best;
}
