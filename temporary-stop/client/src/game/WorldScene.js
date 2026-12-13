// 마을을 그리고, 내 캐릭터를 움직이고, 다른 사람들을 보여 주는 Phaser 장면
import * as Phaser from 'phaser';
import { TILE, SPEED, ST, CHEERS, statusLabel } from '../../../shared/constants.js';
import { OBJECTS, WORLD_W, WORLD_H, TILES, MAP_W, MAP_H, slide, nearestObject } from '../../../shared/map.js';
import { registerTextures, ensureCharacter, frameIndex, LANTERN_SPOTS } from './art.js';

export const ACTION_LABEL = {
  bench: '벤치에 앉기', mat: '방석에 앉기', table: '테라스 의자에 앉기', shelter: '정류장 의자에 앉기',
  lamp: '가로등 불빛 밝히기', lanternTree: '응원 등불 달기', vending: '자판기 버튼 누르기',
  busSign: '버스 안내판 보기', board: '오늘의 정거장 보기', sign: '표지판 읽기',
};
export const OBJECT_NAME = {
  bench: '벤치', mat: '방석', table: '테라스', shelter: '정류장', lamp: '가로등', lanternTree: '등불 나무',
  vending: '자판기', busSign: '버스 안내판', board: '오늘의 정거장', sign: '표지판',
};
const WALK = ['walkA', 'idle', 'walkB', 'idle'];
const DARK = 0x0a0e26;
const DARK_ALPHA = 0.64;
const CHEER_TEXT = Object.fromEntries(CHEERS.map((c) => [c.id, c.text]));
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };

// 사물 스프라이트 배치: [텍스처, 바닥 y 보정, 깊이]
function placement(o) {
  const [x, y, w, h] = o.rect;
  const cx = (x + w / 2) * TILE;
  const bottom = (y + h) * TILE;
  switch (o.type) {
    case 'bench': return { key: 'bench', x: cx, y: y * TILE + 20, depth: y * TILE + 4 };
    case 'soban': return { key: 'soban', x: cx, y: bottom - 1, depth: y * TILE + 4 };
    case 'table': return { key: 'table', x: cx, y: bottom + 1, depth: y * TILE + 4 };
    case 'shelter': return { key: 'shelter', x: cx, y: 296, depth: bottom };
    case 'lamp': return { key: 'lamp', x: cx, y: bottom + 1, depth: bottom };
    case 'busSign': return { key: 'busSign', x: cx, y: bottom + 1, depth: bottom };
    case 'vending': return { key: 'vending', x: cx, y: bottom + 1, depth: bottom };
    case 'board': return { key: 'board', x: cx, y: bottom + 1, depth: bottom };
    case 'sign': return { key: 'sign', x: cx, y: bottom + 1, depth: bottom };
    case 'lanternTree': return { key: 'lanternTree', x: cx, y: bottom + 3, depth: bottom };
    default: return null;
  }
}

export class WorldScene extends Phaser.Scene {
  constructor() { super('world'); }

  init(data) {
    this.session = data.session;
    this.overlay = data.overlay;
    this.players = new Map();
    this.me = null;
    this.offs = [];
    this.sendAt = 0;
    this.sentIdle = true;
    this.busy = false;
    this.target = null;
    this.lanterns = [];
    this.lampGlow = new Map();
  }

  create() {
    registerTextures(this);
    this.add.image(0, 0, 'ground').setOrigin(0).setDepth(-1000);

    // 나무
    for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
      if (TILES[ty][tx] !== 'T') continue;
      const v = hash(tx, ty) < 0.3 ? 1 : 0;
      this.add.image(tx * TILE + 8, (ty + 1) * TILE + 2, 'tree' + v).setOrigin(0.5, 1).setDepth((ty + 1) * TILE).setFlipX(hash(ty, tx) < 0.5);
    }

    // 사물
    this.objectSprites = new Map();
    for (const o of OBJECTS) {
      const pl = placement(o);
      if (!pl) continue;
      const img = this.add.image(pl.x, pl.y, pl.key).setOrigin(0.5, 1).setDepth(pl.depth);
      this.objectSprites.set(o.id, img);
    }
    this.treeTop = this.objectSprites.get('lantern-tree');

    this.buildLights();
    this.buildFireflies();

    // 표시용 DOM (이름표, 말풍선, 안내)
    this.hintEl = document.createElement('div');
    this.hintEl.className = 'hint-chip';
    this.hintEl.hidden = true;
    this.hintEl.addEventListener('pointerdown', (e) => { e.preventDefault(); this.tryInteract(); });
    this.overlay.appendChild(this.hintEl);

    // 키보드
    this.keys = this.input.keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,E,SPACE');
    this.game.events.on('blur', this.onBlur, this);

    // 카메라
    const cam = this.cameras.main;
    cam.setBounds(0, 0, WORLD_W, WORLD_H);
    cam.setRoundPixels(true);
    this.fitZoom();
    this.scale.on('resize', this.fitZoom, this);

    this.syncAll();
    this.setLanterns(this.session.stats.lanterns, false);

    const S = this.session;
    this.offs.push(
      S.on('joined', () => this.syncAll()),
      S.on('add', (p) => this.addPlayer(p, true)),
      S.on('remove', ({ id, reason }) => this.removePlayer(id, reason)),
      S.on('move', (m) => this.onRemoteMove(m)),
      S.on('change', (c) => this.onRemoteChange(c)),
      S.on('emote', (e) => this.showEmote(e)),
      S.on('corrected', (c) => { if (this.me) { this.me.x = c.x; this.me.y = c.y; this.placePlayer(this.me); } }),
      S.on('object', ({ id, until }) => this.brighten(id, until)),
      S.on('stats', (st) => this.setLanterns(st.lanterns, true)),
      S.on('selfChanged', () => { if (this.me) this.refreshLook(this.me, S.self); }),
      S.on('ui:emoteSelf', (e) => this.showEmote({ id: S.self?.id, ...e })),
      S.on('ui:interact', () => this.tryInteract()),
    );
    this.game.events.on('postrender', this.positionDom, this);
    this.events.once('shutdown', () => this.cleanup());
    this.events.once('destroy', () => this.cleanup());
  }

  cleanup() {
    for (const off of this.offs) off();
    this.offs = [];
    this.game.events.off('postrender', this.positionDom, this);
    this.game.events.off('blur', this.onBlur, this);
    for (const P of this.players.values()) P.el.remove();
    this.hintEl?.remove();
  }

  onBlur() { this.input.keyboard?.resetKeys(); }

  fitZoom() {
    const w = this.scale.width, h = this.scale.height;
    const z = Math.max(2, Math.min(5, Math.floor(Math.min(w / 300, h / 190))));
    this.cameras.main.setZoom(z);
  }

  // ------------------------------------------------------------ 사람들
  syncAll() {
    for (const id of [...this.players.keys()]) this.removePlayer(id, 'sync', true);
    const S = this.session;
    if (!S.self) return;
    this.me = this.addPlayer(S.self, false, true);
    this.cameras.main.startFollow(this.me.spr, true, 0.2, 0.2);
    for (const p of S.players.values()) this.addPlayer(p, false);
  }

  addPlayer(p, fade, isSelf = false) {
    if (this.players.has(p.id)) return this.players.get(p.id);
    const key = ensureCharacter(this, p.appearance);
    const spr = this.add.sprite(p.x, p.y + 1, key, frameIndex(p.dir || 'down', p.sit ? 'sit' : 'idle')).setOrigin(0.5, 1);
    const sh = this.add.image(p.x, p.y, 'shadow').setDepth(-10);
    const el = document.createElement('div');
    el.className = 'tag' + (isSelf ? ' me' : '');
    el.innerHTML = '<div class="tag-status"></div><div class="tag-alias"></div>';
    this.overlay.appendChild(el);
    const P = { id: p.id, data: p, self: isSelf, spr, sh, el, x: p.x, y: p.y, tx: p.x, ty: p.y, walkT: 0, moving: false, lastMove: 0, emo: null, bubble: null };
    if (!isSelf) {
      spr.setInteractive({ useHandCursor: true });
      spr.on('pointerdown', () => this.session.emit('ui:select', p.id));
    }
    this.refreshTag(P);
    this.placePlayer(P);
    this.setFrame(P);
    if (fade) {
      spr.setAlpha(0);
      this.tweens.add({ targets: spr, alpha: 1, duration: 400 });
      el.classList.add('fade-in');
    }
    this.players.set(p.id, P);
    return P;
  }

  removePlayer(id, reason, instant = false) {
    const P = this.players.get(id);
    if (!P) return;
    this.players.delete(id);
    if (P === this.me) this.me = null;
    const kill = () => { P.spr.destroy(); P.sh.destroy(); P.emo?.destroy(); P.el.remove(); };
    if (instant || reason === 'block') return kill();
    P.el.classList.add('fade-out');
    P.emo?.destroy();
    this.tweens.add({ targets: [P.spr, P.sh], alpha: 0, duration: 500, onComplete: kill });
  }

  refreshLook(P, data) {
    P.data = data;
    const key = ensureCharacter(this, data.appearance);
    if (P.spr.texture.key !== key) P.spr.setTexture(key);
    this.refreshTag(P);
    this.setFrame(P);
  }

  refreshTag(P) {
    const st = P.data.status && P.data.status !== 'none' ? statusLabel(P.data.status) : '';
    const s = P.el.querySelector('.tag-status');
    s.textContent = st;
    s.hidden = !st;
    P.el.querySelector('.tag-alias').textContent = P.self ? `나 · ${P.data.alias}` : P.data.alias;
  }

  onRemoteMove(m) {
    const P = this.players.get(m.id);
    if (!P || P.self) return;
    P.tx = m.x; P.ty = m.y;
    P.lastMove = this.time.now;
    P.data.anim = m.anim;
  }

  onRemoteChange(c) {
    const P = this.players.get(c.id);
    if (!P) return;
    if ('appearance' in c || 'status' in c) this.refreshLook(P, P.data);
    if ('sit' in c) {
      P.x = P.tx = c.x; P.y = P.ty = c.y;
      this.placePlayer(P);
      this.setFrame(P);
    }
  }

  placePlayer(P) {
    P.spr.setPosition(Math.round(P.x), Math.round(P.y) + 1);
    P.spr.setDepth(P.y + (P.data.sit ? 0.5 : 0));
    P.sh.setPosition(Math.round(P.x), Math.round(P.y) - 1).setVisible(!P.data.sit);
  }

  setFrame(P) {
    const d = P.data;
    const dir = d.dir || 'down';
    let f = 'idle';
    if (d.sit) f = 'sit';
    else if (P.moving) f = WALK[Math.floor(P.walkT * 8) % 4];
    P.spr.setFrame(frameIndex(dir, f));
    P.spr.setFlipX(dir === 'right');
  }

  // ------------------------------------------------------------ 표현
  showEmote(e) {
    const P = this.players.get(e.id);
    if (!P) return;
    if (e.kind === 'cheer') return this.showCheer(P, CHEER_TEXT[e.emote]);
    P.emo?.destroy();
    const img = this.add.image(P.x, P.y - 27, 'emo-' + e.emote).setOrigin(0.5, 1).setDepth(20000).setScale(0.5);
    P.emo = img;
    this.tweens.add({ targets: img, scale: 1, duration: 160, ease: 'Back.Out' });
    this.tweens.add({
      targets: img, alpha: 0, delay: 2400, duration: 500,
      onComplete: () => { if (P.emo === img) P.emo = null; img.destroy(); },
    });
  }

  showCheer(P, text) {
    if (!text) return;
    P.bubble?.remove();
    const b = document.createElement('div');
    b.className = 'cheer';
    b.textContent = text;
    P.el.prepend(b);
    P.bubble = b;
    setTimeout(() => b.classList.add('fade-out'), 4200);
    setTimeout(() => { b.remove(); if (P.bubble === b) P.bubble = null; }, 4800);
  }

  // ------------------------------------------------------------ 빛
  buildLights() {
    this.dark = this.add.renderTexture(0, 0, WORLD_W, WORLD_H).setOrigin(0).setDepth(10000);
    this.brushes = [];
    this.statics = [];
    const L = (x, y, r, a = 1, glow = 0, cool = false) => {
      this.statics.push({ x, y, r, a });
      if (glow) this.add.image(x, y, cool ? 'glowCool' : 'glow').setBlendMode(Phaser.BlendModes.ADD).setDepth(10001).setScale(glow / 32).setAlpha(0.8);
    };
    for (const o of OBJECTS) {
      const [x, y, w] = o.rect;
      const cx = (x + w / 2) * TILE;
      if (o.type === 'lamp') {
        const ly = (y + 1) * TILE - 28;
        this.statics.push({ x: cx, y: ly + 10, r: 46, a: 0.95, lamp: o.id });
        const g = this.add.image(cx, ly, 'glow').setBlendMode(Phaser.BlendModes.ADD).setDepth(10001).setScale(0.75).setAlpha(0.7);
        this.lampGlow.set(o.id, g);
      }
      if (o.type === 'vending') L(cx, y * TILE + 4, 26, 0.9, 16, true);
      if (o.type === 'shelter') { L(cx + 28, y * TILE - 6, 34, 0.85, 22); L(cx - 20, y * TILE + 8, 30, 0.55); }
      if (o.type === 'table') L(cx, y * TILE + 6, 20, 0.8, 10);
      if (o.type === 'board') L(cx, y * TILE + 2, 16, 0.6);
      if (o.type === 'lanternTree') L(cx, y * TILE + 8, 30, 0.5);
    }
    for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
      const ch = TILES[ty][tx];
      if (ch === 'W') L(tx * TILE + 8, ty * TILE + 10, 24, 0.85, 12);
      if (ch === 'D') L(tx * TILE + 8, ty * TILE + 6, 16, 0.7, 8);
    }
    for (const [id, until] of this.session.lamps) this.brighten(id, until);
  }

  brighten(id, until) {
    const s = this.statics.find((l) => l.lamp === id);
    if (!s) return;
    s.until = until;
    const g = this.lampGlow.get(id);
    if (g) {
      this.tweens.killTweensOf(g);
      this.tweens.add({ targets: g, scale: 1.25, alpha: 1, duration: 600, ease: 'Sine.Out' });
      const left = Math.max(0, until - Date.now());
      this.time.delayedCall(left, () => {
        if (s.until > Date.now()) return;
        this.tweens.add({ targets: g, scale: 0.75, alpha: 0.7, duration: 1500 });
      });
    }
    // 반짝이 조각
    for (let i = 0; i < 6; i++) {
      const f = this.add.image(s.x + Phaser.Math.Between(-10, 10), s.y - 10, 'firefly').setDepth(10003).setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({ targets: f, y: f.y - Phaser.Math.Between(10, 22), alpha: 0, duration: Phaser.Math.Between(900, 1500), onComplete: () => f.destroy() });
    }
  }

  setLanterns(n, animate) {
    const want = Math.min(n || 0, LANTERN_SPOTS.length);
    const t = this.treeTop;
    if (!t) return;
    const left = t.x - t.width / 2, top = t.y - t.height;
    while (this.lanterns.length < want) {
      const [lx, ly] = LANTERN_SPOTS[this.lanterns.length];
      const x = left + lx + 1, y = top + ly + 1;
      const img = this.add.image(x, y, 'lantern').setOrigin(0.5, 0).setDepth(10002);
      const glow = this.add.image(x, y + 4, 'glow').setBlendMode(Phaser.BlendModes.ADD).setDepth(10001).setScale(0.28).setAlpha(0.8);
      if (animate) {
        img.setScale(0.2); glow.setAlpha(0);
        this.tweens.add({ targets: img, scale: 1, duration: 500, ease: 'Back.Out' });
        this.tweens.add({ targets: glow, alpha: 0.8, duration: 800 });
      }
      this.tweens.add({ targets: img, angle: { from: -4, to: 4 }, duration: 1800 + Math.random() * 900, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      this.lanterns.push({ img, glow, x, y: y + 4 });
      this.darkDirty = true;
    }
  }

  buildFireflies() {
    this.flies = [];
    const zones = [[3, 12, 14, 18], [25, 12, 34, 17], [12, 2, 20, 8], [35, 11, 46, 17]];
    for (let i = 0; i < 14; i++) {
      const [x0, y0, x1, y1] = zones[i % zones.length];
      const f = this.add.image(Phaser.Math.Between(x0 * TILE, x1 * TILE), Phaser.Math.Between(y0 * TILE, y1 * TILE), 'firefly')
        .setDepth(10003).setBlendMode(Phaser.BlendModes.ADD);
      const wander = () => this.tweens.add({
        targets: f,
        x: Phaser.Math.Clamp(f.x + Phaser.Math.Between(-30, 30), x0 * TILE, x1 * TILE),
        y: Phaser.Math.Clamp(f.y + Phaser.Math.Between(-20, 20), y0 * TILE, y1 * TILE),
        duration: Phaser.Math.Between(2500, 5000), ease: 'Sine.InOut', onComplete: wander,
      });
      wander();
      this.tweens.add({ targets: f, alpha: { from: 0.15, to: 1 }, duration: Phaser.Math.Between(700, 1600), yoyo: true, repeat: -1 });
      this.flies.push(f);
    }
  }

  // 고정된 불빛(가로등, 창문, 등불)은 한 번만 그려 두고, 매 프레임에는 움직이는 빛만 더 지운다
  bakeDark() {
    if (!this.darkBase) this.darkBase = this.make.renderTexture({ x: 0, y: 0, width: WORLD_W, height: WORLD_H }, false).setOrigin(0);
    const list = [];
    const use = (x, y, r, a) => {
      const b = this.make.image({ key: 'light', add: false });
      b.setPosition(x, y).setScale(r / 32).setAlpha(a);
      list.push(b);
    };
    for (const s of this.statics) use(s.x, s.y, s.r, s.a);
    for (const l of this.lanterns) use(l.x, l.y, 12, 0.7);
    this.darkBase.clear();
    this.darkBase.fill(DARK, DARK_ALPHA);
    this.darkBase.erase(list);
    for (const b of list) b.destroy();
    this.darkDirty = false;
  }

  drawDark() {
    if (this.darkDirty || !this.darkBase) this.bakeDark();
    const list = [];
    const use = (x, y, r, a) => {
      let b = this.brushes[list.length];
      if (!b) { b = this.make.image({ key: 'light', add: false }); this.brushes.push(b); }
      b.setPosition(x, y).setScale(r / 32).setAlpha(a);
      list.push(b);
    };
    const v = this.cameras.main.worldView;
    const near = (x, y, r) => x + r > v.x && x - r < v.right && y + r > v.y && y - r < v.bottom;
    const t = Date.now();
    for (const s of this.statics) if (s.lamp && s.until > t && near(s.x, s.y, s.r * 1.45)) use(s.x, s.y, s.r * 1.45, 0.8);
    for (const P of this.players.values()) {
      if (near(P.x, P.y, 30)) use(P.x, P.y - 8, P.self ? 30 : 20, P.self ? 0.6 : 0.45);
    }
    this.dark.clear();
    this.dark.draw(this.darkBase, 0, 0);
    if (list.length) this.dark.erase(list);
  }

  // ------------------------------------------------------------ 매 프레임
  update(time, delta) {
    const dt = Math.min(delta, 100) / 1000;
    const S = this.session;
    const me = this.me;
    const K = this.keys;

    if (me && S.self) {
      const left = K.A.isDown || K.LEFT.isDown, right = K.D.isDown || K.RIGHT.isDown;
      const up = K.W.isDown || K.UP.isDown, down = K.S.isDown || K.DOWN.isDown;
      const ix = (right ? 1 : 0) - (left ? 1 : 0), iy = (down ? 1 : 0) - (up ? 1 : 0);
      const interact = Phaser.Input.Keyboard.JustDown(K.E) || Phaser.Input.Keyboard.JustDown(K.SPACE);

      if (S.state === ST.INTERACTING) {
        if ((ix || iy || interact) && !this.busy) this.standUp();
        me.moving = false;
      } else if (S.state === ST.IN_ROOM) {
        let moved = false;
        if (ix || iy) {
          const len = Math.hypot(ix, iy), step = SPEED * dt;
          const [nx, ny] = slide(me.x, me.y, (ix / len) * step, (iy / len) * step);
          me.data.dir = ix ? (ix > 0 ? 'right' : 'left') : (iy > 0 ? 'down' : 'up');
          moved = nx !== me.x || ny !== me.y;
          me.x = nx; me.y = ny;
        }
        me.moving = moved;
        if (moved) {
          me.walkT += dt;
          if (time - this.sendAt > 80) { S.move(me.x, me.y, me.data.dir, 'walk'); this.sendAt = time; this.sentIdle = false; }
        } else {
          me.walkT = 0;
          if (!this.sentIdle && time - this.sendAt > 80) { S.move(me.x, me.y, me.data.dir, 'idle'); this.sendAt = time; this.sentIdle = true; }
        }
        if (interact) this.tryInteract();
      }
      me.data.sit = S.self.sit || null;
      this.placePlayer(me);
      this.setFrame(me);
    }

    // 다른 사람들: 받은 위치로 부드럽게
    for (const P of this.players.values()) {
      if (P.self) continue;
      const dx = P.tx - P.x, dy = P.ty - P.y, d = Math.hypot(dx, dy);
      if (d > 72) { P.x = P.tx; P.y = P.ty; }
      else if (d > 0.3) {
        const step = Math.min(d, Math.max(SPEED * 1.25, d * 6) * dt);
        P.x += (dx / d) * step; P.y += (dy / d) * step;
      }
      if (Math.abs(dx) > 0.3 || Math.abs(dy) > 0.3) P.data.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      P.moving = !P.data.sit && (d > 0.5 || (P.data.anim === 'walk' && time - P.lastMove < 250));
      P.walkT = P.moving ? P.walkT + dt : 0;
      this.placePlayer(P);
      this.setFrame(P);
    }
    for (const P of this.players.values()) if (P.emo) P.emo.setPosition(Math.round(P.x), Math.round(P.y) - (P.data.sit ? 24 : 27));

    this.updateTarget();
    this.drawDark();
  }

  updateTarget() {
    const S = this.session;
    let o = null;
    if (this.me && S.state === ST.IN_ROOM) o = nearestObject(this.me.x, this.me.y, 12);
    const sitting = S.state === ST.INTERACTING;
    if (o !== this.target || sitting !== this.wasSitting) {
      this.target = o;
      this.wasSitting = sitting;
      const label = sitting ? '일어나기' : o ? ACTION_LABEL[o.type] : '';
      this.hintEl.hidden = !label;
      this.hintEl.innerHTML = label ? `<span><b>E</b>${label}</span>` : '';
      this.hintEl.dataset.object = o?.id || '';
      S.emit('ui:hint', label ? { label, sitting, objectId: o?.id || null } : null);
    }
  }

  tryInteract() {
    const S = this.session;
    if (this.busy || !this.me) return;
    if (S.state === ST.INTERACTING) return this.standUp();
    const o = this.target;
    if (!o) return;
    const action = o.seats ? 'sit' : 'use';
    this.busy = true;
    S.interact(o.id, action).then((r) => {
      this.busy = false;
      if (!r.ok) return S.emit('notice', { level: 'info', text: r.text });
      if (action === 'sit' && this.me) {
        this.me.x = r.x; this.me.y = r.y; this.me.data.dir = r.dir;
        this.sentIdle = true;
      }
      if (r.text) S.emit('ui:dialog', { title: o.text || OBJECT_NAME[o.type], text: r.text });
    });
  }

  standUp() {
    this.busy = true;
    this.session.stand().then((r) => {
      this.busy = false;
      if (!r.ok) return this.session.emit('notice', { level: 'info', text: r.text });
      if (this.me) { this.me.x = r.x; this.me.y = r.y; }
    });
  }

  // 이름표·말풍선·안내를 캐릭터 위에 맞춘다
  positionDom() {
    const cam = this.cameras.main;
    const z = cam.zoom, v = cam.worldView;
    const W = this.scale.width, H = this.scale.height;
    for (const P of this.players.values()) {
      const sx = (P.x - v.x) * z, sy = (P.y - (P.data.sit ? 23 : 26) - v.y) * z;
      const off = sx < -80 || sx > W + 80 || sy < -60 || sy > H + 60;
      P.el.style.display = off ? 'none' : '';
      if (!off) P.el.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px)`;
    }
    const o = this.target;
    if (o && !this.hintEl.hidden) {
      const [x, y, w] = o.rect;
      const top = o.type === 'lamp' || o.type === 'busSign' ? y * TILE - 20 : o.type === 'lanternTree' ? y * TILE - 26 : o.type === 'shelter' ? y * TILE - 26 : y * TILE - 6;
      this.hintEl.style.transform = `translate(${Math.round(((x + w / 2) * TILE - v.x) * z)}px, ${Math.round((top - v.y) * z)}px)`;
    } else if (this.me && !this.hintEl.hidden) {
      // 앉아 있을 때 '일어나기'는 발밑에 (이름표와 겹치지 않게)
      this.hintEl.style.transform = `translate(${Math.round((this.me.x - v.x) * z)}px, ${Math.round((this.me.y + 10 - v.y) * z)}px)`;
    }
  }
}
