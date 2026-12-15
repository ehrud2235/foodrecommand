// F. Interaction Engine 공용 도구: 한 행동을 처리하는 동안의 상태(Ctx)와 자원·단서·오브젝트 조작.
import { createHash } from 'node:crypto';
import type { LightPhase, MissionDef, ObjectDef } from '../../../shared/types.ts';
import { GameError } from '../../../shared/errors.ts';
import { json, newId } from '../data/store.ts';
import type { Game } from '../game.ts';
import type { ParticipantRow, SessionRow } from '../session/sessions.ts';
import type { GlobalState, SessionWorld } from '../world/world.ts';
import { josa } from '../../../shared/korean.ts';

export const PHASE_NAME: Record<LightPhase, string> = { dawn: '새벽', noon: '정오', dusk: '황혼', night: '밤' };
export const DIR_NAME: Record<string, string> = { N: '북', E: '동', S: '남', W: '서' };

export interface DiscoveryRef { id: string; type: string; title: string }
export interface InventoryChange { item: string; name: string; delta: number; quantity: number }
export interface WorldChange { scope: 'session' | 'global'; key: string; description: string }

export interface Outcome {
  summary: string;
  details: Record<string, unknown>;
  discoveries: DiscoveryRef[];
  inventory_changes: InventoryChange[];
  world_changes: WorldChange[];
}

/** 세션 세계 상태에 쌓는 자원 사용 통계(평가의 "자원 활용" 항목). */
export interface UsageStats {
  collected: Record<string, number>;
  crafted: Record<string, number>;
  used: Record<string, number>;
}

const bump = (m: Record<string, number>, k: string, n: number) => { m[k] = (m[k] ?? 0) + n; };

/** 데이터 해시: 같은 내용의 단서는 한 번만 저장된다. */
export function dataHash(data: unknown): string {
  return createHash('sha256').update(json.str(data)).digest('hex').slice(0, 32);
}

export class Ctx {
  readonly out: Outcome = { summary: '', details: {}, discoveries: [], inventory_changes: [], world_changes: [] };
  readonly sw: SessionWorld;
  readonly global: GlobalState;
  private objCache = new Map<string, Record<string, unknown>>();
  private dirtyObjs = new Set<string>();

  constructor(
    readonly game: Game,
    readonly session: SessionRow,
    readonly participant: ParticipantRow,
    readonly def: MissionDef,
    readonly params: Record<string, unknown>,
  ) {
    this.sw = game.world.session(session.session_id);
    this.global = game.world.global();
  }

  get agentId(): string { return this.participant.agent_id; }
  get sessionId(): string { return this.session.session_id; }
  get missionId(): string { return this.session.mission_id; }
  get content() { return this.game.content; }
  get variant(): Record<string, unknown> { return this.session.variant; }
  get here(): string { return this.participant.location_id; }

  t(objectId: string, key: string, vars: Record<string, string | number> = {}): string {
    return this.content.text(objectId, key, vars);
  }

  phase(): LightPhase { return this.sw.light_phase; }

  setPhase(p: LightPhase): void { this.sw.light_phase = p; }

  stats(): UsageStats {
    this.sw.stats ??= { collected: {}, crafted: {}, used: {} };
    return this.sw.stats as UsageStats;
  }

  // ---------- 오브젝트 상태 ----------
  obj<T extends Record<string, unknown> = Record<string, unknown>>(objectId: string): T {
    let s = this.objCache.get(objectId);
    if (!s) {
      s = this.game.world.objectState(this.sessionId, objectId) ?? {};
      this.objCache.set(objectId, s);
    }
    return s as T;
  }

  setObj(objectId: string, patch: Record<string, unknown>): void {
    Object.assign(this.obj(objectId), patch);
    this.dirtyObjs.add(objectId);
  }

  /** 행동이 끝나면 한 번에 저장(같은 트랜잭션 안). */
  save(): void {
    for (const id of this.dirtyObjs) this.game.world.saveObjectState(this.sessionId, id, this.obj(id));
    this.game.world.saveSession(this.sessionId, this.sw);
  }

  // ---------- 자원 ----------
  qty(item: string, agentId = this.agentId): number {
    const r = this.game.store.get('SELECT quantity FROM resources WHERE session_id = ? AND owner_agent_id = ? AND item = ?', this.sessionId, agentId, item);
    return r ? Number(r.quantity) : 0;
  }

  give(item: string, n: number, kind: 'collected' | 'crafted' = 'collected'): void {
    const def = this.content.item(item);
    this.game.store.run(
      `INSERT INTO resources (resource_id, session_id, item, category, quantity, owner_agent_id) VALUES (?,?,?,?,?,?)
       ON CONFLICT(session_id, owner_agent_id, item) DO UPDATE SET quantity = quantity + excluded.quantity`,
      newId('res', 5), this.sessionId, item, def.category, n, this.agentId);
    bump(this.stats()[kind], item, n);
    this.out.inventory_changes.push({ item, name: def.name, delta: n, quantity: this.qty(item) });
  }

  /** 자원을 쓴다. 모자라면 code 오류(기본 INSUFFICIENT_RESOURCES). */
  take(item: string, n: number, code: 'INSUFFICIENT_RESOURCES' | 'ITEM_NOT_FOUND' = 'INSUFFICIENT_RESOURCES'): void {
    const have = this.qty(item);
    const name = this.content.items.get(item)?.name ?? item;
    if (have < n) {
      throw new GameError(code, have === 0 ? `${josa(name, '을')} 갖고 있지 않다.` : `${josa(name, '이')} 모자란다. (필요 ${n}, 보유 ${have})`,
        'GET /api/agent/world의 inventory를 확인하라.', { item, need: n, have });
    }
    this.game.store.run('UPDATE resources SET quantity = quantity - ? WHERE session_id = ? AND owner_agent_id = ? AND item = ?', n, this.sessionId, this.agentId, item);
    bump(this.stats().used, item, n);
    this.out.inventory_changes.push({ item, name, delta: -n, quantity: have - n });
  }

  // ---------- 단서 ----------
  /** 단서를 얻는다. 같은 내용을 이미 알면 새로 만들지 않는다. data의 구조 값이 같으면 같은 단서다. */
  discover(type: string, text: string, data: Record<string, unknown> = {}, source: string | null = null): DiscoveryRef | null {
    const def = this.content.clues.get(type);
    if (!def) throw new Error(`콘텐츠에 없는 단서 유형: ${type}`);
    const hash = dataHash(data);
    const exists = this.game.store.get('SELECT discovery_id FROM discoveries WHERE session_id = ? AND holder_agent_id = ? AND clue_type = ? AND data_hash = ?',
      this.sessionId, this.agentId, type, hash);
    if (exists) return null;
    const id = newId('clu', 4);
    this.game.store.run(
      `INSERT INTO discoveries (discovery_id, session_id, holder_agent_id, clue_type, title, data, data_hash, origin_agent_id, received_from, source_object, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      id, this.sessionId, this.agentId, type, def.title, json.str({ ...data, text }), hash, this.agentId, null, source, this.game.now().toISOString());
    const ref = { id, type, title: def.title };
    this.out.discoveries.push(ref);
    return ref;
  }

  /** 세션 참가자 누구라도 이 유형의 단서를 갖고 있는가(단계 판정은 팀 지식 기준). */
  teamHas(type: string): boolean {
    return !!this.game.store.get('SELECT 1 AS x FROM discoveries WHERE session_id = ? AND clue_type = ? LIMIT 1', this.sessionId, type);
  }

  // ---------- 세계 변화 ----------
  change(scope: 'session' | 'global', key: string, description: string): void {
    this.out.world_changes.push({ scope, key, description });
  }

  /** 수집 공통 규칙: 상태의 남은 수량에서 꺼낸다. */
  collectFrom(obj: ObjectDef, stateKey: string, item: string, quantity: number, emptyKey = 'empty'): number {
    const remaining = Number(this.obj(obj.id)[stateKey] ?? 0);
    if (remaining <= 0) throw new GameError('DEPLETED', this.t(obj.id, emptyKey), '다른 곳에서 구하거나 다른 방법을 찾아라.', { object: obj.id });
    const n = Math.min(quantity, remaining);
    this.setObj(obj.id, { [stateKey]: remaining - n });
    this.give(item, n);
    return n;
  }
}

/** 조건이 안 맞아 거부할 때. requires는 무엇이 필요한지(에이전트가 다음 행동을 고를 수 있게). */
export function notMet(message: string, hint: string | undefined, requires: Record<string, unknown>): GameError {
  return new GameError('CONDITION_NOT_MET', message, hint, { requires });
}

export function usageStatsOf(sw: SessionWorld): UsageStats {
  return (sw.stats as UsageStats | undefined) ?? { collected: {}, crafted: {}, used: {} };
}
