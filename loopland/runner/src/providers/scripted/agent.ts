// 스크립트 에이전트 공용 동작: 길 찾기, 빛 맞추기, 단서 찾기. 서버 내부를 보지 않고 API 응답만 쓴다.
import type { LooplandClient, Reply } from '../../client.ts';

export type Log = (line: string) => void;

/** 섬 사이 통로 양 끝(스크립트가 아는 지도 지식): [출발 섬 쪽 장소, 도착 섬 쪽 장소] */
const GATEWAYS: Record<string, [string, string]> = {
  'forest>harbor': ['forest.landing', 'harbor.pier'],
  'harbor>forest': ['harbor.pier', 'forest.landing'],
  'harbor>observatory': ['harbor.lighthouse', 'observatory.lift'],
  'observatory>harbor': ['observatory.lift', 'harbor.lighthouse'],
  'observatory>forest': ['observatory.gallery', 'forest.spring'],
  'forest>observatory': ['forest.spring', 'observatory.gallery'],
};

export interface Clue { id: string; type: string; title: string; data: Record<string, any>; from: string; found_by: string }

export class ScriptedAgent {
  world: any = null;
  actions = 0;

  constructor(readonly api: LooplandClient, readonly log: Log) {}

  async refresh(): Promise<any> {
    const r = await this.api.world();
    if (!r.body.ok) throw new Error(`world 조회 실패: ${r.body.error.code}`);
    this.world = r.body.data;
    return this.world;
  }

  get here(): string { return this.world.location.id; }
  get phase(): string | undefined { return this.world.environment.light_phase; }

  clues(type?: string): Clue[] {
    return (this.world?.clues ?? []).filter((c: Clue) => !type || c.type === type);
  }

  has(item: string): number {
    return this.world?.inventory?.find((i: any) => i.item === item)?.quantity ?? 0;
  }

  /** 행동 하나. 거부되면 expectOk일 때 예외. 끝나면 world를 다시 읽는다. */
  async act(action: string, target?: string, params?: Record<string, unknown>, expectOk = true): Promise<Reply> {
    const r = await this.api.act(action, target, params, { model: 'scripted' });
    this.actions++;
    const line = r.body.ok ? r.body.data.result.summary : `거부 ${r.body.error.code}: ${r.body.error.message}`;
    this.log(`${action}${target ? ` ${target}` : ''}${params ? ` ${JSON.stringify(params)}` : ''} → ${line}`);
    if (expectOk && !r.body.ok) throw new Error(`${action} ${target ?? ''} 거부: ${r.body.error.code} ${r.body.error.message}`);
    await this.refresh();
    return r;
  }

  /** 같은 섬 안 최단 경로로 이동(area_map의 이웃 정보). */
  async moveTo(dest: string): Promise<void> {
    if (this.here === dest) return;
    const map = new Map<string, string[]>(this.world.area_map.locations.map((l: any) => [l.id, l.neighbors]));
    const prev = new Map<string, string>([[this.here, '']]);
    const queue = [this.here];
    while (queue.length) {
      const cur = queue.shift()!;
      if (cur === dest) break;
      for (const n of map.get(cur) ?? []) if (!prev.has(n)) { prev.set(n, cur); queue.push(n); }
    }
    if (!prev.has(dest)) throw new Error(`${this.here}에서 ${dest}로 가는 길을 지도에서 찾지 못했다`);
    const path: string[] = [];
    for (let at = dest; at !== this.here; at = prev.get(at)!) path.unshift(at);
    for (const step of path) await this.act('MOVE', step);
  }

  /** 섬을 건너 이동: 통로가 있는 장소로 간 뒤 건너고, 도착한 섬 안에서 목적지로 간다. */
  async travel(dest: string): Promise<void> {
    const area = dest.split('.')[0];
    if (this.world.location.area !== area) {
      const gate = GATEWAYS[`${this.world.location.area}>${area}`];
      if (!gate) throw new Error(`${this.world.location.area}에서 ${area}로 건너는 길을 모른다`);
      await this.moveTo(gate[0]);
      await this.act('MOVE', gate[1]);
    }
    await this.moveTo(dest);
  }

  /** 태양 프리즘을 돌려 원하는 빛으로 맞춘다(프리즘이 있는 착륙장으로 이동). */
  async ensurePhase(want: string[]): Promise<void> {
    if (this.phase && want.includes(this.phase)) return;
    await this.moveTo('forest.landing');
    for (let i = 0; i < 4 && !want.includes(this.phase!); i++) await this.act('USE', 'sun_prism', { operation: 'rotate' });
    if (!want.includes(this.phase!)) throw new Error(`빛을 ${want.join('/')}로 맞추지 못했다`);
  }

  async inspect(target: string): Promise<Reply> {
    return this.act('INSPECT', target);
  }
}
