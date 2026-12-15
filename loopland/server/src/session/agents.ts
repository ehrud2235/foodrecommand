// 에이전트 등록, 인증, 연결 상태 (설계 7-1).
import { createHash, randomBytes } from 'node:crypto';
import type { AgentStatus } from '../../../shared/types.ts';
import { GameError } from '../../../shared/errors.ts';
import { newId, type Store } from '../data/store.ts';

export const DISCONNECT_AFTER_MS = 120_000;
export const COLLAB_WINDOW_MS = 60_000;
export const ERROR_AFTER_REJECTS = 5;

export interface AgentRow {
  agent_id: string;
  display_name: string;
  provider: string;
  capability: string;
  role: string | null;
  session_id: string | null;
  status: AgentStatus;
  enabled: number;
  last_active_at: string | null;
  last_action: string | null;
  consecutive_rejects: number;
  created_at: string;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function newAgentToken(): string {
  return `lpa_${randomBytes(32).toString('base64url')}`;
}

const PUBLIC_COLS = 'agent_id, display_name, provider, capability, role, session_id, status, enabled, last_active_at, last_action, consecutive_rejects, created_at';

export class AgentRegistry {
  constructor(private store: Store, private now: () => Date) {}

  /** registerAgent(): 토큰은 이 반환값에서만 한 번 보인다. */
  register(input: { display_name: string; provider?: string; capability?: string }): { agent: AgentRow; token: string } {
    const name = input.display_name.trim();
    if (this.store.get('SELECT 1 AS x FROM agents WHERE display_name = ?', name)) {
      throw new GameError('NAME_TAKEN', `이미 쓰는 이름: ${name}`);
    }
    const token = newAgentToken();
    const id = newId('agt', 4);
    this.store.run(`INSERT INTO agents (agent_id, display_name, provider, capability, token_hash, created_at) VALUES (?,?,?,?,?,?)`,
      id, name, input.provider ?? 'external', input.capability ?? '', hashToken(token), this.now().toISOString());
    return { agent: this.get(id), token };
  }

  get(agentId: string): AgentRow {
    const r = this.store.get<AgentRow>(`SELECT ${PUBLIC_COLS} FROM agents WHERE agent_id = ?`, agentId);
    if (!r) throw new GameError('AGENT_NOT_FOUND', `없는 에이전트: ${agentId}`);
    return r;
  }

  list(): AgentRow[] {
    return this.store.all<AgentRow>(`SELECT ${PUBLIC_COLS} FROM agents ORDER BY created_at`);
  }

  /** authenticateAgent(): 토큰 해시로 찾는다. 없거나 비활성이면 null. */
  authenticate(token: string | undefined): AgentRow | null {
    if (!token || !token.startsWith('lpa_') || token.length > 100) return null;
    const r = this.store.get<AgentRow>(`SELECT ${PUBLIC_COLS} FROM agents WHERE token_hash = ?`, hashToken(token));
    return r && r.enabled === 1 ? r : null;
  }

  rotateToken(agentId: string): { agent: AgentRow; token: string } {
    this.get(agentId);
    const token = newAgentToken();
    this.store.run('UPDATE agents SET token_hash = ? WHERE agent_id = ?', hashToken(token), agentId);
    return { agent: this.get(agentId), token };
  }

  setEnabled(agentId: string, enabled: boolean): AgentRow {
    this.get(agentId);
    this.store.run('UPDATE agents SET enabled = ? WHERE agent_id = ?', enabled ? 1 : 0, agentId);
    return this.get(agentId);
  }

  /** 요청 결과를 반영해 마지막 활동, 연속 거부 수, 상태를 갱신. 바뀐 상태를 돌려준다.
   *  ok가 없으면(조회 요청) 연속 거부 수는 그대로 둔다. */
  touch(agentId: string, outcome: { ok?: boolean; action?: string | null; sessionState?: string | null; collaborating?: boolean }): { before: AgentStatus; after: AgentStatus } {
    const a = this.get(agentId);
    const before = this.effectiveStatus(a);
    const rejects = outcome.ok === undefined ? a.consecutive_rejects : outcome.ok ? 0 : a.consecutive_rejects + 1;
    const at = this.now().toISOString();
    const after = AgentRegistry.decide({
      connected: true, rejects, sessionState: outcome.sessionState ?? null, collaborating: !!outcome.collaborating,
    });
    this.store.run('UPDATE agents SET last_active_at = ?, last_action = COALESCE(?, last_action), consecutive_rejects = ?, status = ? WHERE agent_id = ?',
      at, outcome.action ?? null, rejects, after, agentId);
    return { before, after };
  }

  /** 저장된 상태에 시간 경과를 반영(대시보드 표시용). */
  effectiveStatus(a: Pick<AgentRow, 'status' | 'last_active_at'>): AgentStatus {
    if (!a.last_active_at) return 'DISCONNECTED';
    if (this.now().getTime() - Date.parse(a.last_active_at) > DISCONNECT_AFTER_MS) return 'DISCONNECTED';
    return a.status;
  }

  static decide(s: { connected: boolean; rejects: number; sessionState: string | null; collaborating: boolean }): AgentStatus {
    if (!s.connected) return 'DISCONNECTED';
    if (s.rejects >= ERROR_AFTER_REJECTS) return 'ERROR';
    if (s.sessionState === 'COMPLETED') return 'COMPLETED';
    if (s.sessionState === 'IN_PROGRESS' || s.sessionState === 'SUBMITTED') return s.collaborating ? 'COLLABORATING' : 'EXPLORING';
    return 'IDLE';
  }
}
