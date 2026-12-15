// 세계 지도 배경을 픽셀 아트로 그린다(이미지 파일 없음). 1/3 해상도 캔버스에 그리고 Phaser가 3배로 키운다.
// 하늘(디더링 띠, 별, 구름) → 세 섬(윗면 지역색, 아래 바위 절벽, 외곽선) → 길 → 장소 바닥 타일 → 구름다리·별계단 돌·리프트 기둥.
import { AREA_STYLE, C, type AreaId } from '../art/palette.ts';
import type { ContentData, Loc } from '../types.ts';

export const WORLD_W = 1500;
export const WORLD_H = 1050;
export const PX = 3;
const AW = WORLD_W / PX;
const AH = WORLD_H / PX;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export interface IslandShape { area: AreaId; mask: Set<number>; minX: number; maxX: number; minY: number; maxY: number; cx: number }

const key = (x: number, y: number) => y * AW + x;

/** 섬 윗면: 장소마다 타원을 겹친 모양. */
export function islandShape(area: AreaId, locs: Loc[], center: { x: number; y: number }): IslandShape {
  const pts = [...locs.map((l) => ({ x: l.x / PX, y: l.y / PX, rx: 36, ry: 24 })), { x: center.x / PX, y: center.y / PX, rx: 44, ry: 30 }];
  const mask = new Set<number>();
  let minX = AW, maxX = 0, minY = AH, maxY = 0;
  for (const p of pts) {
    for (let y = Math.floor(p.y - p.ry); y <= Math.ceil(p.y + p.ry); y++) {
      for (let x = Math.floor(p.x - p.rx); x <= Math.ceil(p.x + p.rx); x++) {
        if (x < 0 || y < 0 || x >= AW || y >= AH) continue;
        const dx = (x - p.x) / p.rx;
        const dy = (y - p.y) / p.ry;
        if (dx * dx + dy * dy <= 1) {
          mask.add(key(x, y));
          minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
      }
    }
  }
  return { area, mask, minX, maxX, minY, maxY, cx: (minX + maxX) / 2 };
}

function line(x0: number, y0: number, x1: number, y1: number, f: (x: number, y: number) => void) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0, y = y0;
  for (;;) {
    f(x, y);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}

export interface PaintResult { canvas: HTMLCanvasElement; islands: IslandShape[] }

export function paintWorld(content: ContentData): PaintResult {
  const cv = document.createElement('canvas');
  cv.width = AW;
  cv.height = AH;
  const g = cv.getContext('2d')!;
  const px = (x: number, y: number, c: string) => { g.fillStyle = c; g.fillRect(x, y, 1, 1); };
  const r = rng(20261215);

  // 1. 하늘: 네 색 띠를 4×4 디더링으로 잇는다
  const sky = [C.sky0, C.sky1, C.sky2, C.sky3];
  for (let y = 0; y < AH; y++) {
    const t = (y / AH) * (sky.length - 1);
    const i = Math.min(sky.length - 2, Math.floor(t));
    const f = t - i;
    for (let x = 0; x < AW; x++) px(x, y, f * 16 > BAYER[(y % 4) * 4 + (x % 4)] ? sky[i + 1] : sky[i]);
  }
  // 별
  for (let i = 0; i < 220; i++) {
    const x = Math.floor(r() * AW), y = Math.floor(r() * AH * 0.8);
    px(x, y, r() < 0.7 ? C.star : C.cloud);
    if (r() < 0.08) { px(x - 1, y, C.cloudShade); px(x + 1, y, C.cloudShade); px(x, y - 1, C.cloudShade); px(x, y + 1, C.cloudShade); }
  }
  // 아래쪽 먼 구름 띠
  const puff = (cx: number, cy: number, rad: number, top: string, bottom: string) => {
    for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) {
      if (x * x + y * y <= rad * rad) px(cx + x, cy + y, y > rad / 3 ? bottom : top);
    }
  };
  for (let i = 0; i < 26; i++) puff(Math.floor(r() * AW), AH - 8 - Math.floor(r() * 30), 5 + Math.floor(r() * 9), C.sky3, C.sky2);

  // 2. 섬
  const islands = content.areas.map((a) => islandShape(a.id, content.locations.filter((l) => l.area === a.id), a.center));
  for (const isl of islands) {
    const st = AREA_STYLE[isl.area];
    const hw = (isl.maxX - isl.minX) / 2;
    const rock = new Set<number>();
    // 열마다 바닥 아래로 바위 절벽(가운데가 깊다)
    let noise = 0;
    for (let x = isl.minX; x <= isl.maxX; x++) {
      let bottom = -1;
      for (let y = isl.maxY; y >= isl.minY; y--) if (isl.mask.has(key(x, y))) { bottom = y; break; }
      if (bottom < 0) continue;
      noise = Math.max(-4, Math.min(4, noise + (r() - 0.5) * 3));
      const k = (x - isl.cx) / hw;
      const depth = Math.max(4, Math.round(8 + 46 * Math.max(0, 1 - k * k) + noise));
      for (let d = 1; d <= depth; d++) {
        const y = bottom + d;
        if (y >= AH) break;
        rock.add(key(x, y));
        const f = d / depth;
        const c = f < 0.12 ? C.rockLight : f < 0.6 ? ((x + y) % 7 === 0 ? C.rockLight : C.rock) : (f < 0.8 && BAYER[(y % 4) * 4 + (x % 4)] > 8 ? C.rock : C.rockDark);
        px(x, y, c);
      }
    }
    // 윗면: 지역색, 아래 3줄은 두께(어두운 색), 위 가장자리 밝은 색, 질감
    for (const k of isl.mask) {
      const x = k % AW, y = Math.floor(k / AW);
      const below = (n: number) => isl.mask.has(key(x, y + n));
      let c: string = st.ground;
      if (!below(1) || !below(2) || !below(3)) c = st.groundDark;
      else if (!isl.mask.has(key(x, y - 1)) || !isl.mask.has(key(x, y - 2))) c = st.groundLight;
      else if (isl.area === 'harbor' && y % 5 === 0) c = C.woodDark;
      else if (isl.area === 'harbor' && (x + Math.floor(y / 5) * 7) % 13 === 0) c = C.woodDark;
      else if (isl.area === 'observatory' && (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0) c = C.navyLight;
      else if (isl.area === 'forest' && BAYER[(y % 4) * 4 + (x % 4)] === 0 && r() < 0.4) c = C.forestLight;
      px(x, y, c);
    }
    // 외곽선
    const solid = (x: number, y: number) => isl.mask.has(key(x, y)) || rock.has(key(x, y));
    for (let y = isl.minY - 1; y <= isl.maxY + 60 && y < AH; y++) {
      for (let x = isl.minX - 1; x <= isl.maxX + 1; x++) {
        if (solid(x, y)) continue;
        if (solid(x + 1, y) || solid(x - 1, y) || solid(x, y + 1) || solid(x, y - 1)) px(x, y, C.ink);
      }
    }
    // 섬 장식: 유리숲 유리나무, 항구 말뚝, 관측소 기둥
    const ks = [...isl.mask];
    for (let i = 0; i < 34; i++) {
      const k = ks[Math.floor(r() * ks.length)];
      const x = k % AW, y = Math.floor(k / AW);
      if (!isl.mask.has(key(x, y + 4)) || !isl.mask.has(key(x, y - 6))) continue;
      const nearLoc = content.locations.some((l) => l.area === isl.area && Math.abs(l.x / PX - x) < 18 && Math.abs(l.y / PX - y) < 13);
      if (nearLoc) continue;
      if (isl.area === 'forest') {
        px(x, y - 4, C.glass); px(x - 1, y - 3, C.mint); px(x, y - 3, C.glass); px(x + 1, y - 3, C.mint);
        px(x - 1, y - 2, C.mint); px(x, y - 2, C.forestLight); px(x + 1, y - 2, C.mint); px(x, y - 1, C.forestDark); px(x, y, C.forestDark);
      } else if (isl.area === 'harbor') {
        px(x, y - 3, C.brass); px(x, y - 2, C.copper); px(x, y - 1, C.copper); px(x, y, C.rust);
      } else {
        px(x, y - 4, C.silver); px(x, y - 3, C.silverDark); px(x, y - 2, C.silverDark); px(x, y - 1, C.silverDark); px(x - 1, y, C.navyDark); px(x, y, C.navyDark); px(x + 1, y, C.navyDark);
      }
    }
  }

  // 3. 섬 안 길(이웃 장소끼리)
  const done = new Set<string>();
  for (const l of content.locations) {
    for (const n of l.neighbors) {
      const id = [l.id, n].sort().join('|');
      if (done.has(id)) continue;
      done.add(id);
      const m = content.locations.find((x) => x.id === n);
      if (!m) continue;
      const st = AREA_STYLE[l.area];
      line(Math.round(l.x / PX), Math.round(l.y / PX), Math.round(m.x / PX), Math.round(m.y / PX), (x, y) => {
        px(x, y + 1, st.groundDark); px(x + 1, y + 1, st.groundDark);
        px(x, y, st.path); px(x + 1, y, st.path);
      });
    }
  }

  // 4. 장소 바닥(지역별 타일)
  for (const l of content.locations) {
    const st = AREA_STYLE[l.area];
    const cx = Math.round(l.x / PX), cy = Math.round(l.y / PX);
    const rx = 14, ry = 8;
    for (let y = -ry - 1; y <= ry + 2; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
      const d = (x / rx) ** 2 + (y / ry) ** 2;
      const ds = (x / rx) ** 2 + ((y - 2) / ry) ** 2;
      if (d <= 1) px(cx + x, cy + y, (Math.floor((x + 40) / 3) + Math.floor((y + 40) / 2)) % 2 ? st.tileA : st.tileB);
      else if (d <= 1.25 && y < 0) px(cx + x, cy + y, C.ink);
      else if (ds <= 1.15) px(cx + x, cy + y, C.ink);
    }
  }

  // 5. 섬 사이 통로의 바탕: 구름다리 구름, 별계단 돌(불은 지도 위에 따로), 리프트 기둥
  const loc = (id: string) => content.locations.find((l) => l.id === id)!;
  for (const route of content.routes) {
    const a = loc(route.from), b = loc(route.to);
    const ax = a.x / PX, ay = a.y / PX, bx = b.x / PX, by = b.y / PX;
    const len = Math.hypot(bx - ax, by - ay);
    if (route.id === 'cloud_bridge') {
      for (let s = 20; s < len - 16; s += 6) {
        const t = s / len;
        puff(Math.round(ax + (bx - ax) * t), Math.round(ay + (by - ay) * t + 4), 4, C.cloud, C.cloudShade);
      }
      for (let s = 20; s < len - 16; s += 3) {
        const t = s / len;
        px(Math.round(ax + (bx - ax) * t), Math.round(ay + (by - ay) * t + 1), C.wood);
      }
    } else if (route.id === 'star_stair') {
      for (let s = 22; s < len - 20; s += 7) {
        const t = s / len;
        const x = Math.round(ax + (bx - ax) * t), y = Math.round(ay + (by - ay) * t);
        for (let i = -2; i <= 2; i++) { px(x + i, y, C.silverDark); px(x + i, y + 1, C.navyDark); }
        px(x - 3, y, C.ink); px(x + 3, y, C.ink);
      }
    } else {
      for (const [x, y] of [[ax + 18, ay - 4], [bx - 18, by + 4]] as [number, number][]) {
        for (let i = 0; i < 18; i++) { px(Math.round(x), Math.round(y) - i, C.steel); px(Math.round(x) + 1, Math.round(y) - i, C.steelDark); }
        px(Math.round(x) - 1, Math.round(y) - 18, C.brass); px(Math.round(x) + 2, Math.round(y) - 18, C.brass);
      }
    }
  }
  return { canvas: cv, islands };
}
