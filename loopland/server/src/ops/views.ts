// 대시보드용 읽기 모델(Operator API Phase 5): 개요, 콘텐츠, 세션 로그, 기록, 갤러리, 관찰 지표.
// 화면이 여러 테이블을 직접 엮지 않도록 여기서 한 번에 모아 준다. 쓰기는 메모와 전역 초기화만.
import { GameError } from '../../../shared/errors.ts';
import { ACTIONS } from '../../../shared/types.ts';
import { json } from '../data/store.ts';
import type { Game } from '../game.ts';
import { EventLogger, type LogEvent } from '../log/events.ts';

const OPEN = ['ACCEPTED', 'IN_PROGRESS', 'SUBMITTED'];
const ENDED = ['COMPLETED', 'ABORTED'];
/** 잘못된 요청으로 세는 거부. 제출 판정 실패는 요청 자체는 올바르므로 뺀다. */

export interface EventQuery {
  after?: number;
  before?: number;
  limit: number;
  agent?: string;
  action?: string;
  type?: string;
  ok?: boolean;
  target?: string;
}

export class OpsViews {
  constructor(private game: Game) {}

  private get store() { return this.game.store; }

  private name(agentId: string | null | undefined): string | null {
    if (!agentId) return null;
    const r = this.store.get<{ display_name: string }>('SELECT display_name FROM agents WHERE agent_id = ?', agentId);
    return r ? r.display_name : null;
  }

  private participantsOf(sessionId: string) {
    return this.game.sessions.participants(sessionId).map((p) => {
      const a = this.game.agents.get(p.agent_id);
      return { agent_id: p.agent_id, name: a.display_name, provider: a.provider, slot: p.slot, role: p.role, location: p.location_id, actions_used: p.actions_used, status: this.game.agents.effectiveStatus(a) };
    });
  }

  private stageCount(stages: { status: string }[]) {
    return { done: stages.filter((s) => s.status === 'done').length, total: stages.length };
  }

  /** 서버가 도는 곳의 오늘 0시(ISO). */
  private todayStart(): string {
    const d = this.game.now();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
  }

  /** 최근 발견: 단서 최초 발견(받은 사본 제외), 결과물, 세계 변화. */
  private recentDiscoveries(limit: number) {
    const clues = this.store.all(
      `SELECT discovery_id, session_id, holder_agent_id, clue_type, title, created_at FROM discoveries WHERE received_from IS NULL ORDER BY created_at DESC LIMIT ?`, limit)
      .map((r) => ({ kind: 'clue', id: String(r.discovery_id), session_id: String(r.session_id), agent_id: String(r.holder_agent_id), title: String(r.title), detail: String(r.clue_type), at: String(r.created_at) }));
    const arts = this.store.all(`SELECT artifact_id, session_id, kind, title, creator_ids, created_at FROM artifacts ORDER BY created_at DESC LIMIT ?`, limit)
      .map((r) => ({ kind: 'artifact', id: String(r.artifact_id), session_id: String(r.session_id), agent_id: json.parse<string[]>(r.creator_ids, [])[0] ?? null, title: String(r.title), detail: String(r.kind), at: String(r.created_at) }));
    const changes = this.store.all(`SELECT event_id, session_id, agent_id, action, target, summary, at FROM event_logs WHERE type = 'world_change' ORDER BY event_id DESC LIMIT ?`, limit)
      .map((r) => ({ kind: 'world_change', id: `ev_${r.event_id}`, session_id: (r.session_id as string) ?? null, agent_id: (r.agent_id as string) ?? null, title: String(r.summary), detail: `${r.action}:${r.target}`, at: String(r.at) }));
    return [...clues, ...arts, ...changes].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  }

  // ---------- 화면 A ----------
  overview() {
    const agents = this.game.agents.list();
    const connected = agents.filter((a) => a.enabled === 1 && this.game.agents.effectiveStatus(a) !== 'DISCONNECTED').length;
    const count = (states: string[]) => Number(this.store.get(`SELECT COUNT(*) AS n FROM sessions WHERE state IN (${states.map(() => '?').join(',')})`, ...states)!.n);
    const since = this.todayStart();
    const n = (sql: string) => Number(this.store.get(sql, since)!.n);
    const today = n('SELECT COUNT(*) AS n FROM discoveries WHERE received_from IS NULL AND created_at >= ?')
      + n('SELECT COUNT(*) AS n FROM artifacts WHERE created_at >= ?')
      + n("SELECT COUNT(*) AS n FROM event_logs WHERE type = 'world_change' AND at >= ?");
    const open = this.game.sessions.list(200).filter((s) => !ENDED.includes(s.state));
    const g = this.game.world.global();
    return {
      stats: { active_sessions: count(OPEN), connected_agents: connected, completed_missions: count(['COMPLETED']), discoveries_today: today },
      sessions: open.map((s) => ({
        session_id: s.session_id, mission_id: s.mission_id, mission_title: this.game.missions.def(s.mission_id).title, seed: s.seed, state: s.state,
        stages: this.stageCount(s.stages), participants: this.participantsOf(s.session_id), created_at: s.created_at, started_at: s.started_at,
      })),
      recent: this.recentDiscoveries(10).slice(0, 10).map((d) => ({ ...d, agent_name: this.name(d.agent_id) })),
      missions: this.game.missions.list().map((m) => ({
        id: m.id, title: m.title, structure: m.structure, description: m.description, areas: m.areas, enabled: m.enabled,
        players: Object.keys(m.slot_configs ?? {}).map(Number).sort(), limits: m.limits,
      })),
      chronicle: g.chronicle,
      flags: g.flags,
    };
  }

  // ---------- 화면 B·F: 콘텐츠 정의 ----------
  content() {
    const c = this.game.content;
    return {
      hash: c.hash,
      areas: [...c.areas.values()],
      locations: [...c.locations.values()],
      routes: c.routes,
      objects: [...c.objects.values()].map((o) => ({ ...o, area: c.locations.get(o.location)?.area ?? null })),
      items: [...c.items.values()],
      recipes: c.recipes,
      clues: [...c.clues.values()],
    };
  }

  // ---------- 세션 로그 ----------
  events(sessionId: string, q: EventQuery) {
    this.game.sessions.get(sessionId);
    const where: string[] = ['session_id = ?'];
    const args: (string | number)[] = [sessionId];
    if (q.agent) { where.push('agent_id = ?'); args.push(q.agent); }
    if (q.action) { where.push('action = ?'); args.push(q.action); }
    if (q.type) { where.push('type = ?'); args.push(q.type); }
    if (q.target) { where.push('target = ?'); args.push(q.target); }
    if (q.ok !== undefined) { where.push('ok = ?'); args.push(q.ok ? 1 : 0); }
    let rows;
    if (q.after !== undefined) {
      rows = this.store.all(`SELECT * FROM event_logs WHERE ${where.join(' AND ')} AND event_id > ? ORDER BY event_id ASC LIMIT ?`, ...args, q.after, q.limit + 1);
    } else {
      const b = q.before !== undefined ? ' AND event_id < ?' : '';
      rows = this.store.all(`SELECT * FROM event_logs WHERE ${where.join(' AND ')}${b} ORDER BY event_id DESC LIMIT ?`, ...args, ...(q.before !== undefined ? [q.before] : []), q.limit + 1);
    }
    const more = rows.length > q.limit;
    const events = rows.slice(0, q.limit).map(EventLogger.fromRow);
    if (q.after === undefined) events.reverse();
    return { events: events.map((e) => ({ ...e, agent_name: this.name(e.agent_id) })), more, direction: q.after !== undefined ? 'after' : 'before' };
  }

  /** 세션 상세에 덧붙이는 것: 결과물, 단서 최초 발견, 참가자 이름. */
  sessionExtras(sessionId: string) {
    const discoveries = this.store.all(
      'SELECT discovery_id, holder_agent_id, clue_type, title, source_object, created_at FROM discoveries WHERE session_id = ? AND received_from IS NULL ORDER BY created_at, discovery_id', sessionId)
      .map((r) => ({ id: String(r.discovery_id), agent_id: String(r.holder_agent_id), agent_name: this.name(String(r.holder_agent_id)), type: String(r.clue_type), title: String(r.title), source: (r.source_object as string) ?? null, at: String(r.created_at) }));
    return { artifacts: this.artifacts({ sessionId }), discoveries };
  }

  // ---------- 화면 D ----------
  archive() {
    const rows = this.store.all(`SELECT session_id FROM sessions WHERE state IN ('COMPLETED','ABORTED') ORDER BY COALESCE(ended_at, created_at) DESC LIMIT 500`);
    return {
      sessions: rows.map((r) => {
        const s = this.game.sessions.get(String(r.session_id));
        const sw = this.game.world.session(s.session_id);
        const ev = this.store.get<{ ok: number; bad: number }>(
          `SELECT SUM(CASE WHEN type = 'action' AND ok = 1 THEN 1 ELSE 0 END) AS ok, SUM(CASE WHEN type IN ('action','message','submit') AND ok = 0 AND COALESCE(code,'') != 'SUBMISSION_REJECTED' THEN 1 ELSE 0 END) AS bad
           FROM event_logs WHERE session_id = ?`, s.session_id)!;
        const last = sw.last_evaluation as { passed?: boolean } | undefined;
        return {
          session_id: s.session_id, mission_id: s.mission_id, mission_title: this.game.missions.def(s.mission_id).title, seed: s.seed, state: s.state,
          abort_reason: s.abort_reason, created_at: s.created_at, started_at: s.started_at, ended_at: s.ended_at,
          participants: this.participantsOf(s.session_id), stages: this.stageCount(s.stages), submissions_used: s.submissions_used,
          passed: last?.passed ?? null, actions: Number(ev.ok ?? 0), rejected: Number(ev.bad ?? 0),
          artifacts: Number(this.store.get('SELECT COUNT(*) AS n FROM artifacts WHERE session_id = ?', s.session_id)!.n),
        };
      }),
    };
  }

  // ---------- 화면 E ----------
  artifacts(f: { sessionId?: string; kind?: string } = {}) {
    const where: string[] = [];
    const args: string[] = [];
    if (f.sessionId) { where.push('a.session_id = ?'); args.push(f.sessionId); }
    if (f.kind) { where.push('a.kind = ?'); args.push(f.kind); }
    const rows = this.store.all(
      `SELECT a.*, s.mission_id, s.seed FROM artifacts a JOIN sessions s ON s.session_id = a.session_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.created_at DESC, a.artifact_id LIMIT 500`, ...args);
    return rows.map((r) => {
      const evaluation = json.parse<{ passed?: boolean } | null>(r.evaluation, null);
      const creators = json.parse<string[]>(r.creator_ids, []);
      return {
        artifact_id: String(r.artifact_id), session_id: String(r.session_id), mission_id: String(r.mission_id),
        mission_title: this.game.missions.def(String(r.mission_id)).title, seed: Number(r.seed),
        kind: String(r.kind), title: String(r.title), content: json.parse(r.content, {}),
        evaluation, passed: evaluation ? evaluation.passed === true : null,
        creators: creators.map((id) => ({ agent_id: id, name: this.name(id) })),
        operator_note: (r.operator_note as string) ?? '', created_at: String(r.created_at),
      };
    });
  }

  setNote(artifactId: string, note: string) {
    const r = this.store.get('SELECT artifact_id, title FROM artifacts WHERE artifact_id = ?', artifactId);
    if (!r) throw new GameError('NOT_FOUND', `없는 결과물: ${artifactId}`, 'GET /api/ops/gallery에서 artifact_id를 확인하라.');
    this.store.run('UPDATE artifacts SET operator_note = ? WHERE artifact_id = ?', note, artifactId);
    return this.artifacts().find((a) => a.artifact_id === artifactId)!;
  }

  // ---------- 화면 F: 전역 초기화 ----------
  resetWorld() {
    const open = this.store.all<{ session_id: string; state: string }>(`SELECT session_id, state FROM sessions WHERE state IN (${OPEN.map(() => '?').join(',')})`, ...OPEN);
    if (open.length) {
      throw new GameError('SESSION_STATE', `진행 중인 세션 ${open.length}개가 있어 세계를 초기화할 수 없다.`,
        '진행 중인 세션을 끝내거나 중단한 뒤 다시 하라. 진행 중에 통로가 닫히면 그 세션의 조건이 바뀐다.', { sessions: open.map((s) => s.session_id) });
    }
    const before = this.game.world.global();
    const g = this.game.world.resetGlobal();
    return { before, global: g };
  }

  // ---------- 9-5 관찰 지표 ----------
  metrics(sessionId?: string) {
    const ids = sessionId
      ? [this.game.sessions.get(sessionId).session_id]
      : this.store.all('SELECT session_id FROM sessions ORDER BY created_at DESC LIMIT 500').map((r) => String(r.session_id));
    const sessions = ids.map((id) => this.sessionMetrics(id));
    const ended = sessions.filter((s) => ENDED.includes(s.state));
    const multi = ended.filter((s) => s.participants > 1);
    const rate = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 1000 : null);
    const sum = (f: (s: (typeof sessions)[number]) => number) => sessions.reduce((n, s) => n + f(s), 0);
    return {
      sessions,
      totals: {
        sessions: sessions.length, ended: ended.length,
        completed: ended.filter((s) => s.completed).length, completion_rate: rate(ended.filter((s) => s.completed).length, ended.length),
        multi_agent_ended: multi.length, multi_agent_completed: multi.filter((s) => s.completed).length,
        requests: sum((s) => s.requests.total), rejected: sum((s) => s.requests.rejected), reject_rate: rate(sum((s) => s.requests.rejected), sum((s) => s.requests.total)),
        messages: sum((s) => s.sharing.messages), clues_shared: sum((s) => s.sharing.clues_shared),
        artifacts: sum((s) => s.artifacts.total), artifacts_passed: sum((s) => s.artifacts.passed),
      },
    };
  }

  private sessionMetrics(sessionId: string) {
    const s = this.game.sessions.get(sessionId);
    const def = this.game.missions.def(s.mission_id);
    const parts = this.game.sessions.participants(sessionId);
    const evs = this.store.all(`SELECT * FROM event_logs WHERE session_id = ? AND type IN ('action','message','submit') ORDER BY event_id`, sessionId).map(EventLogger.fromRow);
    const invalid = (e: LogEvent) => !e.ok && e.code !== 'SUBMISSION_REJECTED';
    // 방문한 장소: 자리 시작 장소 + 받아들여진 행동 뒤 위치
    const slots = this.game.missions.slots(def, parts.length, parts.map((p) => p.role));
    const visitedBy = new Map<string, Set<string>>(parts.map((p) => [p.agent_id, new Set([slots[p.slot - 1]?.start_location ?? def.start_location])]));
    for (const e of evs) {
      const loc = e.payload.location;
      if (e.type === 'action' && e.ok && e.agent_id && typeof loc === 'string') visitedBy.get(e.agent_id)?.add(loc);
    }
    const all = new Set<string>();
    for (const v of visitedBy.values()) for (const l of v) all.add(l);
    const missionLocs = def.areas.flatMap((a) => this.game.content.locationsIn(a).map((l) => l.id));
    const visited = missionLocs.filter((l) => all.has(l));
    const kinds = (list: LogEvent[]) => {
      const d: Record<string, number> = {};
      for (const e of list) if (e.type === 'action' && e.ok && e.action) d[e.action] = (d[e.action] ?? 0) + 1;
      return d;
    };
    const dist = kinds(evs);
    const msgs = evs.filter((e) => e.type === 'message' && e.ok);
    const cluesShared = msgs.reduce((n, e) => n + (Array.isArray(e.payload.clues) ? e.payload.clues.length : 0), 0);
    const arts = this.store.all('SELECT evaluation FROM artifacts WHERE session_id = ?', sessionId).map((r) => json.parse<{ passed?: boolean } | null>(r.evaluation, null));
    const rate = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 1000 : null);
    const rejected = evs.filter(invalid).length;
    return {
      session_id: sessionId, mission_id: s.mission_id, seed: s.seed, state: s.state, completed: s.state === 'COMPLETED', participants: parts.length,
      requests: { total: evs.length, rejected, reject_rate: rate(rejected, evs.length) },
      actions: { accepted: Object.values(dist).reduce((n, x) => n + x, 0), kinds_used: Object.keys(dist).length, kinds_available: def.available_actions.length, distribution: Object.fromEntries(ACTIONS.filter((a) => dist[a]).map((a) => [a, dist[a]])) },
      exploration: { locations: missionLocs.length, visited: visited.length, unvisited_ratio: rate(missionLocs.length - visited.length, missionLocs.length), unvisited: missionLocs.filter((l) => !all.has(l)) },
      sharing: { messages: msgs.length, clues_shared: cluesShared, per_agent: rate(msgs.length, parts.length) },
      collaboration: { multi_agent: parts.length > 1, completed: parts.length > 1 && s.state === 'COMPLETED' },
      artifacts: { total: arts.length, passed: arts.filter((a) => a?.passed === true).length, validity: rate(arts.filter((a) => a?.passed === true).length, arts.length) },
      submissions: { used: s.submissions_used, max: def.limits.submissions_max },
      agents: parts.map((p) => {
        const mine = evs.filter((e) => e.agent_id === p.agent_id);
        const a = this.game.agents.get(p.agent_id);
        const bad = mine.filter(invalid).length;
        return {
          agent_id: p.agent_id, name: a.display_name, provider: a.provider, role: p.role,
          accepted_actions: mine.filter((e) => e.type === 'action' && e.ok).length, kinds_used: Object.keys(kinds(mine)).length,
          rejected: bad, reject_rate: rate(bad, mine.length), messages: mine.filter((e) => e.type === 'message' && e.ok).length,
          locations_visited: visitedBy.get(p.agent_id)?.size ?? 0,
        };
      }),
    };
  }
}
