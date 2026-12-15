// 화면 B의 지도(Phaser 3). 세 섬, 통로, 장소, 오브젝트 30종, 에이전트, 세계 변화(물길·리프트·별계단·별자리·장치·크레인), 빛의 위상.
// 휠 확대·축소, 끌어서 이동, 미니맵(클릭하면 이동), 섬 바로가기, 에이전트 따라가기, 로그 클릭 강조, 메시지 말풍선.
// 에이전트가 쓴 말풍선 글은 Phaser Text(캔버스 글자)로만 그린다.
import Phaser from 'phaser';
import { paintWorld, PX, WORLD_H, WORLD_W, type IslandShape } from './mapArt.ts';
import { spriteCanvas } from '../art/draw.ts';
import { AREA_STYLE, C } from '../art/palette.ts';
import type { ContentData, GlobalWorld, Loc } from '../types.ts';

export interface MapAgent { id: string; name: string; role: string; color: string; location: string }
export interface MapWorld {
  global: GlobalWorld;
  objects: Record<string, Record<string, unknown>>;
  /** 세션 세계 상태(M01 물길 flow 등) */
  session: Record<string, unknown>;
  flags: string[];
  light: string | null;
  missionId: string | null;
}
export interface MapReport {
  islands: number; routes: number; litRoutes: string[]; minimap: boolean; objects: number; hiddenObjects: number;
  agents: Record<string, string>; highlight: string | null; water: 'on' | 'partial' | 'off'; constellation: boolean; devices: string[]; zoom: number;
}
export interface MapCallbacks { onObject(id: string): void; onAgent(id: string): void; onReport(r: MapReport): void }

const MINI_W = 220;
const MINI_H = 154;
const hex = (c: string) => Phaser.Display.Color.HexStringToColor(c).color;
const SITES = ['lighthouse_lamp', 'bilge_pump', 'ferry_winch'];
const LIGHT_TINT: Record<string, { color: string; alpha: number } | null> = {
  dawn: { color: '#ffb3c8', alpha: 0.16 }, noon: null, dusk: { color: '#f08a3c', alpha: 0.22 }, night: { color: '#0a0f2c', alpha: 0.42 },
};

export class WorldScene extends Phaser.Scene {
  private locs = new Map<string, Loc>();
  private islands: IslandShape[] = [];
  private objectImgs = new Map<string, Phaser.GameObjects.Image>();
  private agentObjs = new Map<string, { box: Phaser.GameObjects.Container; info: MapAgent }>();
  private fx!: Phaser.GameObjects.Graphics;
  private skyFx!: Phaser.GameObjects.Graphics;
  private ring!: Phaser.GameObjects.Graphics;
  private viewRect!: Phaser.GameObjects.Graphics;
  private lightImg: Phaser.GameObjects.Image | null = null;
  private deviceImgs: Phaser.GameObjects.GameObject[] = [];
  private movers: Phaser.GameObjects.GameObject[] = [];
  private moverTweens: Phaser.Tweens.Tween[] = [];
  private mini!: Phaser.Cameras.Scene2D.Camera;
  private dragged = false;
  private highlighted: string | null = null;
  private world: MapWorld | null = null;
  private ready = false;
  private pending: (() => void)[] = [];
  private lastReport: Omit<MapReport, 'agents' | 'highlight' | 'zoom'> = { islands: 0, routes: 0, litRoutes: [], minimap: false, objects: 0, hiddenObjects: 0, water: 'off', constellation: false, devices: [] };

  constructor(private content: ContentData, private cb: MapCallbacks) {
    super({ key: 'world' });
    for (const l of content.locations) this.locs.set(l.id, l);
  }

  /** 준비 전에 온 호출은 모아 뒀다가 create 뒤에 실행한다. */
  private when(f: () => void) {
    if (this.ready) f();
    else this.pending.push(f);
  }

  create() {
    const painted = paintWorld(this.content);
    this.islands = painted.islands;
    this.textures.addCanvas('world', painted.canvas);
    this.add.image(0, 0, 'world').setOrigin(0).setScale(PX).setDepth(0);

    // 빛의 위상 색을 칠할 유리숲 윗면 모양
    const forest = this.islands.find((i) => i.area === 'forest');
    if (forest) {
      for (const [phase, t] of Object.entries(LIGHT_TINT)) {
        if (!t) continue;
        const cv = document.createElement('canvas');
        cv.width = WORLD_W / PX;
        cv.height = WORLD_H / PX;
        const g = cv.getContext('2d')!;
        g.fillStyle = t.color;
        for (const k of forest.mask) g.fillRect(k % cv.width, Math.floor(k / cv.width), 1, 1);
        this.textures.addCanvas(`light_${phase}`, cv);
      }
    }

    this.skyFx = this.add.graphics().setDepth(1);
    this.fx = this.add.graphics().setDepth(2);
    this.ring = this.add.graphics().setDepth(7);

    // 섬 이름과 장소 이름
    for (const a of this.content.areas) {
      const isl = this.islands.find((i) => i.area === a.id)!;
      this.add.text((isl.minX + isl.maxX) / 2 * PX, isl.minY * PX - 26, a.name, {
        fontFamily: 'Malgun Gothic, Apple SD Gothic Neo, sans-serif', fontSize: '22px', fontStyle: 'bold', color: AREA_STYLE[a.id].accent, stroke: C.ink, strokeThickness: 6,
      }).setOrigin(0.5, 1).setDepth(6);
    }
    for (const l of this.content.locations) {
      this.add.text(l.x, l.y + 30, l.name, { fontFamily: 'Malgun Gothic, Apple SD Gothic Neo, sans-serif', fontSize: '13px', color: C.white, stroke: C.ink, strokeThickness: 4 })
        .setOrigin(0.5, 0).setDepth(6);
    }

    // 오브젝트: 장소 위쪽 반원에 늘어놓는다. 마우스를 올리면 이름
    const hover = this.add.text(0, 0, '', { fontFamily: 'Malgun Gothic, Apple SD Gothic Neo, sans-serif', fontSize: '13px', color: C.light, backgroundColor: C.ink, padding: { x: 5, y: 3 } })
      .setOrigin(0.5, 1).setDepth(9).setVisible(false);
    for (const l of this.content.locations) {
      const here = this.content.objects.filter((o) => o.location === l.id);
      here.forEach((o, i) => {
        const n = here.length;
        const ang = Math.PI + (Math.PI * (i + 1)) / (n + 1);
        const x = l.x + Math.cos(ang) * 64;
        const y = l.y + Math.sin(ang) * 46 - 6;
        const key = `obj_${o.id}`;
        if (!this.textures.exists(key)) this.textures.addCanvas(key, spriteCanvas(o.id, 1));
        const img = this.add.image(x, y, key).setScale(PX).setOrigin(0.5, 1).setDepth(3).setInteractive({ useHandCursor: true });
        img.on('pointerup', () => { if (!this.dragged) this.cb.onObject(o.id); });
        img.on('pointerover', () => hover.setText(o.name).setPosition(img.x, img.y - 38).setVisible(true));
        img.on('pointerout', () => hover.setVisible(false));
        this.objectImgs.set(o.id, img);
      });
    }

    // 카메라: 처음엔 전체가 보이게
    const cam = this.cameras.main;
    cam.setBounds(-300, -200, WORLD_W + 600, WORLD_H + 400);
    cam.setBackgroundColor(C.sky0);
    this.fitAll();

    // 미니맵 카메라와 지금 보이는 범위 표시
    this.mini = this.cameras.add(0, 0, MINI_W, MINI_H, false, 'mini').setZoom(Math.min(MINI_W / WORLD_W, MINI_H / WORLD_H)).setBackgroundColor(C.ink);
    this.mini.centerOn(WORLD_W / 2, WORLD_H / 2);
    this.viewRect = this.add.graphics().setDepth(20);
    cam.ignore(this.viewRect);
    this.mini.ignore(this.ring);
    this.placeMini();
    this.scale.on('resize', () => this.placeMini());

    this.setupInput();
    this.ready = true;
    for (const f of this.pending.splice(0)) f();
    this.redrawWorld();
    this.report();
  }

  private fitAll() {
    const cam = this.cameras.main;
    const z = Math.min(cam.width / WORLD_W, cam.height / WORLD_H) * 0.98;
    cam.setZoom(Math.max(0.3, z));
    cam.centerOn(WORLD_W / 2, WORLD_H / 2);
  }

  private placeMini() {
    const { width, height } = this.scale;
    this.mini.setPosition(width - MINI_W - 10, height - MINI_H - 10);
  }

  private inMini(p: Phaser.Input.Pointer) {
    return p.x >= this.mini.x && p.x <= this.mini.x + MINI_W && p.y >= this.mini.y && p.y <= this.mini.y + MINI_H;
  }

  private setupInput() {
    const cam = this.cameras.main;
    let down: { x: number; y: number } | null = null;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.dragged = false;
      if (this.inMini(p)) {
        const z = this.mini.zoom;
        const wx = this.mini.scrollX + this.mini.width / 2 + (p.x - this.mini.x - this.mini.width / 2) / z;
        const wy = this.mini.scrollY + this.mini.height / 2 + (p.y - this.mini.y - this.mini.height / 2) / z;
        cam.stopFollow();
        cam.centerOn(wx, wy);
        this.dragged = true;
        down = null;
        return;
      }
      down = { x: p.x, y: p.y };
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.isDown || !down) return;
      if (Math.abs(p.x - down.x) + Math.abs(p.y - down.y) > 4) this.dragged = true;
      if (!this.dragged) return;
      cam.stopFollow();
      cam.scrollX -= (p.x - p.prevPosition.x) / cam.zoom;
      cam.scrollY -= (p.y - p.prevPosition.y) / cam.zoom;
    });
    this.input.on('pointerup', () => { down = null; });
    this.input.on('wheel', (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      if (this.inMini(p)) return;
      const nz = Phaser.Math.Clamp(cam.zoom * (dy > 0 ? 0.88 : 1.14), 0.3, 3);
      const wx = cam.scrollX + cam.width / 2 + (p.x - cam.x - cam.width / 2) / cam.zoom;
      const wy = cam.scrollY + cam.height / 2 + (p.y - cam.y - cam.height / 2) / cam.zoom;
      cam.setZoom(nz);
      cam.scrollX = wx - cam.width / 2 - (p.x - cam.x - cam.width / 2) / nz;
      cam.scrollY = wy - cam.height / 2 - (p.y - cam.y - cam.height / 2) / nz;
      this.report();
    });
  }

  update() {
    if (!this.ready) return;
    const v = this.cameras.main.worldView;
    this.viewRect.clear();
    this.viewRect.lineStyle(10, hex(C.light), 1);
    this.viewRect.strokeRect(v.x, v.y, v.width, v.height);
  }

  // ---------- 바깥(React)에서 부르는 것 ----------

  setAgents(list: MapAgent[]) {
    this.when(() => {
      const ids = new Set(list.map((a) => a.id));
      for (const [id, a] of this.agentObjs) if (!ids.has(id)) { a.box.destroy(); this.agentObjs.delete(id); }
      for (const info of list) {
        const cur = this.agentObjs.get(info.id);
        if (cur) {
          const moved = cur.info.location !== info.location;
          cur.info = info;
          if (moved) this.moveAgent(info.id, info.location);
          continue;
        }
        const key = `agent_${info.role}_${info.color}`;
        if (!this.textures.exists(key)) this.textures.addCanvas(key, spriteCanvas(`role_${info.role}`, 1, info.color));
        const img = this.add.image(0, 0, key).setScale(PX).setOrigin(0.5, 1);
        const label = this.add.text(0, -40, info.name, { fontFamily: 'Malgun Gothic, Apple SD Gothic Neo, sans-serif', fontSize: '12px', fontStyle: 'bold', color: info.color, stroke: C.ink, strokeThickness: 4 }).setOrigin(0.5, 1);
        const box = this.add.container(0, 0, [img, label]).setDepth(5);
        img.setInteractive({ useHandCursor: true });
        img.on('pointerup', () => { if (!this.dragged) this.cb.onAgent(info.id); });
        this.agentObjs.set(info.id, { box, info });
      }
      this.layoutAgents(false);
      this.report();
    });
  }

  /** 같은 장소의 에이전트를 나란히 세운다. */
  private layoutAgents(animate: boolean, only?: Set<string>) {
    const byLoc = new Map<string, string[]>();
    for (const [id, a] of this.agentObjs) (byLoc.get(a.info.location) ?? byLoc.set(a.info.location, []).get(a.info.location)!).push(id);
    for (const [locId, ids] of byLoc) {
      const l = this.locs.get(locId);
      if (!l) continue;
      ids.forEach((id, i) => {
        const a = this.agentObjs.get(id)!;
        const x = l.x + (i - (ids.length - 1) / 2) * 34;
        const y = l.y + 14;
        if (animate && (!only || only.has(locId))) this.tweens.add({ targets: a.box, x, y, duration: 420, ease: 'Sine.easeInOut' });
        else if (!animate) a.box.setPosition(x, y);
      });
    }
  }

  moveAgent(id: string, location: string) {
    this.when(() => {
      const a = this.agentObjs.get(id);
      if (!a || !this.locs.has(location)) return;
      const from = a.info.location;
      a.info = { ...a.info, location };
      this.layoutAgents(true, new Set([from, location]));
      this.report();
    });
  }

  highlight(location: string | null, agentId?: string | null) {
    this.when(() => {
      this.ring.clear();
      this.tweens.killTweensOf(this.ring);
      this.ring.setAlpha(1);
      this.highlighted = location;
      const l = location ? this.locs.get(location) : null;
      if (l) {
        this.ring.lineStyle(5, hex(C.light), 1);
        this.ring.strokeEllipse(l.x, l.y, 140, 84);
        this.ring.lineStyle(2, hex(C.glow), 1);
        this.ring.strokeEllipse(l.x, l.y, 156, 96);
        this.tweens.add({ targets: this.ring, alpha: 0.25, duration: 380, yoyo: true, repeat: 5 });
        const cam = this.cameras.main;
        cam.stopFollow();
        cam.pan(l.x, l.y, 380, 'Sine.easeInOut');
      }
      const a = agentId ? this.agentObjs.get(agentId) : null;
      if (a) this.tweens.add({ targets: a.box, alpha: 0.2, duration: 160, yoyo: true, repeat: 4, onComplete: () => a.box.setAlpha(1) });
      this.report();
    });
  }

  bubble(agentId: string, text: string) {
    this.when(() => {
      const a = this.agentObjs.get(agentId);
      if (!a) return;
      const t = this.add.text(0, 0, text.length > 80 ? `${text.slice(0, 79)}…` : text, {
        fontFamily: 'Malgun Gothic, Apple SD Gothic Neo, sans-serif', fontSize: '12px', color: C.ink, wordWrap: { width: 170, useAdvancedWrap: true },
      }).setOrigin(0.5, 1);
      const w = t.width + 14;
      const h = t.height + 10;
      const bg = this.add.graphics();
      bg.fillStyle(hex(C.ink), 1).fillRect(-w / 2 - 2, -h - 2, w + 4, h + 4);
      bg.fillStyle(hex(C.white), 1).fillRect(-w / 2, -h, w, h);
      bg.fillStyle(hex(C.white), 1).fillTriangle(-6, 0, 6, 0, 0, 8);
      t.setPosition(0, -5);
      const bub = this.add.container(a.box.x, a.box.y - 58, [bg, t]).setDepth(8);
      this.tweens.add({ targets: bub, alpha: 0, delay: 3600, duration: 500, onComplete: () => bub.destroy() });
    });
  }

  follow(agentId: string | null) {
    this.when(() => {
      const cam = this.cameras.main;
      const a = agentId ? this.agentObjs.get(agentId) : null;
      if (!a) { cam.stopFollow(); return; }
      if (cam.zoom < 0.9) cam.zoomTo(1.1, 300);
      cam.startFollow(a.box, true, 0.12, 0.12);
    });
  }

  focusArea(area: string | null) {
    this.when(() => {
      const cam = this.cameras.main;
      cam.stopFollow();
      if (!area) { this.fitAll(); this.report(); return; }
      const isl = this.islands.find((i) => i.area === area);
      if (!isl) return;
      cam.pan(((isl.minX + isl.maxX) / 2) * PX, ((isl.minY + isl.maxY) / 2) * PX + 30, 450, 'Sine.easeInOut');
      cam.zoomTo(1.15, 450);
      this.time.delayedCall(470, () => this.report());
    });
  }

  setWorld(w: MapWorld) {
    this.world = w;
    this.when(() => { this.redrawWorld(); this.report(); });
  }

  // ---------- 세계 변화 그리기 ----------

  private visible(cond: Record<string, unknown> | undefined): boolean {
    if (!cond || !this.world) return true;
    const w = this.world;
    const arr = (k: string) => (Array.isArray(cond[k]) ? (cond[k] as string[]) : null);
    if (arr('phase') && !arr('phase')!.includes(w.light ?? '')) return false;
    if (arr('flags_all') && !arr('flags_all')!.every((f) => w.flags.includes(f))) return false;
    if (arr('flags_none') && arr('flags_none')!.some((f) => w.flags.includes(f))) return false;
    if (arr('global_all') && !arr('global_all')!.every((f) => w.global.flags.includes(f))) return false;
    if (arr('global_none') && arr('global_none')!.some((f) => w.global.flags.includes(f))) return false;
    if (arr('mission') && !arr('mission')!.includes(w.missionId ?? '')) return false;
    return true;
  }

  private redrawWorld() {
    const w = this.world;
    const flags = w?.global.flags ?? [];
    const g = this.fx;
    g.clear();
    this.skyFx.clear();
    for (const t of this.moverTweens) t.remove();
    this.moverTweens = [];
    for (const m of [...this.movers, ...this.deviceImgs]) { this.tweens.killTweensOf(m); m.destroy(); }
    this.movers = [];
    this.deviceImgs = [];
    const L = (id: string) => this.locs.get(id)!;

    // 통로
    const lit: string[] = [];
    for (const r of this.content.routes) {
      const a = L(r.from), b = L(r.to);
      const open = !r.requires_flag || flags.includes(r.requires_flag);
      if (open) lit.push(r.id);
      if (r.id === 'cable_lift') {
        const ax = a.x + 18 * PX, ay = a.y - 22 * PX, bx = b.x - 18 * PX, by = b.y - 14 * PX;
        g.lineStyle(open ? 4 : 3, hex(open ? C.brass : C.steelDark), 1).lineBetween(ax, ay, bx, by);
        const key = 'obj_cable_lift';
        if (!this.textures.exists(key)) this.textures.addCanvas(key, spriteCanvas('cable_lift', 1));
        const cab = this.add.image(ax, ay, key).setScale(2).setOrigin(0.5, 0.1).setDepth(3).setAlpha(open ? 1 : 0.65);
        this.movers.push(cab);
        if (open) {
          for (let i = 1; i < 10; i++) {
            const dot = this.add.rectangle(ax + ((bx - ax) * i) / 10, ay + ((by - ay) * i) / 10, 6, 6, hex(C.light)).setDepth(3);
            this.tweens.add({ targets: dot, alpha: 0.2, duration: 500, yoyo: true, repeat: -1, delay: i * 90 });
            this.movers.push(dot);
          }
          this.tweens.add({ targets: cab, x: bx, y: by, duration: 5200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        }
      } else if (r.id === 'star_stair' && open) {
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        for (let s = 22 * PX; s < len - 20 * PX; s += 7 * PX) {
          const t = s / len;
          const st = this.add.star(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - 4, 4, 3, 8, hex(C.light)).setDepth(3);
          this.tweens.add({ targets: st, alpha: 0.35, duration: 700, yoyo: true, repeat: -1, delay: (s % 5) * 120 });
          this.movers.push(st);
        }
      }
    }

    // 물길: 전역 복구나 이 세션에서 복구하면 샘 → 수문 → 수로 끝까지, 수문만 열려 있으면 샘에서 수문까지(아래가 막힘)
    const full = flags.includes('forest.stream_restored') || w?.session?.flow === 'restored';
    const partial = !full && w?.objects?.sluice_gate?.open === true;
    const water: MapReport['water'] = full ? 'on' : partial ? 'partial' : 'off';
    if (full || partial) {
      const path = (full ? ['forest.spring', 'forest.sluice', 'forest.channel'] : ['forest.spring', 'forest.sluice']).map((id) => L(id));
      const pts = [{ x: path[0].x + 20, y: path[0].y + 8 }, ...path.slice(1).map((p) => ({ x: p.x, y: p.y + 8 }))];
      g.lineStyle(14, hex(C.water), 0.9);
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y + 2);
      for (const p of pts.slice(1)) g.lineTo(p.x, p.y + 2);
      g.strokePath();
      g.lineStyle(4, hex(C.waterLight), 1);
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (const p of pts.slice(1)) g.lineTo(p.x, p.y);
      g.strokePath();
      const segs = pts.length - 1;
      for (let i = 0; i < 4; i++) {
        const sp = this.add.rectangle(pts[0].x, pts[0].y, 6, 3, hex(C.white)).setDepth(3);
        this.movers.push(sp);
        this.moverTweens.push(this.tweens.addCounter({
          from: 0, to: 1, duration: 1300 * segs, repeat: -1, delay: i * 650,
          onUpdate: (tw) => {
            const v = Math.min(0.9999, tw.getValue() ?? 0) * segs;
            const seg = Math.floor(v);
            const f = v - seg;
            sp.setPosition(pts[seg].x + (pts[seg + 1].x - pts[seg].x) * f, pts[seg].y + (pts[seg + 1].y - pts[seg].y) * f);
          },
        }));
      }
    }

    // 하늘의 별자리(가장 최근에 되찾은 것)
    const con = w?.global.constellations?.[w.global.constellations.length - 1];
    if (con) {
      const ox = 690, oy = 40, cell = 11;
      const pts = [...con.stars].sort((p, q) => p[0] - q[0] || p[1] - q[1]).map(([x, y]) => ({ x: ox + x * cell, y: oy + y * cell }));
      this.skyFx.lineStyle(2, hex(C.lavender), 0.8);
      this.skyFx.beginPath();
      pts.forEach((p, i) => (i ? this.skyFx.lineTo(p.x, p.y) : this.skyFx.moveTo(p.x, p.y)));
      this.skyFx.strokePath();
      for (const p of pts) {
        const s = this.add.star(p.x, p.y, 4, 2, 7, hex(C.glow)).setDepth(1);
        this.tweens.add({ targets: s, scale: 1.4, duration: 900, yoyo: true, repeat: -1 });
        this.movers.push(s);
      }
      const label = this.add.text(ox + 8 * cell, oy + 16 * cell + 6, con.name, { fontFamily: 'Malgun Gothic, sans-serif', fontSize: '13px', color: C.lavender, stroke: C.ink, strokeThickness: 3 }).setOrigin(0.5, 0).setDepth(1);
      this.movers.push(label);
    }

    // 크레인 작동(이 세션)
    if (w?.objects?.cargo_crane?.running === true) {
      const img = this.objectImgs.get('cargo_crane');
      if (img) {
        const glow = this.add.circle(img.x, img.y - 18, 30, hex(C.orange), 0.25).setDepth(2);
        this.tweens.add({ targets: glow, scale: 1.3, alpha: 0.05, duration: 800, yoyo: true, repeat: -1 });
        this.movers.push(glow);
      }
    }

    // 설치된 장치: 이 세션에 설치된 것은 또렷하게, 앞선 세션이 남긴 것은 흐리게
    const devices: string[] = [];
    const devKey = 'obj_device';
    if (!this.textures.exists(devKey)) this.textures.addCanvas(devKey, spriteCanvas('device', 1));
    for (const site of SITES) {
      const img = this.objectImgs.get(site);
      if (!img) continue;
      const here = w?.objects?.[site]?.installed_device;
      const legacy = (w?.global.devices ?? []).filter((d) => d.site === site).pop();
      if (!here && !legacy) continue;
      devices.push(site);
      const d = this.add.image(img.x + 22, img.y + 4, devKey).setScale(2).setOrigin(0.5, 1).setDepth(4).setAlpha(here ? 1 : 0.55);
      this.deviceImgs.push(d);
      if (site === 'lighthouse_lamp' && here) {
        const beam = this.add.triangle(img.x, img.y - 24, 0, 0, 260, -60, 260, 40, hex(C.glow), 0.22).setOrigin(0, 0.5).setDepth(2);
        this.tweens.add({ targets: beam, alpha: 0.08, duration: 1100, yoyo: true, repeat: -1 });
        this.deviceImgs.push(beam);
      }
    }

    // 오브젝트가 지금 보이는지(빛의 위상·플래그 조건). 안 보이면 흐리게
    let hidden = 0;
    for (const o of this.content.objects) {
      const img = this.objectImgs.get(o.id);
      if (!img) continue;
      const vis = this.visible(o.visible_when);
      if (!vis) hidden++;
      img.setAlpha(vis ? 1 : 0.3);
    }

    // 유리숲 빛의 위상
    this.lightImg?.destroy();
    this.lightImg = null;
    const t = w?.light ? LIGHT_TINT[w.light] : null;
    if (t && w?.light && this.textures.exists(`light_${w.light}`)) {
      this.lightImg = this.add.image(0, 0, `light_${w.light}`).setOrigin(0).setScale(PX).setAlpha(t.alpha).setDepth(2.5);
    }

    this.lastReport = {
      islands: this.islands.length, routes: this.content.routes.length, litRoutes: lit, minimap: !!this.mini?.visible,
      objects: this.objectImgs.size, hiddenObjects: hidden, water, constellation: !!con, devices,
    };
  }

  private report() {
    const agents: Record<string, string> = {};
    for (const [id, a] of this.agentObjs) agents[id] = a.info.location;
    this.cb.onReport({ ...this.lastReport, minimap: !!this.mini?.visible, agents, highlight: this.highlighted, zoom: Math.round(this.cameras.main.zoom * 100) / 100 });
  }
}
