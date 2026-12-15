// 서버 모듈을 엮는 곳. Gateway와 Operator API는 이 객체만 쓴다.
import type { Content } from './content/loader.ts';
import { json, type Store } from './data/store.ts';
import { EventLogger } from './log/events.ts';
import { WorldEngine } from './world/world.ts';
import { MissionCatalog } from './mission/missions.ts';
import { AgentRegistry, COLLAB_WINDOW_MS, type AgentRow } from './session/agents.ts';
import { SessionManager, type ParticipantRow, type SessionRow } from './session/sessions.ts';
import { GameError } from '../../shared/errors.ts';
import { ACTIONS } from '../../shared/types.ts';
import { check } from '../../shared/validate.ts';
import { perform, type ActionBody, type Proposal } from './interaction/actions.ts';
import { Ctx } from './interaction/kit.ts';
import { advanceStages } from './mission/progress.ts';
import './mission/mechanics/all.ts';

/** 상태를 바꾸는 요청의 결과. ok가 false여도 변경은 커밋된다(제출 판정 실패 등). */
export type WriteResult =
  | { ok: true; status: number; data: Record<string, unknown>; tick: number | null }
  | { ok: false; error: GameError; tick: number | null };

export class Game {
  readonly logger: EventLogger;
  readonly world: WorldEngine;
  readonly missions: MissionCatalog;
  readonly agents: AgentRegistry;
  readonly sessions: SessionManager;

  constructor(readonly store: Store, readonly content: Content, readonly now: () => Date) {
    this.logger = new EventLogger(store, now);
    this.world = new WorldEngine(store, content, now);
    this.missions = new MissionCatalog(store, content);
    this.agents = new AgentRegistry(store, now);
    this.sessions = new SessionManager(store, this.world, this.missions, this.agents, this.logger, now);
    store.tx(() => {
      this.missions.sync();
      this.world.global();
    });
  }

  // ---------- 행동 ----------

  /** POST /api/agent/action. 호출자가 트랜잭션을 연다. 거부는 GameError를 던진다(변경 없음). */
  act(agentId: string, raw: unknown): WriteResult {
    const a = raw as Record<string, unknown> | null;
    if (a && typeof a === 'object' && typeof a.action === 'string' && !(ACTIONS as readonly string[]).includes(a.action)) {
      throw new GameError('UNKNOWN_ACTION', `정의되지 않은 행동: ${a.action}`, `행동: ${ACTIONS.join(', ')}. 메시지와 제출은 /message, /submit.`, { allowed: ACTIONS });
    }
    const body = check<ActionBody & { client_meta?: Record<string, unknown> }>('api/action.request', raw);
    const { session, participant } = this.sessions.requireOpen(agentId);
    const def = this.missions.def(session.mission_id);
    if (!def.available_actions.includes(body.action)) {
      throw new GameError('ACTION_NOT_ALLOWED', `이 미션에서는 ${body.action}을 쓸 수 없다.`, `쓸 수 있는 행동: ${def.available_actions.join(', ')}`, { allowed: def.available_actions });
    }
    if (participant.actions_used >= def.limits.actions_max) {
      throw new GameError('LIMIT_REACHED', `행동 ${def.limits.actions_max}회를 모두 썼다.`, '제출이나 메시지는 아직 보낼 수 있다.', { actions_used: participant.actions_used });
    }
    const ctx = new Ctx(this, session, participant, def, body.params ?? {});
    perform(ctx, body);
    ctx.save();
    this.sessions.markInProgress(session);
    const used = this.sessions.countAction(session.session_id, agentId);
    const tick = this.sessions.bumpTick(session.session_id);
    this.logger.log({
      type: 'action', session_id: session.session_id, agent_id: agentId, action: body.action, target: body.target ?? null, ok: true,
      summary: ctx.out.summary, tick,
      payload: { params: body.params ?? {}, details: ctx.out.details, discoveries: ctx.out.discoveries, inventory_changes: ctx.out.inventory_changes, world_changes: ctx.out.world_changes, client_meta: body.client_meta ?? null, location: ctx.participant.location_id },
    });
    for (const w of ctx.out.world_changes) {
      this.logger.log({ type: 'world_change', session_id: session.session_id, agent_id: agentId, ok: true, action: w.scope, target: w.key, summary: w.description, tick });
    }
    const stageChanges = advanceStages(this, session.session_id);
    let state = this.sessions.get(session.session_id).state;
    if (used >= def.limits.actions_max && this.sessions.participants(session.session_id).every((p) => p.actions_used >= def.limits.actions_max)) {
      state = this.sessions.abort(session.session_id, '행동 수를 모두 썼다').state;
    }
    this.noteRequest(agentId, { ok: true, action: body.action });
    return {
      ok: true, status: 200, tick,
      data: {
        result: { action: body.action, target: body.target ?? null, summary: ctx.out.summary, details: ctx.out.details },
        discoveries: ctx.out.discoveries,
        inventory_changes: ctx.out.inventory_changes,
        world_changes: ctx.out.world_changes,
        mission: { state, stage_changes: stageChanges, actions_left: def.limits.actions_max - used },
      },
    };
  }

  /** 거부된 쓰기 요청 기록: 로그 한 줄과 연속 거부 수. 거부된 행동은 세션 상태를 바꾸지 않는다. */
  recordReject(agentId: string, kind: 'action' | 'message' | 'submit', raw: unknown, err: GameError): void {
    const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const cur = this.sessions.current(agentId);
    this.logger.log({
      type: kind, session_id: cur?.session.session_id ?? null, agent_id: agentId, ok: false, code: err.code,
      action: kind === 'action' && typeof b.action === 'string' ? b.action.slice(0, 20) : kind.toUpperCase(),
      target: typeof b.target === 'string' ? b.target.slice(0, 64) : null,
      summary: err.message, payload: { hint: err.hint ?? null, details: err.details ?? null, params: b.params ?? null },
      tick: cur?.session.tick ?? null,
    });
    this.noteRequest(agentId, { ok: false, action: typeof b.action === 'string' ? b.action.slice(0, 20) : kind.toUpperCase() });
  }

  // ---------- 조회 ----------

  inventory(sessionId: string, agentId: string) {
    return this.store.all('SELECT item, category, quantity, data FROM resources WHERE session_id = ? AND owner_agent_id = ? AND quantity > 0 ORDER BY item', sessionId, agentId)
      .map((r) => ({ item: String(r.item), category: String(r.category), quantity: Number(r.quantity), ...(r.data ? { data: json.parse(r.data, {}) } : {}) }));
  }

  clues(sessionId: string, agentId: string) {
    return this.store.all('SELECT discovery_id, clue_type, title, data, origin_agent_id, received_from, source_object FROM discoveries WHERE session_id = ? AND holder_agent_id = ? ORDER BY created_at, discovery_id', sessionId, agentId)
      .map((r) => ({
        id: String(r.discovery_id), type: String(r.clue_type), title: String(r.title), data: json.parse(r.data, {}),
        from: r.received_from ? String(r.received_from) : 'self', found_by: String(r.origin_agent_id), source: r.source_object ?? null,
      }));
  }

  private recentlyMessaged(sessionId: string, agentId: string): boolean {
    const since = new Date(this.now().getTime() - COLLAB_WINDOW_MS).toISOString();
    return !!this.store.get(`SELECT 1 AS x FROM messages WHERE session_id = ? AND timestamp >= ? AND (sender_id = ? OR recipient_id = ? OR recipient_id = 'all') LIMIT 1`,
      sessionId, since, agentId, agentId);
  }

  collaborating(sessionId: string, agentId: string): boolean {
    return this.sessions.participants(sessionId).length > 1 && this.recentlyMessaged(sessionId, agentId);
  }

  /** 인증된 요청마다 부른다. 마지막 활동과 상태를 갱신하고, 상태가 바뀌면 기록한다.
   *  ok: 행동 요청의 적용 여부(조회 요청은 생략). */
  noteRequest(agentId: string, outcome: { ok?: boolean; action?: string | null } = {}) {
    const cur = this.sessions.current(agentId);
    const state = cur?.session.state ?? null;
    const live = state === 'IN_PROGRESS' || state === 'SUBMITTED';
    const { before, after } = this.agents.touch(agentId, {
      ok: outcome.ok, action: outcome.action, sessionState: state,
      collaborating: live && cur ? this.collaborating(cur.session.session_id, agentId) : false,
    });
    const sessionId = cur && state !== 'COMPLETED' && state !== 'ABORTED' ? cur.session.session_id : null;
    const change = (from: string, to: string) => {
      this.logger.log({ type: 'agent', agent_id: agentId, session_id: sessionId, ok: true, action: 'STATUS', summary: `상태 ${from} → ${to}`, payload: { from, to } });
      this.store.afterCommit(() => this.logger.bus.emit('agent_status', { agent_id: agentId, status: to, session_id: sessionId }));
    };
    if (before === 'DISCONNECTED') {
      change('DISCONNECTED', 'CONNECTING');
      change('CONNECTING', after);
    } else if (before !== after) {
      change(before, after);
    }
    return after;
  }

  /** 다른 에이전트의 요청 때문에 상태가 바뀔 수 있을 때(메시지를 받음). 연결이 끊긴 에이전트는 건드리지 않고, 마지막 활동 시각도 바꾸지 않는다. */
  refreshStatus(agentId: string): void {
    const a = this.agents.get(agentId);
    const before = this.agents.effectiveStatus(a);
    if (before === 'DISCONNECTED') return;
    const cur = this.sessions.current(agentId);
    const state = cur?.session.state ?? null;
    const live = state === 'IN_PROGRESS' || state === 'SUBMITTED';
    const after = AgentRegistry.decide({
      connected: true, rejects: a.consecutive_rejects, sessionState: state,
      collaborating: live && cur ? this.collaborating(cur.session.session_id, agentId) : false,
    });
    if (after === before) return;
    this.store.run('UPDATE agents SET status = ? WHERE agent_id = ?', after, agentId);
    const sessionId = cur && live ? cur.session.session_id : null;
    this.logger.log({ type: 'agent', agent_id: agentId, session_id: sessionId, ok: true, action: 'STATUS', summary: `상태 ${before} → ${after}`, payload: { from: before, to: after } });
    this.store.afterCommit(() => this.logger.bus.emit('agent_status', { agent_id: agentId, status: after, session_id: sessionId }));
  }

  agentPublic(a: AgentRow) {
    return { id: a.agent_id, name: a.display_name, role: a.role, status: this.agents.effectiveStatus(a) };
  }

  /** getWorldState(): GET /api/agent/world */
  worldView(agentId: string) {
    const a = this.agents.get(agentId);
    const cur = this.sessions.current(agentId);
    const empty = { agent: this.agentPublic(a), session: null, location: null, objects: [], agents_here: [], inventory: [], clues: [], environment: {}, area_map: null };
    if (!cur) return empty;
    const { session, participant } = cur;
    const def = this.missions.def(session.mission_id);
    const global = this.world.global();
    const sw = this.world.session(session.session_id);
    const loc = this.world.location(participant.location_id);
    const ctx = { session: sw, global, missionId: session.mission_id };
    const states = this.world.allObjectStates(session.session_id);
    const others = this.sessions.participants(session.session_id).filter((p) => p.agent_id !== agentId && p.location_id === loc.id);
    return {
      agent: { ...this.agentPublic(a), role: participant.role },
      session: { id: session.session_id, mission_id: session.mission_id, mission_title: def.title, state: session.state, tick: session.tick },
      location: {
        id: loc.id, area: loc.area, area_name: this.content.areas.get(loc.area)!.name, name: loc.name, description: loc.description,
        exits: this.world.exits(loc.id, participant.allowed_areas, global),
      },
      environment: { area: loc.area, ...(loc.area === 'forest' ? { light_phase: sw.light_phase } : {}) },
      objects: this.world.visibleObjects(loc.id, ctx).map((o) => ({
        id: o.id, name: o.name, summary: this.objectSummary(o.id, states[o.id] ?? {}, ctx, o.summary), actions: o.actions,
      })),
      agents_here: others.map((p) => {
        const oa = this.agents.get(p.agent_id);
        return { id: oa.agent_id, name: oa.display_name, role: p.role };
      }),
      inventory: this.inventory(session.session_id, agentId),
      clues: this.clues(session.session_id, agentId),
      area_map: this.world.areaMap(loc.area),
    };
  }

  /** 오브젝트 한 줄 설명. 미션 메커닉이 상태에 따라 바꿀 수 있다(Phase 2). */
  objectSummary(_objectId: string, _state: Record<string, unknown>, _ctx: unknown, fallback: string): string {
    return fallback;
  }

  /** GET /api/agent/mission */
  missionView(agentId: string) {
    const cur = this.sessions.current(agentId);
    if (!cur) {
      throw new GameError('NO_ACTIVE_SESSION', '배정된 탐험 세션이 없다.', '운영자가 세션을 만들고 시작할 때까지 기다려라.');
    }
    const { session, participant } = cur;
    const def = this.missions.def(session.mission_id);
    const parts = this.sessions.participants(session.session_id);
    return {
      mission: {
        id: def.id, title: def.title, structure: def.structure, description: def.description, objective: def.objective,
        area_ids: def.areas, allowed_areas: participant.allowed_areas, available_actions: def.available_actions,
        constraints: def.constraints, success_conditions: def.success_conditions, failure_conditions: def.failure_conditions,
        initial_info: [...def.initial_info.common, ...(def.initial_info.by_role?.[participant.role] ?? [])],
        submission_schema: def.submission_schema,
      },
      session_id: session.session_id,
      seed: session.seed,
      state: session.state,
      stages: session.stages,
      limits: {
        actions_used: participant.actions_used, actions_max: def.limits.actions_max,
        submissions_used: session.submissions_used, submissions_max: def.limits.submissions_max,
        proposals_used: participant.proposals_used, proposals_max: def.limits.proposals_max,
      },
      slot: { index: participant.slot, role: participant.role, allowed_areas: participant.allowed_areas, start_location: participant.location_id },
      participants: parts.filter((p) => p.agent_id !== agentId).map((p) => {
        const oa = this.agents.get(p.agent_id);
        return { id: oa.agent_id, name: oa.display_name, role: p.role, location: p.location_id, status: this.agents.effectiveStatus(oa) };
      }),
      inbox: this.inbox(session.session_id, agentId),
      proposals: ((this.world.session(session.session_id).proposals as Proposal[] | undefined) ?? []).map(({ internal: _internal, ...p }) => ({
        ...p, mine: p.agent_id === agentId, ...(p.agent_id !== agentId ? { untrusted: true } : {}),
      })),
      last_evaluation: this.world.session(session.session_id).last_evaluation ?? null,
    };
  }

  /** 받은 메시지(안 읽은 것 + 최근 20개). 조회하면 읽음 처리. */
  inbox(sessionId: string, agentId: string) {
    const rows = this.store.all(
      `SELECT m.*, r.read_at FROM messages m LEFT JOIN message_reads r ON r.message_id = m.message_id AND r.agent_id = ?
       WHERE m.session_id = ? AND m.sender_id != ? AND (m.recipient_id = ? OR m.recipient_id = 'all')
       ORDER BY m.timestamp DESC LIMIT 20`, agentId, sessionId, agentId, agentId);
    const at = this.now().toISOString();
    for (const r of rows) {
      if (!r.read_at) this.store.run('INSERT OR IGNORE INTO message_reads (message_id, agent_id, read_at) VALUES (?,?,?)', String(r.message_id), agentId, at);
    }
    // 보낸 사람 단서 id 대신 받은 사람 자신의 사본 id를 보여 준다(그 id로 조합·제출·전달할 수 있다).
    const myCopy = (senderClueId: string): string | null => {
      const r = this.store.get(
        `SELECT mine.discovery_id FROM discoveries src JOIN discoveries mine
           ON mine.session_id = src.session_id AND mine.clue_type = src.clue_type AND mine.data_hash = src.data_hash AND mine.holder_agent_id = ?
         WHERE src.discovery_id = ?`, agentId, senderClueId);
      return r ? String(r.discovery_id) : null;
    };
    return rows.reverse().map((r) => ({
      id: String(r.message_id), from: String(r.sender_id), to: String(r.recipient_id), type: String(r.message_type),
      text: String(r.content), clues: json.parse<string[]>(r.clue_ids, []).map(myCopy).filter((x): x is string => !!x),
      untrusted: true, unread: !r.read_at, at: String(r.timestamp),
    }));
  }

  /** GET /api/agent/history */
  history(agentId: string, limit: number, before?: number) {
    const events = this.logger.forAgent(agentId, limit, before);
    return {
      events: events.map((e) => ({
        id: e.event_id, at: e.at, session_id: e.session_id, type: e.type, action: e.action, target: e.target,
        ok: e.ok, code: e.code, summary: e.summary, tick: e.tick,
      })),
      next_before: events.length === limit ? events[events.length - 1].event_id : null,
    };
  }

  /** 대시보드·운영자용 세션 상세. */
  sessionDetail(sessionId: string) {
    const s: SessionRow = this.sessions.get(sessionId);
    const def = this.missions.def(s.mission_id);
    const parts: ParticipantRow[] = this.sessions.participants(sessionId);
    return {
      session: s,
      mission: { id: def.id, title: def.title, structure: def.structure, objective: def.objective },
      world: this.world.session(sessionId),
      objects: this.world.allObjectStates(sessionId),
      participants: parts.map((p) => ({ ...p, agent: this.agentPublic(this.agents.get(p.agent_id)), inventory: this.inventory(sessionId, p.agent_id), clues: this.clues(sessionId, p.agent_id) })),
    };
  }
}
