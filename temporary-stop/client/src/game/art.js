// 잠깐정거장의 모든 픽셀 아트를 코드로 그린다. 외부 이미지 파일을 쓰지 않는다.
import { TILE, APPEARANCE } from '../../../shared/constants.js';
import { TILES, MAP_W, MAP_H, OBJECTS } from '../../../shared/map.js';

export const OUTLINE = '#1e1828';

const hash = (x, y, s = 0) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  return [c, g];
}
const R = (g, x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };

export function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f)));
  const r = ch(n >> 16), gg = ch((n >> 8) & 255), b = ch(n & 255);
  return '#' + ((1 << 24) | (r << 16) | (gg << 8) | b).toString(16).slice(1);
}

// 픽셀 격자: 색을 칠하고 외곽선을 두른 뒤 캔버스에 찍는다
class Grid {
  constructor(w, h) { this.w = w; this.h = h; this.a = new Array(w * h).fill(null); }
  set(x, y, c) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.a[y * this.w + x] = c; }
  get(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.a[y * this.w + x] : null; }
  rect(x, y, w, h, c) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c); }
  // 문자 그림: '.'과 ' '는 비움
  art(x0, y0, rows, pal) {
    rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const ch = r[i]; if (ch !== '.' && ch !== ' ' && pal[ch]) this.set(x0 + i, y0 + j, pal[ch]); } });
  }
  shift(dy) {
    const b = new Array(this.w * this.h).fill(null);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { const ny = y + dy; if (ny >= 0 && ny < this.h) b[ny * this.w + x] = this.a[y * this.w + x]; }
    this.a = b;
  }
  padded(n = 1) {
    const P = new Grid(this.w + n * 2, this.h + n * 2);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) P.a[(y + n) * P.w + x + n] = this.a[y * this.w + x];
    return P;
  }
  outline(col = OUTLINE) {
    const src = this.a.slice();
    const filled = (x, y) => x >= 0 && y >= 0 && x < this.w && y < this.h && src[y * this.w + x];
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (src[y * this.w + x]) continue;
      if (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1)) this.a[y * this.w + x] = col;
    }
  }
  draw(g, ox = 0, oy = 0, flip = false) {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const c = this.a[y * this.w + x];
      if (c) R(g, ox + (flip ? this.w - 1 - x : x), oy + y, 1, 1, c);
    }
  }
}

// ---------------------------------------------------------------- 캐릭터
export const CHAR_W = 16;
export const CHAR_H = 24;
export const DIR_ROW = { down: 0, up: 1, left: 2, right: 2 };
export const FRAME = { idle: 0, walkA: 1, walkB: 2, sit: 3 };
export const frameIndex = (dir, f) => DIR_ROW[dir] * 4 + FRAME[f];

const BEANIE = '#d8735f';
const SCARF = '#c94f5a';
const PHONES = '#5a5f7a';

function headDown(G, P) {
  G.art(0, 2, [
    '.....SSSSSS.....',
    '...SSSSSSSSSS...',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '..sSSSSSSSSSSs..',
    '...sSSSSSSSSs...',
    '....ssSSSSss....',
    '......ssss......',
  ], P);
  G.rect(5, 8, 1, 2, P.E); G.rect(10, 8, 1, 2, P.E);
  G.set(5, 8, P.e); G.set(10, 8, P.e);
  G.set(4, 10, P.B); G.set(11, 10, P.B);
  G.set(7, 11, P.m); G.set(8, 11, P.m);
}
function headUp(G, P) {
  G.art(0, 2, [
    '.....SSSSSS.....',
    '...SSSSSSSSSS...',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '...SSSSSSSSSS...',
    '....SSSSSSSS....',
    '......ssss......',
  ], P);
}
function headLeft(G, P) {
  G.art(0, 2, [
    '.....SSSSSS.....',
    '...SSSSSSSSSS...',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '.SSSSSSSSSSSSS..',
    '..SSSSSSSSSSSS..',
    '..SSSSSSSSSSSs..',
    '...SSSSSSSSSs...',
    '....sSSSSSss....',
    '.......ssss.....',
  ], P);
  G.rect(4, 8, 1, 2, P.E); G.set(4, 8, P.e);
  G.set(5, 10, P.B);
  G.set(3, 11, P.m);
}

// 머리 모양: 0 짧은 머리, 1 단발, 2 긴 머리, 3 곱슬, 4 묶은 머리
function hairBack(G, P, dir, style) {
  // 몸 뒤로 내려오는 머리 (몸보다 먼저 그림)
  if (dir === 'down' || dir === 'left') {
    if (style === 2) {
      if (dir === 'down') { G.rect(2, 8, 2, 10, P.H); G.rect(12, 8, 2, 10, P.H); G.rect(2, 16, 2, 2, P.h); G.rect(12, 16, 2, 2, P.h); }
      else { G.rect(9, 8, 5, 10, P.H); G.rect(9, 16, 5, 2, P.h); }
    }
  }
}
function hairFront(G, P, dir, style) {
  const H = P.H, h = P.h;
  if (style === 3) {
    // 곱슬: 둥글게 부푼 윤곽
    const bumps = dir === 'up'
      ? ['...H.HH.HH.H....', '..HHHHHHHHHHH...', '.HHHHHHHHHHHHH..', '.HHHHHHHHHHHHHH.', '.HHHHHHHHHHHHHH.', 'HHHHHHHHHHHHHHH.', '.HHHHHHHHHHHHHH.', 'HHHHHHHHHHHHHHH.', '.HHHHHHHHHHHHHH.', '.HhHHhHHhHHhHH..', '..h.hh..hh.h....']
      : dir === 'down'
        ? ['...H.HH.HH.H....', '..HHHHHHHHHHH...', '.HHHHHHHHHHHHH..', '.HHHHHHHHHHHHHH.', 'HHHhHHhHHhHHHHH.', 'HHH........HHHH.', '.HH.........HH..', 'HH..........HH..', '.H...........H..']
        : ['...H.HH.HH.H....', '..HHHHHHHHHHH...', '.HHHHHHHHHHHHH..', '.HHHHHHHHHHHHHH.', '.HhHHhHHHHHHHHHH', '.H.....HHHHHHHH.', '.......HHHHHHHH.', '........HHHHHHHH', '........HHHHHHH.', '.........HhHHh..'];
    G.art(0, 0, bumps, { H, h });
    return;
  }
  if (dir === 'up') {
    G.art(0, 1, [
      '.....HHHHHH.....',
      '...HHHHHHHHHH...',
      '..HHHHHHHHHHHH..',
      '..HHHHHHHHHHHH..',
      '..HHHHHHHHHHHH..',
      '..HHHHHHHHHHHH..',
      '..HHHHHHHHHHHH..',
      '..HHHHHHHHHHHH..',
      '..HhHHHHHHHHhH..',
      '...hHHHHHHHHh...',
    ], { H, h });
    if (style === 0) { G.rect(4, 11, 8, 1, h); }
    if (style === 1) { G.rect(2, 11, 12, 2, H); G.rect(2, 12, 12, 1, h); G.set(1, 9, H); G.set(14, 9, H); G.rect(1, 10, 1, 3, H); G.rect(14, 10, 1, 3, H); }
    if (style === 2) { G.rect(3, 11, 10, 7, H); G.rect(3, 17, 10, 1, h); G.rect(7, 12, 1, 5, h); }
    if (style === 4) { G.rect(4, 11, 8, 1, H); G.rect(7, 12, 2, 5, H); G.rect(6, 11, 4, 2, h); G.set(7, 16, h); G.set(8, 16, h); }
    return;
  }
  if (dir === 'down') {
    G.art(0, 1, [
      '.....HHHHHH.....',
      '...HHHHHHHHHH...',
      '..HHHHHHHHHHHH..',
      '..HHHHHHHHHHHH..',
      '..HHHHHHHHHHHH..',
      '..HHhHHHhHHHHH..',
      '..HH.h..H...HH..',
    ], { H, h });
    if (style === 0) { G.rect(2, 8, 1, 2, H); G.rect(13, 8, 1, 2, H); }
    if (style === 1) { G.rect(1, 6, 3, 7, H); G.rect(12, 6, 3, 7, H); G.rect(1, 12, 3, 1, h); G.rect(12, 12, 3, 1, h); }
    if (style === 2) { G.rect(1, 6, 3, 6, H); G.rect(12, 6, 3, 6, H); }
    if (style === 4) { G.rect(2, 8, 1, 2, H); G.rect(13, 8, 1, 2, H); G.rect(6, 0, 4, 2, H); G.rect(7, 0, 2, 1, h); }
    return;
  }
  // left
  G.art(0, 1, [
    '.....HHHHHH.....',
    '...HHHHHHHHHH...',
    '..HHHHHHHHHHHH..',
    '..HHHHHHHHHHHH..',
    '..HHHHHHHHHHHH..',
    '..HhHHHHHHHHHH..',
    '..H.h..HHHHHHH..',
    '.......HHHHHHH..',
    '........HHHHHH..',
    '........HhHHH...',
  ], { H, h });
  if (style === 1) { G.rect(9, 9, 5, 4, H); G.rect(9, 12, 5, 1, h); G.set(14, 8, H); G.rect(14, 9, 1, 3, H); }
  if (style === 2) { G.rect(9, 9, 5, 3, H); }
  if (style === 4) { G.rect(13, 5, 2, 2, H); G.rect(14, 7, 2, 5, H); G.set(15, 11, h); G.set(14, 7, h); }
}

function body(G, P, dir, f) {
  const T = P.T, t = P.t, K = P.S, L = P.P, F = P.F;
  const sit = f === 'sit';
  if (dir === 'left') {
    G.rect(5, 14, 6, 6, T); G.rect(5, 19, 6, 1, t);
    const swing = f === 'walkA' ? -1 : f === 'walkB' ? 1 : 0;
    G.rect(7 + swing, 15, 2, 4, t); G.set(7 + swing, 19, K); G.set(8 + swing, 19, K);
    if (sit) {
      G.rect(3, 20, 7, 2, L); G.rect(2, 22, 3, 1, F); G.set(2, 21, F);
      return;
    }
    if (f === 'idle') { G.rect(6, 20, 4, 3, L); G.rect(5, 23, 3, 1, F); G.rect(8, 23, 3, 1, F); }
    else { G.rect(5, 20, 2, 3, L); G.rect(9, 20, 2, 3, L); G.rect(7, 20, 2, 1, L); G.rect(4, 23, 3, 1, F); G.rect(9, 23, 3, 1, F); }
    return;
  }
  G.rect(4, 14, 8, 6, T); G.rect(4, 19, 8, 1, t);
  if (dir === 'down') G.rect(7, 14, 2, 1, shade(T, 0.25));
  const a = f === 'walkA' ? 1 : f === 'walkB' ? -1 : 0;
  G.rect(3, 15 + Math.max(0, -a), 1, 4, t); G.set(3, 19 + Math.max(0, -a) - (a < 0 ? 1 : 0), K);
  G.rect(12, 15 + Math.max(0, a), 1, 4, t); G.set(12, 19 + Math.max(0, a) - (a > 0 ? 1 : 0), K);
  if (sit) {
    if (dir === 'down') { G.rect(4, 20, 8, 2, L); G.rect(4, 22, 3, 1, F); G.rect(9, 22, 3, 1, F); }
    else { G.rect(4, 20, 8, 2, L); }
    return;
  }
  G.rect(4, 20, 8, 1, L);
  const lL = f === 'walkB' ? 1 : 0, rL = f === 'walkA' ? 1 : 0;
  G.rect(5, 21, 2, 2 - lL, L); G.rect(4, 23 - lL, 3, 1, F);
  G.rect(9, 21, 2, 2 - rL, L); G.rect(9, 23 - rL, 3, 1, F);
}

function accessory(G, P, dir, acc) {
  if (acc === 1) { // 비니
    const k = shade(BEANIE, -0.22);
    G.art(0, 0, ['......kk........', '.....BBBBBB.....', '...BBBBBBBBBB...', '..BBBBBBBBBBBB..', '..BBBBBBBBBBBB..', '..kkkkkkkkkkkk..'], { B: BEANIE, k });
    if (dir === 'left') G.rect(13, 3, 1, 3, BEANIE);
  }
  if (acc === 2 && dir !== 'up') { // 안경
    const c = '#2a2433';
    if (dir === 'down') {
      for (const x0 of [4, 9]) { G.rect(x0, 7, 3, 1, c); G.rect(x0, 10, 3, 1, c); G.set(x0, 8, c); G.set(x0, 9, c); G.set(x0 + 2, 8, c); G.set(x0 + 2, 9, c); G.set(x0 + 1, 8, '#cfe3f0'); }
      G.set(7, 8, c); G.set(8, 8, c);
    } else {
      G.rect(3, 7, 3, 1, c); G.rect(3, 10, 3, 1, c); G.set(3, 8, c); G.set(3, 9, c); G.set(5, 8, c); G.set(5, 9, c); G.rect(6, 8, 3, 1, c); G.set(4, 8, '#cfe3f0');
    }
  }
  if (acc === 3) { // 목도리
    const d = shade(SCARF, -0.25);
    if (dir === 'left') { G.rect(4, 13, 8, 2, SCARF); G.rect(10, 15, 2, 3, SCARF); G.set(10, 17, d); G.rect(4, 14, 8, 1, d); }
    else {
      G.rect(3, 13, 10, 2, SCARF); G.rect(3, 14, 10, 1, d);
      if (dir === 'down') { G.rect(9, 15, 2, 3, SCARF); G.set(9, 17, d); G.set(10, 17, d); }
    }
  }
  if (acc === 4) { // 헤드폰
    const d = shade(PHONES, -0.3), l = shade(PHONES, 0.3);
    if (dir === 'left') { G.rect(5, 0, 6, 1, d); G.rect(4, 1, 1, 1, d); G.rect(11, 1, 1, 1, d); G.rect(8, 6, 3, 4, PHONES); G.set(8, 6, l); G.rect(8, 1, 1, 5, d); }
    else { G.rect(4, 0, 8, 1, d); G.set(3, 1, d); G.set(12, 1, d); G.rect(1, 6, 2, 4, PHONES); G.rect(13, 6, 2, 4, PHONES); G.set(1, 6, l); G.set(13, 6, l); G.rect(2, 2, 1, 4, d); G.rect(13, 2, 1, 4, d); }
  }
}

export function palette(a) {
  const skin = APPEARANCE.skin[a.skin] || APPEARANCE.skin[1];
  const hair = APPEARANCE.hair[a.hair] || APPEARANCE.hair[0];
  const top = APPEARANCE.top[a.top] || APPEARANCE.top[0];
  return {
    S: skin, s: shade(skin, -0.14), E: '#2a2030', e: '#4a3a52', B: '#ef9a8e', m: shade(skin, -0.3),
    H: hair, h: shade(hair, -0.28), T: top, t: shade(top, -0.2), P: '#3d3752', F: '#5a4038',
  };
}

export function characterFrame(a, dir, f) {
  const P = palette(a);
  const G = new Grid(CHAR_W, CHAR_H);
  const d = dir === 'right' ? 'left' : dir;
  hairBack(G, P, d, a.hairStyle);
  body(G, P, d, f);
  if (d === 'down') headDown(G, P); else if (d === 'up') headUp(G, P); else headLeft(G, P);
  hairFront(G, P, d, a.hairStyle);
  if (a.acc === 1) G.rect(0, 0, 16, 6, null); // 비니 아래 머리 정리
  accessory(G, P, d, a.acc);
  if (f === 'sit') {
    // 앉으면 윗몸이 2px 내려간다 (다리는 이미 앉은 모양)
    const legs = [];
    for (let y = 20; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) legs.push([x, y, G.get(x, y)]);
    G.shift(2);
    for (const [x, y, c] of legs) G.set(x, y, c);
  }
  if (f === 'walkA' || f === 'walkB') {
    // 걸을 때 윗몸이 살짝 들썩
    const keep = [];
    for (let y = 20; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) keep.push([x, y, G.get(x, y)]);
    G.shift(1);
    for (const [x, y, c] of keep) G.set(x, y, c);
  }
  G.outline();
  return G;
}

export const appearanceKey = (a) => `ch-${a.hairStyle}-${a.hair}-${a.skin}-${a.top}-${a.acc}`;

// 12프레임 시트: [아래, 위, 왼쪽] × [서기, 걷기A, 걷기B, 앉기]
export function characterSheet(a) {
  const [c, g] = canvas(CHAR_W * 12, CHAR_H);
  ['down', 'up', 'left'].forEach((dir, di) => {
    ['idle', 'walkA', 'walkB', 'sit'].forEach((f, fi) => characterFrame(a, dir, f).draw(g, (di * 4 + fi) * CHAR_W, 0));
  });
  return c;
}

// 미리보기용 한 장 (배율 확대)
export function drawPreview(target, a, dir = 'down', f = 'idle', scale = 6) {
  const g = target.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, target.width, target.height);
  const [c, cg] = canvas(CHAR_W, CHAR_H);
  characterFrame(a, dir, f).draw(cg, 0, 0, dir === 'right');
  const w = CHAR_W * scale, h = CHAR_H * scale;
  g.drawImage(c, Math.round((target.width - w) / 2), Math.round((target.height - h) / 2), w, h);
}

// ---------------------------------------------------------------- 바닥 타일
const GRASS = ['#4d7748', '#46703f', '#57834f', '#3e6639'];
const isGrass = (ch) => ch === '.' || ch === 'T';
const tileAt = (x, y) => (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H ? 'T' : TILES[y][x]);
const CROSSWALK = [21, 24]; // 횡단보도 x 범위 (타일)

function grassTile(g, px, py, tx, ty) {
  R(g, px, py, TILE, TILE, GRASS[0]);
  for (let i = 0; i < 9; i++) {
    const x = (hash(tx, ty, i) * 16) | 0, y = (hash(tx, ty, i + 40) * 16) | 0;
    R(g, px + x, py + y, 1, 1, hash(tx, ty, i + 80) < 0.5 ? GRASS[1] : GRASS[2]);
  }
  if (hash(tx, ty, 7) < 0.35) { const x = 2 + ((hash(tx, ty, 8) * 11) | 0), y = 3 + ((hash(tx, ty, 9) * 10) | 0); R(g, px + x, py + y, 1, 2, GRASS[3]); R(g, px + x + 2, py + y + 1, 1, 2, GRASS[3]); }
  if (hash(tx, ty, 11) < 0.08) {
    const x = 3 + ((hash(tx, ty, 12) * 10) | 0), y = 3 + ((hash(tx, ty, 13) * 10) | 0);
    const col = ['#f0d98a', '#e9a6b8', '#e8e4f0', '#b9c8f0'][(hash(tx, ty, 14) * 4) | 0];
    R(g, px + x - 1, py + y, 3, 1, col); R(g, px + x, py + y - 1, 1, 3, col); R(g, px + x, py + y, 1, 1, '#f6e7a8');
  }
}

function stoneTile(g, px, py, base, gap, hi) {
  R(g, px, py, TILE, TILE, base);
  for (let y = 0; y < TILE; y++) {
    const wy = py + y, row = Math.floor(wy / 6);
    for (let x = 0; x < TILE; x++) {
      const wx = px + x;
      if (wy % 6 === 5 || (wx + row * 3) % 8 === 7) R(g, wx, wy, 1, 1, gap);
      else if (wy % 6 === 0 && (wx + row * 3) % 8 === 0) R(g, wx, wy, 1, 1, hi);
      else if (hash(Math.floor((wx + row * 3) / 8), row, 3) < 0.25 && hash(wx, wy, 5) < 0.5) R(g, wx, wy, 1, 1, shade(base, -0.05));
    }
  }
}

function groundTile(g, tx, ty) {
  const ch = TILES[ty][tx];
  const px = tx * TILE, py = ty * TILE;
  switch (ch) {
    case '.': case 'T': grassTile(g, px, py, tx, ty); break;
    case 'p': stoneTile(g, px, py, '#b5a385', '#988769', '#cbbb9c'); break;
    case 's': {
      R(g, px, py, TILE, TILE, '#a6a19c');
      for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
        const wx = px + x, wy = py + y, row = Math.floor(wy / 4);
        if (wy % 4 === 3 || (wx + (row % 2) * 4) % 8 === 7) R(g, wx, wy, 1, 1, '#8b8682');
        else if (hash(Math.floor((wx + (row % 2) * 4) / 8), row, 2) < 0.3) R(g, wx, wy, 1, 1, '#afaaa5');
      }
      if (tileAt(tx, ty + 1) === '=') R(g, px, py + 14, TILE, 2, '#77726e');
      if (tileAt(tx, ty - 1) === '=') R(g, px, py, TILE, 1, '#77726e');
      break;
    }
    case '=': case '-': {
      R(g, px, py, TILE, TILE, '#3a3c47');
      for (let i = 0; i < 6; i++) R(g, px + ((hash(tx, ty, i) * 16) | 0), py + ((hash(tx, ty, i + 9) * 16) | 0), 1, 1, hash(tx, ty, i + 20) < 0.5 ? '#43454f' : '#33353f');
      const cross = tx >= CROSSWALK[0] && tx <= CROSSWALK[1];
      if (cross) { for (let x = 0; x < TILE; x++) if ((px + x) % 6 < 3) R(g, px + x, py + 1, 1, 14, '#cfcbc2'); }
      else if (ch === '-' && (px % 32) < 16) R(g, px + 2, py + 7, 10, 2, '#d8c36b');
      break;
    }
    case '~': {
      R(g, px, py, TILE, TILE, '#2b5576');
      for (let i = 0; i < 3; i++) { const x = (hash(tx, ty, i) * 12) | 0, y = 2 + ((hash(tx, ty, i + 5) * 12) | 0); R(g, px + x, py + y, 3, 1, '#3d7096'); }
      if (hash(tx, ty, 31) < 0.4) R(g, px + 5, py + 9, 2, 1, '#79a9c4');
      if (tileAt(tx, ty - 1) !== '~') R(g, px, py, TILE, 2, '#203f57');
      if (tileAt(tx - 1, ty) !== '~') R(g, px, py, 1, TILE, '#3a6a4f');
      if (tileAt(tx + 1, ty) !== '~') R(g, px + 15, py, 1, TILE, '#3a6a4f');
      if (tileAt(tx, ty + 1) !== '~') R(g, px, py + 15, TILE, 1, '#5a8aa6');
      break;
    }
    case 'w': {
      R(g, px, py, TILE, TILE, '#b07e4c');
      for (let y = 0; y < TILE; y++) {
        const wy = py + y;
        if (wy % 4 === 3) R(g, px, wy, TILE, 1, '#8d6139');
        else if (wy % 4 === 0) R(g, px, wy, TILE, 1, '#bd8d59');
      }
      for (let y = 0; y < TILE; y += 4) { const off = (((py + y) / 4) % 3) * 5; R(g, px + ((off + 3) % 16), py + y, 1, 3, '#8d6139'); }
      if (tileAt(tx, ty + 1) !== 'w') { R(g, px, py + 13, TILE, 3, '#7a522f'); R(g, px, py + 13, TILE, 1, '#5f3f24'); }
      break;
    }
    case 'k': {
      for (let y = 0; y < TILE; y += 8) for (let x = 0; x < TILE; x += 8) R(g, px + x, py + y, 8, 8, ((px + x + py + y) / 8) % 2 ? '#c8b596' : '#bba788');
      R(g, px, py + 15, TILE, 1, '#a89574');
      break;
    }
    case 'R': case 'Q': {
      const [base, dark, hi] = ch === 'R' ? ['#8a4a3b', '#6d382d', '#a35d4b'] : ['#4c5a77', '#3c4762', '#5d6d8e'];
      R(g, px, py, TILE, TILE, base);
      for (let y = 0; y < TILE; y++) {
        const wy = py + y;
        if (wy % 5 === 4) R(g, px, wy, TILE, 1, dark);
        else if (wy % 5 === 0) for (let x = 0; x < TILE; x++) if ((px + x + Math.floor(wy / 5) * 3) % 6 === 0) R(g, px + x, wy, 1, 1, hi);
      }
      for (let x = 0; x < TILE; x++) if ((px + x + Math.floor(py / 5) * 3) % 6 === 3) R(g, px + x, py + ((py % 5) + 2) % 5, 1, 2, dark);
      if (tileAt(tx, ty - 1) !== ch) R(g, px, py, TILE, 2, hi);
      const below = tileAt(tx, ty + 1);
      if (below !== ch) { R(g, px, py + 13, TILE, 3, dark); R(g, px, py + 15, TILE, 1, '#2a2228'); }
      break;
    }
    case '#': case 'W': case 'D': {
      const house = ty > 20;
      const wall = house ? '#d4c2a2' : '#e3d3b5';
      R(g, px, py, TILE, TILE, wall);
      for (let x = 0; x < TILE; x++) if (((px + x) % 8) === 0 && house) R(g, px + x, py, 1, TILE, shade(wall, -0.07));
      if (hash(tx, ty, 4) < 0.6) R(g, px + ((hash(tx, ty, 5) * 14) | 0), py + ((hash(tx, ty, 6) * 12) | 0), 2, 1, shade(wall, -0.05));
      if (tileAt(tx, ty + 1) !== '#' && tileAt(tx, ty + 1) !== 'W' && tileAt(tx, ty + 1) !== 'D') R(g, px, py + 13, TILE, 3, shade(wall, -0.25));
      if (ch === 'W') {
        R(g, px + 2, py + 3, 12, 10, '#6b4a35');
        R(g, px + 3, py + 4, 10, 8, '#ffd27a');
        R(g, px + 4, py + 5, 4, 3, '#ffe9b4');
        R(g, px + 7, py + 4, 1, 8, '#9a6c46'); R(g, px + 3, py + 7, 10, 1, '#9a6c46');
        R(g, px + 3, py + 4, 1, 8, '#e98f6f'); R(g, px + 12, py + 4, 1, 8, '#e98f6f');
        R(g, px + 1, py + 12, 14, 2, '#8a6a4a');
      }
      if (ch === 'D') {
        R(g, px + 3, py + 1, 10, 15, '#5c3d27');
        R(g, px + 4, py + 2, 8, 14, '#7a5236');
        R(g, px + 5, py + 3, 6, 3, '#ffd27a');
        R(g, px + 5, py + 8, 2, 5, '#6a4730'); R(g, px + 9, py + 8, 2, 5, '#6a4730');
        R(g, px + 10, py + 10, 1, 1, '#e7c15f');
        R(g, px + 2, py + 15, 12, 1, '#4a3122');
      }
      break;
    }
    case 'h': {
      R(g, px, py, TILE, TILE, '#355f38');
      for (let i = 0; i < 7; i++) {
        const x = (hash(tx, ty, i) * 13) | 0, y = (hash(tx, ty, i + 7) * 12) | 0;
        R(g, px + x, py + y, 3, 3, '#447846'); R(g, px + x, py + y, 1, 1, '#5a9158');
      }
      for (let i = 0; i < 4; i++) R(g, px + ((hash(tx, ty, i + 30) * 15) | 0), py + ((hash(tx, ty, i + 40) * 15) | 0), 1, 1, '#284a2c');
      if (!['h'].includes(tileAt(tx, ty + 1))) { R(g, px, py + 13, TILE, 3, '#284a2c'); }
      if (!['h'].includes(tileAt(tx, ty - 1))) R(g, px, py, TILE, 1, '#5a9158');
      break;
    }
    case 'f': {
      R(g, px, py, TILE, TILE, '#5c4131');
      R(g, px, py, TILE, 2, '#8f857a'); R(g, px, py + 14, TILE, 2, '#7b7166');
      for (let i = 0; i < 5; i++) {
        const x = 1 + ((hash(tx, ty, i) * 13) | 0), y = 4 + ((hash(tx, ty, i + 5) * 7) | 0);
        R(g, px + x, py + y + 1, 1, 2, '#4f8a4f'); R(g, px + x + 1, py + y + 2, 1, 1, '#4f8a4f');
        R(g, px + x - 1 + 1, py + y, 2, 2, ['#e8a0b4', '#f2d27a', '#f0ebe0', '#d98a6a'][(hash(tx, ty, i + 9) * 4) | 0]);
      }
      break;
    }
    default: grassTile(g, px, py, tx, ty);
  }
  // 풀이 길 위로 살짝 넘어온 가장자리
  if (['p', 's', 'k', 'w'].includes(ch)) {
    const lip = '#43693d';
    if (isGrass(tileAt(tx, ty - 1))) { R(g, px, py, TILE, 1, lip); for (let x = 0; x < TILE; x++) if (hash(px + x, py, 1) < 0.3) R(g, px + x, py + 1, 1, 1, lip); }
    if (isGrass(tileAt(tx, ty + 1))) R(g, px, py + 15, TILE, 1, '#5b5040');
    if (isGrass(tileAt(tx - 1, ty))) { R(g, px, py, 1, TILE, lip); for (let y = 0; y < TILE; y++) if (hash(px, py + y, 2) < 0.3) R(g, px + 1, py + y, 1, 1, lip); }
    if (isGrass(tileAt(tx + 1, ty))) { R(g, px + 15, py, 1, TILE, lip); }
  }
}

// 바닥 전체 한 장
export function groundCanvas() {
  const [c, g] = canvas(MAP_W * TILE, MAP_H * TILE);
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) groundTile(g, tx, ty);

  // 광장 가운데 동그란 무늬
  const cx = 23 * TILE, cy = 10 * TILE;
  for (let y = cy - 40; y < cy + 40; y++) for (let x = cx - 56; x < cx + 56; x++) {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (tileAt(tx, ty) !== 'p') continue;
    const d = Math.hypot((x - cx) / 1.4, y - cy);
    if (Math.abs(d - 30) < 0.8) R(g, x, y, 1, 1, '#d4c4a4');
    if (Math.abs(d - 33) < 0.6) R(g, x, y, 1, 1, '#9a896c');
  }

  // 연못: 수련잎, 달 그림자
  for (const [x, y] of [[28 * 16 + 3, 3 * 16 + 9], [30 * 16 + 9, 4 * 16 + 4], [29 * 16 + 10, 6 * 16 + 3]]) {
    R(g, x, y, 5, 3, '#4f8a55'); R(g, x + 1, y - 1, 3, 1, '#4f8a55'); R(g, x + 2, y, 1, 1, '#2b5576'); R(g, x + 1, y, 1, 1, '#6aa56a');
  }
  const mx = 29 * 16 + 4, my = 4 * 16 + 2;
  R(g, mx, my, 6, 1, '#d9e3c8'); R(g, mx - 1, my + 1, 8, 2, '#e8eed6'); R(g, mx, my + 3, 6, 1, '#d9e3c8');
  R(g, mx - 3, my + 6, 3, 1, '#8fb3c5'); R(g, mx + 6, my + 7, 4, 1, '#8fb3c5');

  // 평상 위 방석
  const cushion = { 'mat-1': '#c9685a', 'mat-2': '#d9a54f', 'mat-3': '#6f8fb5', 'mat-4': '#8c6bb0', 'mat-5': '#6f9e7a', 'mat-6': '#d97a8a' };
  for (const o of OBJECTS) {
    if (o.type === 'mat') {
      const [x, y] = o.rect; const px = x * 16 + 2, py = y * 16 + 4;
      const col = cushion[o.id];
      R(g, px, py + 1, 12, 9, OUTLINE); R(g, px + 1, py, 10, 11, OUTLINE);
      R(g, px + 1, py + 1, 10, 9, col); R(g, px + 2, py + 2, 8, 1, shade(col, 0.25)); R(g, px + 1, py + 8, 10, 2, shade(col, -0.2));
      R(g, px + 5, py + 4, 2, 2, shade(col, -0.3));
    }
    if (o.type === 'table') {
      // 테라스 의자 (양옆)
      for (const s of o.seats) {
        const px = s.x - 6, py = s.y - 9;
        R(g, px, py, 12, 10, OUTLINE); R(g, px + 1, py + 1, 10, 8, '#9a6a3e'); R(g, px + 1, py + 6, 10, 2, '#7b5230');
        const back = s.dir === 'right' ? px + 1 : px + 8;
        R(g, back, py - 4, 3, 10, OUTLINE); R(g, back + 1, py - 3, 1, 8, '#b98250');
      }
    }
  }
  return c;
}

// ---------------------------------------------------------------- 사물 스프라이트
function sprite(w, h, fn) {
  const G = new Grid(w, h);
  fn(G);
  return G;
}
function toCanvas(G0, outline = true) {
  const G = G0.padded();
  if (outline) G.outline();
  const [c, g] = canvas(G.w, G.h);
  G.draw(g);
  return c;
}

function treeCanvas(v) {
  const G = new Grid(20, 34);
  const dark = v ? '#2c5233' : '#2e5838', mid = v ? '#3b6b42' : '#3f7149', hi = v ? '#4f8452' : '#558a57', top = v ? '#66995f' : '#6ea366';
  G.rect(8, 24, 4, 8, '#6b4a35'); G.rect(8, 24, 1, 8, '#7f5a40'); G.rect(11, 26, 1, 6, '#553a2a');
  const blob = (cx, cy, r, col) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) G.set(cx + x, cy + y, col); };
  if (v === 1) {
    // 뾰족한 나무
    for (let y = 2; y < 27; y++) { const half = Math.min(9, Math.floor((y - 1) * 0.42) + 1); G.rect(10 - half, y, half * 2, 1, (y % 6 === 5) ? dark : mid); }
    for (let y = 4; y < 26; y += 6) G.rect(10 - Math.floor((y - 1) * 0.3), y, 3, 1, hi);
  } else {
    blob(10, 15, 9, dark); blob(9, 13, 8, mid); blob(7, 10, 5, hi); blob(6, 9, 2, top);
    G.set(13, 18, dark); G.set(15, 14, hi); G.set(12, 7, hi);
  }
  const Pd = G.padded();
  Pd.outline();
  // 그림자 (외곽선 뒤에)
  for (let x = 4; x < 18; x++) for (let y = 32; y < 36; y++) if (!Pd.get(x, y) && ((x - 11) ** 2) / 49 + ((y - 33) ** 2) / 2.2 < 1) Pd.set(x, y, 'rgba(10,8,20,0.28)');
  const [c, g] = canvas(Pd.w, Pd.h);
  Pd.draw(g);
  return c;
}

function lampCanvas() {
  return toCanvas(sprite(10, 34, (G) => {
    G.rect(4, 9, 2, 22, '#3b3b4a'); G.rect(4, 9, 1, 22, '#55556a');
    G.rect(2, 30, 6, 3, '#2e2e3a'); G.rect(3, 29, 4, 1, '#3b3b4a');
    G.rect(1, 2, 8, 2, '#2e2e3a'); G.rect(2, 1, 6, 1, '#3b3b4a');
    G.rect(2, 4, 6, 4, '#ffe39a'); G.rect(3, 5, 2, 2, '#fff4d0');
    G.rect(2, 8, 6, 1, '#2e2e3a');
  }));
}

function benchCanvas() {
  return toCanvas(sprite(32, 22, (G) => {
    G.rect(1, 1, 30, 2, '#8c5a32'); G.rect(1, 4, 30, 2, '#8c5a32'); G.rect(1, 1, 30, 1, '#a87040');
    G.rect(3, 0, 2, 12, '#3b3348'); G.rect(27, 0, 2, 12, '#3b3348');
    G.rect(0, 9, 32, 3, '#b07a45'); G.rect(0, 12, 32, 2, '#a06a3a'); G.rect(0, 9, 32, 1, '#c99360');
    G.rect(0, 14, 32, 1, '#7a4c2a');
    G.rect(3, 15, 2, 5, '#3b3348'); G.rect(27, 15, 2, 5, '#3b3348');
  }));
}

function sobanCanvas() {
  return toCanvas(sprite(16, 16, (G) => {
    G.rect(1, 4, 14, 6, '#a5703f'); G.rect(2, 3, 12, 1, '#a5703f'); G.rect(2, 10, 12, 1, '#8a5b31');
    G.rect(2, 4, 12, 1, '#c48a52');
    G.rect(2, 11, 2, 4, '#7a4f2b'); G.rect(12, 11, 2, 4, '#7a4f2b');
    // 찻잔과 주전자
    G.rect(4, 5, 2, 2, '#f0ebe0'); G.rect(10, 6, 2, 2, '#f0ebe0'); G.rect(6, 3, 4, 3, '#6f9e7a'); G.rect(7, 2, 2, 1, '#6f9e7a'); G.set(10, 4, '#6f9e7a');
  }));
}

function tableCanvas() {
  return toCanvas(sprite(16, 20, (G) => {
    G.rect(2, 6, 12, 6, '#e9e1d2'); G.rect(3, 5, 10, 1, '#e9e1d2'); G.rect(3, 12, 10, 1, '#cfc6b4'); G.rect(2, 10, 12, 2, '#d8cfbd');
    G.rect(7, 13, 2, 5, '#4a4458'); G.rect(5, 18, 6, 1, '#4a4458');
    // 작은 초
    G.rect(7, 3, 2, 4, '#f4efe2'); G.set(7, 1, '#ffd27a'); G.set(7, 2, '#ffb54a'); G.set(8, 2, '#ffe9b4');
  }));
}

function shelterCanvas() {
  const W = 98, H = 46;
  const G = new Grid(W, H);
  // 지붕
  G.rect(0, 2, W, 6, '#5a6f8a'); G.rect(0, 2, W, 1, '#7d93ae'); G.rect(0, 7, W, 2, '#3f4f66');
  // 기둥
  G.rect(3, 9, 3, 32, '#3b4252'); G.rect(W - 6, 9, 3, 32, '#3b4252');
  // 뒤 유리판
  for (let x = 6; x < W - 6; x++) for (let y = 10; y < 33; y++) G.set(x, y, (x + y) % 23 === 0 ? 'rgba(220,235,255,0.55)' : 'rgba(150,180,210,0.28)');
  for (const x of [34, 64]) G.rect(x, 9, 2, 25, '#3b4252');
  // 불 켜진 광고판 (달과 작은 별)
  G.rect(66, 12, 25, 18, '#f3e2b0'); G.rect(67, 13, 23, 16, '#ffeec8');
  G.rect(73, 16, 6, 6, '#f2c76a'); G.rect(75, 16, 4, 4, '#ffeec8'); G.set(84, 15, '#f2c76a'); G.set(86, 19, '#f2c76a'); G.set(70, 25, '#e8a07a');
  G.rect(69, 25, 18, 1, '#b8a27a'); G.rect(69, 27, 12, 1, '#b8a27a');
  // 의자
  G.rect(6, 34, W - 12, 4, '#9a6a3e'); G.rect(6, 34, W - 12, 1, '#c48a52'); G.rect(6, 38, W - 12, 1, '#6a4527');
  for (const x of [10, 48, W - 13]) G.rect(x, 39, 2, 4, '#3b4252');
  const Pd = G.padded();
  Pd.outline();
  const [c, g] = canvas(Pd.w, Pd.h);
  Pd.draw(g);
  g.translate(1, 1);
  // 이름판은 지붕 위로 1px 올라온다 (캔버스 안쪽 여백 1px 사용)
  // 이름판
  g.fillStyle = '#e9e1d2'; g.fillRect(25, -1, 48, 12);
  g.fillStyle = OUTLINE; g.fillRect(25, -1, 48, 1); g.fillRect(25, 10, 48, 1); g.fillRect(24, 0, 1, 10); g.fillRect(73, 0, 1, 10);
  g.fillStyle = '#3f4f66';
  g.font = '8px Galmuri7';
  g.textBaseline = 'top';
  g.textAlign = 'center';
  g.fillText('잠깐정거장', 49, 1);
  return c;
}

function busSignCanvas() {
  return toCanvas(sprite(14, 34, (G) => {
    G.rect(6, 12, 2, 20, '#5a5f70'); G.rect(4, 31, 6, 2, '#3b3b4a');
    G.rect(1, 1, 12, 11, '#5f86b5'); G.rect(2, 0, 10, 1, '#5f86b5'); G.rect(2, 12, 10, 1, '#4a6d96');
    G.rect(3, 3, 8, 5, '#f0ebe0'); G.rect(4, 4, 6, 2, '#7fb0d8'); G.set(4, 8, OUTLINE); G.set(9, 8, OUTLINE);
    G.rect(3, 8, 8, 1, '#f0ebe0');
  }));
}

function vendingCanvas() {
  return toCanvas(sprite(16, 28, (G) => {
    G.rect(1, 1, 14, 26, '#c9544f'); G.rect(1, 1, 14, 1, '#e07a6e'); G.rect(14, 2, 1, 25, '#a8403c');
    G.rect(3, 3, 10, 13, '#fff0c4');
    const cans = ['#5f86b5', '#e8c46a', '#6f9e7a', '#c55a7a', '#e9e1d2'];
    for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) G.rect(4 + i * 2 + (i > 1 ? 1 : 0), 4 + r * 4, 1, 3, cans[(r * 4 + i) % cans.length]);
    for (let r = 0; r < 3; r++) G.rect(3, 7 + r * 4, 10, 1, '#d9c79a');
    G.rect(3, 18, 6, 2, '#2e2e3a'); G.rect(11, 18, 2, 4, '#e8c46a'); G.rect(3, 22, 10, 3, '#3b3348');
  }));
}

function boardCanvas() {
  return toCanvas(sprite(18, 26, (G) => {
    G.rect(2, 14, 2, 11, '#6b4a35'); G.rect(14, 14, 2, 11, '#6b4a35');
    G.rect(0, 1, 18, 15, '#7a5236'); G.rect(1, 2, 16, 13, '#c49a6c');
    G.rect(2, 3, 5, 6, '#f0ebe0'); G.rect(8, 4, 4, 5, '#f2d27a'); G.rect(13, 3, 3, 4, '#e8a0b4'); G.rect(3, 10, 6, 4, '#bfe0d0'); G.rect(11, 10, 5, 3, '#f0ebe0');
    G.rect(3, 5, 3, 1, '#9a8f80'); G.rect(3, 7, 2, 1, '#9a8f80'); G.set(9, 6, '#b08a40'); G.set(4, 11, '#5a8a70');
    G.set(4, 3, '#c9544f'); G.set(9, 4, '#5f86b5'); G.set(14, 3, '#3f4a5c');
  }));
}

function signCanvas() {
  return toCanvas(sprite(16, 24, (G) => {
    G.rect(7, 8, 2, 15, '#6b4a35');
    G.rect(0, 2, 16, 7, '#b07e4c'); G.rect(0, 2, 16, 1, '#c99360'); G.rect(0, 8, 16, 1, '#8d6139');
    G.rect(14, 3, 2, 5, '#b07e4c'); G.set(15, 3, null);
    G.rect(2, 4, 9, 1, '#6b4a35'); G.rect(2, 6, 6, 1, '#6b4a35');
  }));
}

function lanternTreeCanvas() {
  const W = 44, H = 56;
  const G = new Grid(W, H);
  G.rect(19, 34, 6, 18, '#6b4a35'); G.rect(19, 34, 2, 18, '#7f5a40'); G.rect(16, 50, 12, 2, '#5c3e2c');
  G.rect(14, 36, 6, 2, '#6b4a35'); G.rect(25, 38, 6, 2, '#6b4a35');
  const blob = (cx, cy, rx, ry, col) => { for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) if ((x * x) / (rx * rx) + (y * y) / (ry * ry) <= 1.02) G.set(cx + x, cy + y, col); };
  blob(22, 22, 20, 15, '#2c5233'); blob(21, 20, 18, 13, '#3a6a44'); blob(16, 15, 10, 7, '#4b7f50'); blob(14, 13, 4, 3, '#5f955f');
  blob(30, 24, 7, 5, '#335f3b');
  // 돌 테두리
  for (let x = 9; x < 36; x++) { G.set(x, 52, (x % 3) ? '#9a8f84' : '#b3a89c'); G.set(x, 53, '#7b7166'); }
  const Pd = G.padded();
  Pd.outline();
  const [c, g] = canvas(Pd.w, Pd.h);
  Pd.draw(g);
  return c;
}

// 나무에 다는 작은 등불
export const LANTERN_SPOTS = [
  [12, 14], [30, 12], [20, 8], [8, 22], [36, 22], [24, 18], [16, 28], [28, 28], [14, 20], [32, 18],
  [22, 26], [10, 16], [34, 15], [26, 10], [18, 22], [6, 18], [38, 19], [21, 14], [29, 22], [12, 26],
  [24, 30], [17, 10], [32, 26], [9, 25], [27, 16], [35, 27], [15, 16], [20, 32], [30, 32], [25, 24],
];
function lanternCanvas() {
  return toCanvas(sprite(5, 7, (G) => {
    G.set(2, 0, '#3b3348');
    G.rect(1, 1, 3, 1, '#a8443c'); G.rect(0, 2, 5, 3, '#ffcf6a'); G.rect(1, 2, 2, 2, '#fff0b8'); G.set(4, 4, '#f0a24a'); G.rect(1, 5, 3, 1, '#a8443c'); G.set(2, 6, '#e8b04a');
  }));
}

// 빛 브러시: 단계가 보이는 둥근 빛 (픽셀 느낌)
function lightCanvas(steps = [1, 0.85, 0.65, 0.42, 0.22, 0.08]) {
  const S = 64;
  const [c, g] = canvas(S, S);
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x - S / 2 + 0.5, y - S / 2 + 0.5) / (S / 2);
    const k = Math.min(steps.length - 1, Math.floor(d * steps.length));
    const a = d >= 1 ? 0 : steps[k];
    const i = (y * S + x) * 4;
    img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  return c;
}
function glowCanvas(rgb = [255, 196, 110]) {
  const S = 64;
  const [c, g] = canvas(S, S);
  const img = g.createImageData(S, S);
  const steps = [0.55, 0.38, 0.24, 0.12, 0.05];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x - S / 2 + 0.5, y - S / 2 + 0.5) / (S / 2);
    const a = d >= 1 ? 0 : steps[Math.min(steps.length - 1, Math.floor(d * steps.length))];
    const i = (y * S + x) * 4;
    img.data[i] = rgb[0]; img.data[i + 1] = rgb[1]; img.data[i + 2] = rgb[2]; img.data[i + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  return c;
}

// ---------------------------------------------------------------- 표현 아이콘 (말풍선 포함)
const ICONS = {
  wave: { pal: { K: '#f2c9a0', k: '#d9a27c', L: '#9a8fb0' }, rows: [
    '....K.K.....', '...KK.KK.K..', '...KKKKKKK..', '.K.KKKKKKK..', '.KKKKKKKKK..', '..KKKKKKkK..', '..KKKKKKk...', '...KKKKk....', '....KKk.....', 'L..........L', '.L........L.', '............'] },
  heart: { pal: { R: '#e2566a', r: '#ff9aa8', d: '#b33a4e' }, rows: [
    '............', '..RRR..RRR..', '.RrrRRRRRRR.', '.RrRRRRRRRR.', '.RRRRRRRRRR.', '.RRRRRRRRRd.', '..RRRRRRRd..', '...RRRRRd...', '....RRRd....', '.....Rd.....', '............', '............'] },
  pat: { pal: { K: '#f2c9a0', k: '#d9a27c', H: '#7a5a8a', L: '#9a8fb0' }, rows: [
    '..KKKKKKK...', '.KKKKKKKKK..', '.KKKKKKKKKK.', '..kkkkkkkk..', '............', '.L..L..L....', '............', '...HHHHHH...', '..HHHHHHHH..', '.HHHHHHHHHH.', '.HHHHHHHHHH.', '............'] },
  tea: { pal: { C: '#f0ebe0', c: '#cfc6b4', T: '#b5763f', S: '#c8d4e0' }, rows: [
    '...S..S.....', '..S..S......', '...S..S.....', '............', '.CCCCCCCC...', '.CTTTTTTCCC.', '.CCCCCCCC.C.', '.CCCCCCCC.C.', '.cCCCCCCcCC.', '..cCCCCc....', '.cccccccc...', '............'] },
  nod: { pal: { Y: '#f2d27a', y: '#d9b25a', E: '#3b3348', B: '#ef9a8e' }, rows: [
    '...YYYYY....', '..YYYYYYY...', '.YYYYYYYYY..', '.YEYYYYEYY..', 'YEYEYYEYEYY.', 'YYYYYYYYYYY.', 'YBYYYYYYBYY.', 'YYYYEEEYYYY.', '.YYYYYYYYY..', '.yYYYYYYYy..', '..yyyyyyy...', '............'] },
  sparkle: { pal: { Y: '#f7e08a', W: '#fff8d8', O: '#e8b04a' }, rows: [
    '.....Y......', '.....Y......', '....YWY.....', '....YWY...Y.', 'YYYYWWWYYYY.', '.OOYYWYYOO..', '....YWY..Y..', '....YYY.YWY.', '.....Y...Y..', '.....O......', '............', '............'] },
  music: { pal: { N: '#7a5a9a', n: '#a585c5' }, rows: [
    '.....NNNNNN.', '.....NnnnnN.', '.....N....N.', '.....N....N.', '.....N....N.', '.....N....N.', '...NNN..NNN.', '..NNNN.NNNN.', '..NNN..NNN..', '............', '............', '............'] },
  sleepy: { pal: { Z: '#7fa8d8', z: '#a9c8ee' }, rows: [
    '......ZZZZZ.', '.........Z..', '........Z...', '.......Z....', '......ZZZZZ.', '............', '..zzzz......', '....z.......', '...z........', '..zzzz......', '............', '............'] },
};

export function emoteCanvas(id) {
  const W = 18, H = 19;
  const G = new Grid(W, H);
  G.rect(1, 1, 16, 14, '#f7f1e6'); G.set(1, 1, null); G.set(16, 1, null); G.set(1, 14, null); G.set(16, 14, null);
  G.rect(7, 15, 4, 1, '#f7f1e6'); G.rect(8, 16, 2, 1, '#f7f1e6');
  const ic = ICONS[id];
  if (ic) G.art(3, 2, ic.rows, ic.pal);
  const Pd = G.padded();
  Pd.outline();
  const [c, g] = canvas(Pd.w, Pd.h);
  Pd.draw(g);
  return c;
}
export const EMOTE_ICON_IDS = Object.keys(ICONS);

export function iconDataUrl(id, scale = 2) {
  const src = emoteCanvas(id);
  const [c, g] = canvas(src.width * scale, src.height * scale);
  g.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL();
}

// 반딧불
function fireflyCanvas() {
  const [c, g] = canvas(3, 3);
  R(g, 1, 0, 1, 3, 'rgba(230,255,160,0.6)'); R(g, 0, 1, 3, 1, 'rgba(230,255,160,0.6)'); R(g, 1, 1, 1, 1, '#f4ffc8');
  return c;
}

function shadowCanvas() {
  const [c, g] = canvas(14, 5);
  g.fillStyle = 'rgba(10,8,20,0.32)';
  g.beginPath(); g.ellipse(7, 2.5, 6.5, 2.2, 0, 0, Math.PI * 2); g.fill();
  return c;
}

function markerCanvas() {
  return toCanvas(sprite(7, 7, (G) => {
    G.rect(0, 0, 7, 2, '#ffe39a'); G.rect(1, 2, 5, 2, '#ffe39a'); G.rect(2, 4, 3, 1, '#ffe39a'); G.set(3, 5, '#ffe39a');
    G.rect(1, 0, 3, 1, '#fff6d6');
  }));
}

// Phaser 텍스처 등록
export function registerTextures(scene) {
  const T = scene.textures;
  const add = (key, c) => { if (!T.exists(key)) T.addCanvas(key, c); };
  add('ground', groundCanvas());
  add('tree0', treeCanvas(0));
  add('tree1', treeCanvas(1));
  add('lamp', lampCanvas());
  add('bench', benchCanvas());
  add('soban', sobanCanvas());
  add('table', tableCanvas());
  add('shelter', shelterCanvas());
  add('busSign', busSignCanvas());
  add('vending', vendingCanvas());
  add('board', boardCanvas());
  add('sign', signCanvas());
  add('lanternTree', lanternTreeCanvas());
  add('lantern', lanternCanvas());
  add('light', lightCanvas());
  add('glow', glowCanvas());
  add('glowCool', glowCanvas([170, 210, 255]));
  add('firefly', fireflyCanvas());
  add('shadow', shadowCanvas());
  add('marker', markerCanvas());
  for (const id of EMOTE_ICON_IDS) add('emo-' + id, emoteCanvas(id));
}

export function ensureCharacter(scene, appearance) {
  const key = appearanceKey(appearance);
  if (!scene.textures.exists(key)) scene.textures.addSpriteSheet(key, characterSheet(appearance), { frameWidth: CHAR_W, frameHeight: CHAR_H });
  return key;
}

// ---------------------------------------------------------------- 첫 화면 그림엽서
export function postcard(people = []) {
  const W = 200, H = 112;
  const [c, g] = canvas(W, H);
  const sky = ['#0a0d20', '#0e1330', '#131a40', '#19214d', '#1f2853'];
  for (let y = 0; y < 66; y++) R(g, 0, y, W, 1, sky[Math.min(sky.length - 1, Math.floor(y / 14))]);
  for (let i = 0; i < 46; i++) {
    const x = (hash(i, 1) * W) | 0, y = (hash(i, 2) * 58) | 0;
    R(g, x, y, 1, 1, hash(i, 3) < 0.3 ? '#f3ecd4' : '#7f8cc4');
    if (hash(i, 4) < 0.08) { R(g, x - 1, y, 3, 1, '#c9cff0'); R(g, x, y - 1, 1, 3, '#c9cff0'); }
  }
  // 달
  for (let y = -9; y <= 9; y++) for (let x = -9; x <= 9; x++) {
    if (x * x + y * y > 80) continue;
    const cut = (x + 4) ** 2 + (y - 2) ** 2 < 60;
    if (!cut) R(g, 166 + x, 20 + y, 1, 1, x + y < -6 ? '#fff6d8' : '#f1e1ac');
  }
  // 먼 집들
  const far = [[0, 44, 26, 22], [24, 50, 20, 16], [150, 46, 22, 20], [172, 40, 28, 26], [60, 54, 16, 12]];
  for (const [x, y, w, h] of far) {
    R(g, x, y, w, h, '#151a38'); R(g, x, y, w, 1, '#1d2348');
    for (let j = y + 4; j < y + h - 4; j += 6) for (let i = x + 3; i < x + w - 3; i += 6) if (hash(i, j) < 0.45) R(g, i, j, 2, 3, '#ffd27a');
  }
  // 바닥
  R(g, 0, 66, W, H - 66, '#56535f');
  for (let y = 66; y < H; y++) for (let x = 0; x < W; x++) {
    const row = Math.floor((y - 66) / 4);
    if ((y - 66) % 4 === 3 || (x + (row % 2) * 4) % 8 === 7) R(g, x, y, 1, 1, '#47444f');
  }
  R(g, 0, 98, W, 2, '#3a3846'); R(g, 0, 100, W, H - 100, '#2c2d38');
  for (let x = 4; x < W; x += 20) R(g, x, 106, 10, 2, '#cdb860');

  g.drawImage(shelterCanvas(), 48, 52);
  g.drawImage(lampCanvas(), 168, 64);
  g.drawImage(busSignCanvas(), 26, 64);
  g.drawImage(vendingCanvas(), 152, 70);

  const seats = [62, 94, 122];
  people.slice(0, 3).forEach((a, i) => characterFrame(a, 'down', 'sit').draw(g, seats[i] - 8, 74));

  // 밤 그림자와 불빛
  const [d, dg] = canvas(W, H);
  dg.fillStyle = 'rgba(8,10,30,0.5)';
  dg.fillRect(0, 0, W, H);
  dg.globalCompositeOperation = 'destination-out';
  const hole = (x, y, r) => { for (const [k, a] of [[1, 0.25], [0.75, 0.3], [0.5, 0.35], [0.28, 0.4]]) { dg.fillStyle = `rgba(0,0,0,${a})`; dg.beginPath(); dg.arc(x, y, r * k, 0, Math.PI * 2); dg.fill(); } };
  hole(174, 74, 34); hole(128, 74, 34); hole(85, 84, 30); hole(161, 80, 16);
  g.drawImage(d, 0, 0);
  g.globalCompositeOperation = 'lighter';
  const glow = (x, y, r, col) => { for (const k of [1, 0.6, 0.3]) { g.fillStyle = col; g.beginPath(); g.arc(x, y, r * k, 0, Math.PI * 2); g.fill(); } };
  glow(174, 70, 16, 'rgba(255,190,100,0.08)');
  glow(128, 72, 18, 'rgba(255,200,120,0.06)');
  g.globalCompositeOperation = 'source-over';
  return c;
}
