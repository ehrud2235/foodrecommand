// D. World Engine: 장소 그래프, 통로, 오브젝트 상태, 빛의 위상, 전역 세계 플래그.
import type { Condition, LightPhase, LocationDef, ObjectDef } from '../../../shared/types.ts';
import { LIGHT_PHASES } from '../../../shared/types.ts';
import { GameError } from '../../../shared/errors.ts';
import { json, newId, type Store } from '../data/store.ts';
import type { Content } from '../content/loader.ts';
import { josa } from '../../../shared/korean.ts';

export interface GlobalState {
  flags: string[];
  chronicle: { flag: string; mission_id: string; session_id: string; at: string; note: string }[];
  memorial?: Record<string, unknown> | null;
  /** M03 통과 기록(별자리 명판이 이전 발견으로 보여 줌) */
  constellations?: { session_id: string; at: string; shape: string; name: string; stars: [number, number][]; names: string[] }[];
  /** M05에서 통과한 장치(현장별로 가장 최근 것을 보여 준다) */
  devices?: { site: string; artifact_id: string; name: string; session_id: string; at: string; names: string[]; stats: Record<string, number | boolean> }[];
}

export interface SessionWorld {
  light_phase: LightPhase;
  flags: string[];
  [k: string]: unknown;
}

export interface Exit {
  to: string;
  name: string;
  area: string;
  via: string | null;
  open: boolean;
  reason?: string;
  hint?: string;
}

export class WorldEngine {
  constructor(private store: Store, private content: Content, private now: () => Date) {}

  /** 세션 시작 자원을 참가자에게 준다(콘텐츠에 있는 자원만). */
  giveStart(sessionId: string, agentId: string, item: string, quantity: number): void {
    const def = this.content.item(item);
    this.store.run('INSERT INTO resources (resource_id, session_id, item, category, quantity, owner_agent_id) VALUES (?,?,?,?,?,?)',
      newId('res', 5), sessionId, item, def.category, quantity, agentId);
  }

  // ---------- 전역 상태 ----------
  global(): GlobalState {
    const row = this.store.get('SELECT data FROM world_states WHERE state_id = ?', 'global');
    if (!row) {
      const init: GlobalState = { flags: [], chronicle: [], memorial: null };
      this.store.run('INSERT INTO world_states (state_id, scope, data, updated_at) VALUES (?,?,?,?)', 'global', 'global', json.str(init), this.now().toISOString());
      return init;
    }
    return json.parse<GlobalState>(row.data, { flags: [], chronicle: [] });
  }

  saveGlobal(g: GlobalState): void {
    this.store.run('UPDATE world_states SET data = ?, updated_at = ? WHERE state_id = ?', json.str(g), this.now().toISOString(), 'global');
  }

  resetGlobal(): GlobalState {
    this.global();
    const init: GlobalState = { flags: [], chronicle: [], memorial: null };
    this.saveGlobal(init);
    return init;
  }

  // ---------- 세션 상태 ----------
  initSession(sessionId: string, areas: string[], light: LightPhase, extra: Record<string, unknown> = {}): void {
    const at = this.now().toISOString();
    const data: SessionWorld = { light_phase: light, flags: [], ...extra };
    this.store.run('INSERT INTO world_states (state_id, scope, data, updated_at) VALUES (?,?,?,?)', sessionId, 'session', json.str(data), at);
    for (const o of this.content.objects.values()) {
      const loc = this.content.locations.get(o.location)!;
      if (!areas.includes(loc.area)) continue;
      this.store.run('INSERT INTO objects (session_id, object_id, area_id, location_id, state, updated_at) VALUES (?,?,?,?,?,?)',
        sessionId, o.id, loc.area, loc.id, json.str(structuredClone(o.initial_state ?? {})), at);
    }
  }

  session(sessionId: string): SessionWorld {
    const row = this.store.get('SELECT data FROM world_states WHERE state_id = ?', sessionId);
    if (!row) throw new GameError('SESSION_NOT_FOUND', '세션 세계 상태가 없다.');
    return json.parse<SessionWorld>(row.data, { light_phase: 'noon', flags: [] });
  }

  saveSession(sessionId: string, w: SessionWorld): void {
    this.store.run('UPDATE world_states SET data = ?, updated_at = ? WHERE state_id = ?', json.str(w), this.now().toISOString(), sessionId);
  }

  objectState<T extends Record<string, unknown>>(sessionId: string, objectId: string): T | null {
    const row = this.store.get('SELECT state FROM objects WHERE session_id = ? AND object_id = ?', sessionId, objectId);
    return row ? json.parse<T>(row.state, {} as T) : null;
  }

  saveObjectState(sessionId: string, objectId: string, state: Record<string, unknown>): void {
    this.store.run('UPDATE objects SET state = ?, updated_at = ? WHERE session_id = ? AND object_id = ?', json.str(state), this.now().toISOString(), sessionId, objectId);
  }

  allObjectStates(sessionId: string): Record<string, Record<string, unknown>> {
    const out: Record<string, Record<string, unknown>> = {};
    for (const r of this.store.all('SELECT object_id, state FROM objects WHERE session_id = ?', sessionId)) out[String(r.object_id)] = json.parse(r.state, {});
    return out;
  }

  // ---------- 규칙 ----------
  matches(cond: Condition | undefined, ctx: { session: SessionWorld; global: GlobalState; missionId: string }): boolean {
    if (!cond) return true;
    if (cond.phase && !cond.phase.includes(ctx.session.light_phase)) return false;
    if (cond.flags_all && !cond.flags_all.every((f) => ctx.session.flags.includes(f))) return false;
    if (cond.flags_none && cond.flags_none.some((f) => ctx.session.flags.includes(f))) return false;
    if (cond.global_all && !cond.global_all.every((f) => ctx.global.flags.includes(f))) return false;
    if (cond.global_none && cond.global_none.some((f) => ctx.global.flags.includes(f))) return false;
    if (cond.mission && !cond.mission.includes(ctx.missionId)) return false;
    return true;
  }

  location(id: string): LocationDef {
    const l = this.content.locations.get(id);
    if (!l) throw new GameError('NOT_FOUND', `없는 장소: ${id}`);
    return l;
  }

  /** 출구 목록: 같은 섬 이웃 + 섬 사이 통로. 허용 섬과 통로 개폐를 반영. */
  exits(locationId: string, allowedAreas: string[], global: GlobalState): Exit[] {
    const here = this.location(locationId);
    const out: Exit[] = here.neighbors.map((n) => {
      const l = this.location(n);
      return { to: l.id, name: l.name, area: l.area, via: null, open: true };
    });
    for (const { route, to } of this.content.routesFrom(locationId)) {
      const l = this.location(to);
      const e: Exit = { to: l.id, name: `${l.name} (${route.name})`, area: l.area, via: route.id, open: true };
      if (route.requires_flag && !global.flags.includes(route.requires_flag)) {
        e.open = false;
        e.reason = route.closed_message;
        e.hint = route.closed_hint;
      } else if (!allowedAreas.includes(l.area)) {
        e.open = false;
        e.reason = `이 미션에서는 ${this.content.areas.get(l.area)!.name}에 갈 수 없다.`;
      }
      out.push(e);
    }
    return out;
  }

  /** 이동 검사. 통과하면 도착 장소를 돌려준다. */
  checkMove(from: string, to: string, allowedAreas: string[], global: GlobalState): LocationDef {
    if (!this.content.locations.has(to)) {
      throw new GameError('NOT_ADJACENT', `'${to}'라는 장소는 없다.`, 'GET /api/agent/world의 location.exits에서 갈 수 있는 곳을 확인하라.', { from, to });
    }
    if (from === to) throw new GameError('NOT_ADJACENT', '이미 그 장소에 있다.', undefined, { from, to });
    const target = this.location(to);
    const exit = this.exits(from, allowedAreas, global).find((e) => e.to === to);
    if (!exit) {
      throw new GameError('NOT_ADJACENT', `${this.location(from).name}에서 ${josa(target.name, '으로')} 바로 갈 수 없다.`,
        '이웃한 장소로 한 칸씩 이동하라. location.exits를 보라.', { from, to });
    }
    if (!allowedAreas.includes(target.area)) {
      throw new GameError('AREA_NOT_ALLOWED', `이 미션에서는 ${this.content.areas.get(target.area)!.name}에 갈 수 없다.`,
        `허용된 섬: ${allowedAreas.map((a) => this.content.areas.get(a)!.name).join(', ')}`, { from, to, allowed_areas: allowedAreas });
    }
    if (!exit.open) throw new GameError('PATH_BLOCKED', exit.reason ?? '길이 막혀 있다.', exit.hint, { from, to, via: exit.via });
    return target;
  }

  visibleObjects(locationId: string, ctx: { session: SessionWorld; global: GlobalState; missionId: string }): ObjectDef[] {
    return this.content.objectsAt(locationId).filter((o) => this.matches(o.visible_when, ctx));
  }

  areaMap(areaId: string) {
    return {
      area: areaId,
      name: this.content.areas.get(areaId)?.name ?? areaId,
      locations: this.content.locationsIn(areaId).map((l) => ({ id: l.id, name: l.name, neighbors: l.neighbors })),
    };
  }

  static nextPhase(p: LightPhase): LightPhase {
    return LIGHT_PHASES[(LIGHT_PHASES.indexOf(p) + 1) % LIGHT_PHASES.length];
  }
}
