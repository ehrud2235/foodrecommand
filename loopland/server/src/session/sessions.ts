// C. Session Manager: 세션 생성·시작·중단, 참가 자리, 현재 세션 찾기.
import type { MissionState, Role } from '../../../shared/types.ts';
import { GameError } from '../../../shared/errors.ts';
import { randomSeed } from '../../../shared/rng.ts';
import { json, newId, type Store } from '../data/store.ts';
import type { EventLogger } from '../log/events.ts';
import type { WorldEngine } from '../world/world.ts';
import { canTransition, type MissionCatalog, type StageStatus } from '../mission/missions.ts';
import { setupFor } from '../mission/mechanics/index.ts';
import type { AgentRegistry } from './agents.ts';

export interface SessionRow {
  session_id: string;
  mission_id: string;
  seed: number;
  state: MissionState;
  variant: Record<string, unknown>;
  stages: StageStatus[];
  tick: number;
  submissions_used: number;
  abort_reason: string | null;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
}

export interface ParticipantRow {
  session_id: string;
  agent_id: string;
  slot: number;
  role: Role;
  allowed_areas: string[];
  location_id: string;
  actions_used: number;
  proposals_used: number;
  active: number;
  joined_at: string;
  left_at: string | null;
}

const OPEN_STATES: MissionState[] = ['ACCEPTED', 'IN_PROGRESS', 'SUBMITTED'];

export class SessionManager {
  constructor(
    private store: Store,
    private world: WorldEngine,
    private missions: MissionCatalog,
    private agents: AgentRegistry,
    private logger: EventLogger,
    private now: () => Date,
  ) {}

  private row(r: Record<string, unknown>): SessionRow {
    return {
      ...(r as unknown as SessionRow),
      seed: Number(r.seed),
      tick: Number(r.tick),
      submissions_used: Number(r.submissions_used),
      variant: json.parse(r.variant, {}),
      stages: json.parse(r.stages, []),
    };
  }

  private prow(r: Record<string, unknown>): ParticipantRow {
    return { ...(r as unknown as ParticipantRow), allowed_areas: json.parse(r.allowed_areas, []) };
  }

  get(sessionId: string): SessionRow {
    const r = this.store.get('SELECT * FROM sessions WHERE session_id = ?', sessionId);
    if (!r) throw new GameError('SESSION_NOT_FOUND', `없는 세션: ${sessionId}`);
    return this.row(r);
  }

  list(limit = 100): SessionRow[] {
    return this.store.all('SELECT * FROM sessions ORDER BY created_at DESC LIMIT ?', limit).map((r) => this.row(r));
  }

  participants(sessionId: string): ParticipantRow[] {
    return this.store.all('SELECT * FROM session_participants WHERE session_id = ? ORDER BY slot', sessionId).map((r) => this.prow(r));
  }

  participant(sessionId: string, agentId: string): ParticipantRow {
    const r = this.store.get('SELECT * FROM session_participants WHERE session_id = ? AND agent_id = ?', sessionId, agentId);
    if (!r) throw new GameError('RECIPIENT_NOT_IN_SESSION', '이 세션의 참가자가 아니다.');
    return this.prow(r);
  }

  /** 에이전트의 현재 세션. 시작 전(AVAILABLE) 세션은 보이지 않는다. 없으면 가장 최근에 끝난 세션. */
  current(agentId: string): { session: SessionRow; participant: ParticipantRow } | null {
    const active = this.store.get(
      `SELECT p.* FROM session_participants p JOIN sessions s ON s.session_id = p.session_id
       WHERE p.agent_id = ? AND p.active = 1 AND s.state IN ('ACCEPTED','IN_PROGRESS','SUBMITTED')`, agentId);
    const r = active ?? this.store.get(
      `SELECT p.* FROM session_participants p JOIN sessions s ON s.session_id = p.session_id
       WHERE p.agent_id = ? AND s.state IN ('COMPLETED','ABORTED') ORDER BY s.ended_at DESC LIMIT 1`, agentId);
    if (!r) return null;
    const participant = this.prow(r);
    return { session: this.get(participant.session_id), participant };
  }

  /** 행동할 수 있는 세션이 있어야 한다. */
  requireOpen(agentId: string): { session: SessionRow; participant: ParticipantRow } {
    const cur = this.current(agentId);
    if (!cur) {
      throw new GameError('NO_ACTIVE_SESSION', '배정된 탐험 세션이 없다.', '운영자가 세션을 만들고 시작할 때까지 기다려라. GET /api/agent/mission으로 확인할 수 있다.');
    }
    if (!OPEN_STATES.includes(cur.session.state)) {
      throw new GameError('SESSION_CLOSED', `세션이 이미 ${cur.session.state === 'COMPLETED' ? '완료' : '중단'}됐다.`,
        'GET /api/agent/history로 지난 기록을 볼 수 있다.', { session_id: cur.session.session_id, state: cur.session.state });
    }
    return cur;
  }

  create(input: { mission_id: string; seed?: number; participants: { agent_id: string; role?: Role }[] }): SessionRow {
    return this.store.tx(() => {
      const def = this.missions.def(input.mission_id);
      if (!def.enabled) throw new GameError('CONDITION_NOT_MET', `미션 ${def.id}는 비활성 상태다.`);
      const n = input.participants.length;
      if (n < def.min_agents || n > def.max_agents) {
        throw new GameError('CONDITION_NOT_MET', `${def.title}는 ${def.min_agents}~${def.max_agents}명이 참가한다. (지금 ${n}명)`);
      }
      const ids = input.participants.map((p) => p.agent_id);
      if (new Set(ids).size !== ids.length) throw new GameError('INVALID_REQUEST', '같은 에이전트를 두 번 넣을 수 없다.');
      for (const id of ids) {
        const a = this.agents.get(id);
        if (a.enabled !== 1) throw new GameError('CONDITION_NOT_MET', `${a.display_name}는 비활성 상태다.`);
        const busy = this.store.get('SELECT session_id FROM session_participants WHERE agent_id = ? AND active = 1', id);
        if (busy) throw new GameError('AGENT_BUSY', `${a.display_name}는 이미 세션 ${busy.session_id}에 있다.`, undefined, { agent_id: id, session_id: busy.session_id });
      }
      const seed = input.seed ?? randomSeed();
      const global = this.world.global();
      const setup = setupFor(def, seed, global.flags);
      const sessionId = newId('ses', 4);
      const at = this.now().toISOString();
      this.store.run(`INSERT INTO sessions (session_id, mission_id, seed, state, variant, stages, created_at) VALUES (?,?,?,?,?,?,?)`,
        sessionId, def.id, seed, 'AVAILABLE', json.str(setup.variant), json.str(this.missions.initialStages(def)), at);
      const slots = this.missions.slots(def, n, input.participants.map((p) => p.role));
      input.participants.forEach((p, i) => {
        const s = slots[i];
        this.store.run(`INSERT INTO session_participants (session_id, agent_id, slot, role, allowed_areas, location_id, joined_at) VALUES (?,?,?,?,?,?,?)`,
          sessionId, p.agent_id, s.slot, s.role, json.str(s.allowed_areas), s.start_location, at);
      });
      this.world.initSession(sessionId, def.areas, setup.light_phase, setup.world);
      for (const [objectId, state] of Object.entries(setup.objects)) {
        const cur = this.world.objectState(sessionId, objectId) ?? {};
        this.world.saveObjectState(sessionId, objectId, { ...cur, ...state });
      }
      // 시작 키트: 참가자마다 같은 묶음(자원은 주고받지 못하므로 나누어 주지 않는다, D-13)
      for (const p of input.participants) {
        for (const k of setup.inventory ?? []) this.world.giveStart(sessionId, p.agent_id, k.item, k.quantity);
      }
      this.logger.log({ type: 'session', session_id: sessionId, ok: true, action: 'CREATE', summary: `세션 생성: ${def.title} (시드 ${seed}, ${n}명)`, payload: { mission_id: def.id, seed, participants: ids } });
      return this.get(sessionId);
    });
  }

  private move(s: SessionRow, to: MissionState, extra: Partial<Pick<SessionRow, 'abort_reason' | 'started_at' | 'ended_at'>> = {}): void {
    if (!canTransition(s.state, to)) {
      throw new GameError('SESSION_STATE', `세션 상태를 ${s.state}에서 ${to}로 바꿀 수 없다.`, undefined, { from: s.state, to });
    }
    this.store.run('UPDATE sessions SET state = ?, abort_reason = COALESCE(?, abort_reason), started_at = COALESCE(?, started_at), ended_at = COALESCE(?, ended_at) WHERE session_id = ?',
      to, extra.abort_reason ?? null, extra.started_at ?? null, extra.ended_at ?? null, s.session_id);
  }

  /** joinSession(): 운영자가 배정한 참가자를 세션에 들여보낸다(ACCEPTED). */
  start(sessionId: string): SessionRow {
    return this.store.tx(() => {
      const s = this.get(sessionId);
      this.move(s, 'ACCEPTED', { started_at: this.now().toISOString() });
      for (const p of this.participants(sessionId)) {
        this.store.run('UPDATE agents SET session_id = ?, role = ? WHERE agent_id = ?', sessionId, p.role, p.agent_id);
      }
      this.logger.log({ type: 'session', session_id: sessionId, ok: true, action: 'START', summary: '세션 시작: 참가자에게 미션이 전달됐다' });
      return this.get(sessionId);
    });
  }

  /** 행동이 처음 적용될 때 ACCEPTED → IN_PROGRESS. */
  markInProgress(s: SessionRow): void {
    if (s.state === 'ACCEPTED') {
      this.move(s, 'IN_PROGRESS');
      this.logger.log({ type: 'session', session_id: s.session_id, ok: true, action: 'IN_PROGRESS', summary: '첫 행동: 탐험 진행 중' });
    }
  }

  private release(sessionId: string): void {
    const at = this.now().toISOString();
    for (const p of this.participants(sessionId)) {
      this.store.run('UPDATE session_participants SET active = 0, left_at = COALESCE(left_at, ?) WHERE session_id = ? AND agent_id = ?', at, sessionId, p.agent_id);
      this.store.run('UPDATE agents SET session_id = NULL, role = NULL WHERE agent_id = ? AND session_id = ?', p.agent_id, sessionId);
    }
  }

  abort(sessionId: string, reason: string): SessionRow {
    return this.store.tx(() => {
      const s = this.get(sessionId);
      this.move(s, 'ABORTED', { abort_reason: reason, ended_at: this.now().toISOString() });
      this.release(sessionId);
      this.logger.log({ type: 'session', session_id: sessionId, ok: true, action: 'ABORT', summary: `세션 중단: ${reason}` });
      return this.get(sessionId);
    });
  }

  complete(sessionId: string): SessionRow {
    const s = this.get(sessionId);
    this.move(s, 'COMPLETED', { ended_at: this.now().toISOString() });
    this.release(sessionId);
    this.logger.log({ type: 'session', session_id: sessionId, ok: true, action: 'COMPLETE', summary: '세션 완료' });
    return this.get(sessionId);
  }

  setState(s: SessionRow, to: MissionState): void {
    this.move(s, to);
  }

  saveStages(sessionId: string, stages: StageStatus[]): void {
    this.store.run('UPDATE sessions SET stages = ? WHERE session_id = ?', json.str(stages), sessionId);
  }

  bumpTick(sessionId: string): number {
    this.store.run('UPDATE sessions SET tick = tick + 1 WHERE session_id = ?', sessionId);
    return this.get(sessionId).tick;
  }

  setLocation(sessionId: string, agentId: string, locationId: string): void {
    this.store.run('UPDATE session_participants SET location_id = ? WHERE session_id = ? AND agent_id = ?', locationId, sessionId, agentId);
  }

  countAction(sessionId: string, agentId: string): number {
    this.store.run('UPDATE session_participants SET actions_used = actions_used + 1 WHERE session_id = ? AND agent_id = ?', sessionId, agentId);
    return this.participant(sessionId, agentId).actions_used;
  }
}
