// I. Event Logger: 모든 주요 행동과 상태 변화를 기록하고, 커밋 뒤 구독자(실시간 채널)에 보낸다.
import { EventEmitter } from 'node:events';
import { json, type Store } from '../data/store.ts';

export interface LogInput {
  session_id?: string | null;
  agent_id?: string | null;
  type: 'auth' | 'action' | 'message' | 'submit' | 'stage' | 'world_change' | 'session' | 'operator' | 'error' | 'agent';
  action?: string | null;
  target?: string | null;
  ok: boolean;
  code?: string | null;
  summary: string;
  payload?: Record<string, unknown>;
  tick?: number | null;
}

export interface LogEvent extends Omit<LogInput, 'payload'> {
  event_id: number;
  at: string;
  payload: Record<string, unknown>;
}

export class EventLogger {
  readonly bus = new EventEmitter();

  constructor(private store: Store, private now: () => Date) {
    this.bus.setMaxListeners(100);
  }

  log(e: LogInput): LogEvent {
    const at = this.now().toISOString();
    const payload = e.payload ?? {};
    const r = this.store.run(
      `INSERT INTO event_logs (at, session_id, agent_id, type, action, target, ok, code, summary, payload, tick)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      at, e.session_id ?? null, e.agent_id ?? null, e.type, e.action ?? null, e.target ?? null,
      e.ok ? 1 : 0, e.code ?? null, e.summary.slice(0, 500), json.str(payload), e.tick ?? null,
    );
    const ev: LogEvent = { ...e, payload, event_id: r.lastInsertRowid, at };
    this.store.afterCommit(() => this.bus.emit('event', ev));
    return ev;
  }

  static fromRow(r: Record<string, unknown>): LogEvent {
    return {
      event_id: Number(r.event_id),
      at: String(r.at),
      session_id: (r.session_id as string) ?? null,
      agent_id: (r.agent_id as string) ?? null,
      type: r.type as LogEvent['type'],
      action: (r.action as string) ?? null,
      target: (r.target as string) ?? null,
      ok: r.ok === 1,
      code: (r.code as string) ?? null,
      summary: String(r.summary),
      payload: json.parse(r.payload, {}),
      tick: r.tick == null ? null : Number(r.tick),
    };
  }

  forAgent(agentId: string, limit: number, before?: number): LogEvent[] {
    const rows = before
      ? this.store.all('SELECT * FROM event_logs WHERE agent_id = ? AND event_id < ? ORDER BY event_id DESC LIMIT ?', agentId, before, limit)
      : this.store.all('SELECT * FROM event_logs WHERE agent_id = ? ORDER BY event_id DESC LIMIT ?', agentId, limit);
    return rows.map(EventLogger.fromRow);
  }

  forSession(sessionId: string, after = 0, limit = 200): LogEvent[] {
    return this.store
      .all('SELECT * FROM event_logs WHERE session_id = ? AND event_id > ? ORDER BY event_id ASC LIMIT ?', sessionId, after, limit)
      .map(EventLogger.fromRow);
  }

  recent(limit = 50, types?: string[]): LogEvent[] {
    const rows = types?.length
      ? this.store.all(`SELECT * FROM event_logs WHERE type IN (${types.map(() => '?').join(',')}) ORDER BY event_id DESC LIMIT ?`, ...types, limit)
      : this.store.all('SELECT * FROM event_logs ORDER BY event_id DESC LIMIT ?', limit);
    return rows.map(EventLogger.fromRow);
  }
}
