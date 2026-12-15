// 스프라이트를 캔버스로 그린다. 지도(Phaser 텍스처)와 화면 아이콘이 같은 함수를 쓴다.
import { PIXEL } from './palette.ts';
import { DEVICE_SPRITE, OBJECT_SPRITES, ROLE_SPRITES, SPRITE_SIZE } from './sprites.ts';

export function paintSprite(ctx: CanvasRenderingContext2D, rows: string[], x: number, y: number, scale: number, roleColor = '#ffffff'): void {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '.') continue;
      ctx.fillStyle = ch === 'R' ? roleColor : PIXEL[ch] ?? '#ff00ff';
      ctx.fillRect(x + i * scale, y + j * scale, scale, scale);
    }
  });
}

export function spriteRows(name: string): string[] {
  if (name === 'device') return DEVICE_SPRITE;
  if (name.startsWith('role_')) return ROLE_SPRITES[name.slice(5)] ?? ROLE_SPRITES.explorer;
  return OBJECT_SPRITES[name] ?? DEVICE_SPRITE;
}

/** 스프라이트 하나를 새 캔버스로. 아래에 1칸 그림자를 깐다. */
export function spriteCanvas(name: string, scale: number, roleColor?: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = SPRITE_SIZE * scale;
  c.height = (SPRITE_SIZE + 1) * scale;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = 'rgba(10,8,24,0.45)';
  ctx.fillRect(2 * scale, SPRITE_SIZE * scale, (SPRITE_SIZE - 4) * scale, scale);
  paintSprite(ctx, spriteRows(name), 0, 0, scale, roleColor);
  return c;
}
