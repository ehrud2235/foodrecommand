// 중복 실행 방지 (D-06): 상태를 바꾸는 Agent POST는 Idempotency-Key 필수. 24시간 보관.
import { createHash } from 'node:crypto';
import type { Request } from 'express';
import { GameError } from '../../../shared/errors.ts';
import { json, type Store } from '../data/store.ts';

export const KEEP_MS = 24 * 60 * 60 * 1000;
const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;

export function idempotencyKey(req: Request): string {
  const k = req.headers['idempotency-key'];
  if (typeof k !== 'string' || !KEY_RE.test(k)) {
    throw new GameError('INVALID_REQUEST', k ? 'Idempotency-Key 형식이 틀렸다.' : 'Idempotency-Key 헤더가 없다.',
      '요청마다 새 키(영문·숫자·-_ 8~64자)를 만들고, 같은 요청을 다시 보낼 때만 같은 키를 써라.',
      { errors: [{ path: '/headers/idempotency-key', problem: '8~64자 영문·숫자·-_' }] });
  }
  return k;
}

/** 키 순서와 상관없이 같은 본문이면 같은 해시. */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, canonical((v as Record<string, unknown>)[k])]));
  }
  return v;
}

export function requestHash(req: Request): string {
  return createHash('sha256').update(`${req.method} ${req.baseUrl}${req.path}\n${JSON.stringify(canonical(req.body ?? null))}`).digest('hex');
}

export interface Stored { status: number; body: Record<string, unknown> }

/** 저장된 응답. 같은 키에 다른 본문이면 IDEMPOTENCY_CONFLICT. */
export function lookup(store: Store, agentId: string, key: string, hash: string, now: Date): Stored | null {
  const r = store.get('SELECT request_hash, status_code, response, created_at FROM idempotency_keys WHERE agent_id = ? AND key = ?', agentId, key);
  if (!r) return null;
  if (now.getTime() - Date.parse(String(r.created_at)) > KEEP_MS) {
    store.run('DELETE FROM idempotency_keys WHERE agent_id = ? AND key = ?', agentId, key);
    return null;
  }
  if (r.request_hash !== hash) {
    throw new GameError('IDEMPOTENCY_CONFLICT', '같은 Idempotency-Key로 다른 요청을 보냈다.', '새 요청에는 새 키를 써라.', { key });
  }
  return { status: Number(r.status_code), body: json.parse(r.response, {}) };
}

export function save(store: Store, agentId: string, key: string, hash: string, s: Stored, now: Date): void {
  store.run('DELETE FROM idempotency_keys WHERE agent_id = ? AND created_at < ?', agentId, new Date(now.getTime() - KEEP_MS).toISOString());
  store.run('INSERT OR REPLACE INTO idempotency_keys (agent_id, key, request_hash, status_code, response, created_at) VALUES (?,?,?,?,?,?)',
    agentId, key, hash, s.status, json.str(s.body), now.toISOString());
}
