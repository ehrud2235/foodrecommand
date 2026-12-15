// H. Data Management: SQLite 연결, 스키마, 트랜잭션.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS agents (
  agent_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL DEFAULT 'external',
  capability TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT,
  session_id TEXT,
  status TEXT NOT NULL DEFAULT 'DISCONNECTED',
  enabled INTEGER NOT NULL DEFAULT 1,
  last_active_at TEXT,
  last_action TEXT,
  consecutive_rejects INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS missions (
  mission_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  objective TEXT NOT NULL,
  prerequisites TEXT NOT NULL,
  available_actions TEXT NOT NULL,
  resource_rules TEXT NOT NULL,
  completion_conditions TEXT NOT NULL,
  failure_conditions TEXT NOT NULL,
  limits TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  overrides TEXT NOT NULL DEFAULT '{}',
  content_version TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY,
  mission_id TEXT NOT NULL REFERENCES missions(mission_id),
  seed INTEGER NOT NULL,
  state TEXT NOT NULL,
  variant TEXT NOT NULL DEFAULT '{}',
  stages TEXT NOT NULL DEFAULT '[]',
  tick INTEGER NOT NULL DEFAULT 0,
  submissions_used INTEGER NOT NULL DEFAULT 0,
  abort_reason TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  ended_at TEXT
);
CREATE TABLE IF NOT EXISTS session_participants (
  session_id TEXT NOT NULL REFERENCES sessions(session_id),
  agent_id TEXT NOT NULL REFERENCES agents(agent_id),
  slot INTEGER NOT NULL,
  role TEXT NOT NULL,
  allowed_areas TEXT NOT NULL,
  location_id TEXT NOT NULL,
  actions_used INTEGER NOT NULL DEFAULT 0,
  proposals_used INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  joined_at TEXT NOT NULL,
  left_at TEXT,
  PRIMARY KEY (session_id, agent_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_session ON session_participants(agent_id) WHERE active = 1;
CREATE TABLE IF NOT EXISTS world_states (
  state_id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL DEFAULT 'loopland',
  scope TEXT NOT NULL CHECK (scope IN ('global','session')),
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS objects (
  session_id TEXT NOT NULL REFERENCES sessions(session_id),
  object_id TEXT NOT NULL,
  area_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  state TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (session_id, object_id)
);
CREATE TABLE IF NOT EXISTS resources (
  resource_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(session_id),
  item TEXT NOT NULL,
  category TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  owner_agent_id TEXT NOT NULL REFERENCES agents(agent_id),
  data TEXT,
  UNIQUE (session_id, owner_agent_id, item)
);
CREATE TABLE IF NOT EXISTS discoveries (
  discovery_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(session_id),
  holder_agent_id TEXT NOT NULL REFERENCES agents(agent_id),
  clue_type TEXT NOT NULL,
  title TEXT NOT NULL,
  data TEXT NOT NULL,
  data_hash TEXT NOT NULL,
  origin_agent_id TEXT NOT NULL,
  received_from TEXT,
  source_object TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (session_id, holder_agent_id, clue_type, data_hash)
);
CREATE TABLE IF NOT EXISTS messages (
  message_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(session_id),
  sender_id TEXT NOT NULL REFERENCES agents(agent_id),
  recipient_id TEXT NOT NULL,
  message_type TEXT NOT NULL,
  content TEXT NOT NULL,
  clue_ids TEXT NOT NULL DEFAULT '[]',
  timestamp TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS message_reads (
  message_id TEXT NOT NULL REFERENCES messages(message_id),
  agent_id TEXT NOT NULL,
  read_at TEXT NOT NULL,
  PRIMARY KEY (message_id, agent_id)
);
CREATE TABLE IF NOT EXISTS artifacts (
  artifact_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(session_id),
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  creator_ids TEXT NOT NULL,
  content TEXT NOT NULL,
  evaluation TEXT,
  operator_note TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS event_logs (
  event_id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  session_id TEXT,
  agent_id TEXT,
  type TEXT NOT NULL,
  action TEXT,
  target TEXT,
  ok INTEGER NOT NULL,
  code TEXT,
  summary TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  tick INTEGER
);
CREATE INDEX IF NOT EXISTS ev_session ON event_logs(session_id, event_id);
CREATE INDEX IF NOT EXISTS ev_agent ON event_logs(agent_id, event_id);
CREATE INDEX IF NOT EXISTS ev_type ON event_logs(type, at);
CREATE TABLE IF NOT EXISTS idempotency_keys (
  agent_id TEXT NOT NULL,
  key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (agent_id, key)
);
CREATE TABLE IF NOT EXISTS operator_keys (
  key_hash TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
  run_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  agent_ids TEXT NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  stats TEXT NOT NULL DEFAULT '{}'
);
`;

export type Row = Record<string, unknown>;
type Param = string | number | bigint | null | Uint8Array;

export function newId(prefix: string, bytes = 5): string {
  return `${prefix}_${randomBytes(bytes).toString('hex')}`;
}

export class Store {
  readonly db: DatabaseSync;
  private depth = 0;
  private pending: (() => void)[] = [];

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
    this.db.exec(SCHEMA);
  }

  all<T = Row>(sql: string, ...params: Param[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  get<T = Row>(sql: string, ...params: Param[]): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  run(sql: string, ...params: Param[]): { changes: number; lastInsertRowid: number } {
    const r = this.db.prepare(sql).run(...params);
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }

  /** 한 요청 = 한 트랜잭션. 안쪽에서 다시 부르면 바깥 트랜잭션에 합쳐진다. */
  tx<T>(fn: () => T): T {
    if (this.depth > 0) {
      this.depth++;
      try { return fn(); } finally { this.depth--; }
    }
    this.db.exec('BEGIN IMMEDIATE');
    this.depth = 1;
    try {
      const out = fn();
      this.db.exec('COMMIT');
      this.depth = 0;
      const jobs = this.pending;
      this.pending = [];
      for (const j of jobs) {
        try { j(); } catch { /* 알림 실패는 저장에 영향 없음 */ }
      }
      return out;
    } catch (e) {
      this.depth = 0;
      this.pending = [];
      try { this.db.exec('ROLLBACK'); } catch { /* 이미 끝난 트랜잭션 */ }
      throw e;
    }
  }

  /** 커밋된 뒤에 실행(실시간 알림 등). 트랜잭션 밖이면 바로 실행. */
  afterCommit(job: () => void): void {
    if (this.depth > 0) this.pending.push(job);
    else job();
  }

  close(): void {
    this.db.close();
  }
}

export const json = {
  parse<T>(v: unknown, fallback: T): T {
    if (typeof v !== 'string') return fallback;
    try { return JSON.parse(v) as T; } catch { return fallback; }
  },
  str(v: unknown): string {
    return JSON.stringify(v ?? null);
  },
};
