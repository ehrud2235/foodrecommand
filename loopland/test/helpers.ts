// 테스트 공용: 임시 서버 띄우기, 요청 보내기, 응답 틀 검사.
import assert from 'node:assert/strict';
import { createServer, type Running, type ServerOptions } from '../server/src/app.ts';
import { isValid } from '../shared/validate.ts';

export const OPERATOR_KEY = 'test-operator-key-0123456789';

export interface Reply<T = any> {
  status: number;
  body: { ok: boolean; data: T; error: { code: string; message: string; hint?: string; details?: Record<string, unknown> }; meta: Record<string, unknown> };
  headers: Headers;
}

export async function start(opts: Partial<ServerOptions> = {}): Promise<Running> {
  return createServer({ dbPath: ':memory:', operatorKey: OPERATOR_KEY, quiet: true, ...opts });
}

export function client(srv: Running) {
  const send = async (method: string, path: string, token: string | null, body?: unknown, extra: Record<string, string> = {}): Promise<Reply> => {
    const headers: Record<string, string> = { ...extra };
    if (token) headers.authorization = `Bearer ${token}`;
    let payload: string | undefined;
    if (body !== undefined) {
      headers['content-type'] ??= 'application/json';
      payload = typeof body === 'string' ? body : JSON.stringify(body);
    }
    const r = await fetch(srv.url + path, { method, headers, body: payload });
    const json = await r.json();
    const env = isValid('api/envelope', json);
    assert.ok(env.ok, `응답 틀이 스키마와 다르다 (${method} ${path}): ${JSON.stringify(env.problems)}`);
    return { status: r.status, body: json, headers: r.headers };
  };
  const op = (method: string, path: string, body?: unknown) => send(method, `/api/ops${path}`, OPERATOR_KEY, body);
  const agent = (token: string) => ({
    get: (path: string) => send('GET', `/api/agent${path}`, token),
    post: (path: string, body: unknown, extra: Record<string, string> = {}) => send('POST', `/api/agent${path}`, token, body, extra),
  });
  return {
    send, op, agent,
    async register(name: string): Promise<{ id: string; token: string }> {
      const r = await op('POST', '/agents', { display_name: name });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      return { id: r.body.data.agent.agent_id, token: r.body.data.token };
    },
    async session(missionId: string, agents: { id: string; role?: string }[], seed = 1, startIt = true): Promise<string> {
      const r = await op('POST', '/sessions', { mission_id: missionId, seed, participants: agents.map((a) => ({ agent_id: a.id, ...(a.role ? { role: a.role } : {}) })) });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      const id = r.body.data.session.session_id as string;
      if (startIt) {
        const s = await op('POST', `/sessions/${id}/start`);
        assert.equal(s.status, 200, JSON.stringify(s.body));
      }
      return id;
    },
  };
}
