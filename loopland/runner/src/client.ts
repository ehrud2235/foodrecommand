// 실행기 쪽 LOOPLAND API 클라이언트. 외부 에이전트와 똑같이 HTTP로만 서버와 이야기한다.
// 네트워크 오류·5xx·429는 같은 Idempotency-Key로 다시 보낸다(서버가 한 번만 적용).
import { randomUUID } from 'node:crypto';

export interface ApiError { code: string; message: string; hint?: string; details?: Record<string, any> }
export interface Envelope<T = any> { ok: boolean; data: T; error: ApiError; meta: Record<string, any> }
export interface Reply<T = any> { status: number; body: Envelope<T> }

export interface ClientOptions {
  baseUrl: string;
  token: string;
  retries?: number;
  /** 재시도 사이 기다리는 기본 시간(ms). 시도마다 두 배. */
  backoffMs?: number;
  /** 한 번 기다리는 최대 시간(ms). 서버가 다시 뜨기를 기다릴 때 간격이 너무 벌어지지 않게. */
  maxBackoffMs?: number;
  fetchImpl?: typeof fetch;
}

export class LooplandClient {
  readonly stats = { requests: 0, retries: 0, rejected: 0 };
  private opts: Required<Omit<ClientOptions, 'fetchImpl'>> & { fetchImpl: typeof fetch };

  constructor(o: ClientOptions) {
    this.opts = { retries: 4, backoffMs: 250, maxBackoffMs: 4000, fetchImpl: fetch, ...o, baseUrl: o.baseUrl.replace(/\/+$/, '') };
  }

  private async send<T = any>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Reply<T>> {
    const key = method === 'POST' ? `run-${randomUUID()}` : undefined;
    let last: unknown;
    for (let attempt = 0; attempt <= this.opts.retries; attempt++) {
      if (attempt > 0) {
        this.stats.retries++;
        await new Promise((r) => setTimeout(r, Math.min(this.opts.maxBackoffMs, this.opts.backoffMs * 2 ** (attempt - 1))));
      }
      this.stats.requests++;
      try {
        const r = await this.opts.fetchImpl(this.opts.baseUrl + path, {
          method,
          headers: {
            authorization: `Bearer ${this.opts.token}`,
            ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
            ...(key ? { 'idempotency-key': key } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (r.status >= 500 || r.status === 429) {
          last = new Error(`HTTP ${r.status}`);
          if (r.status === 429) {
            const wait = Number(r.headers.get('retry-after') ?? 0) * 1000;
            if (wait > 0) await new Promise((res) => setTimeout(res, Math.min(wait, 5000)));
          }
          continue;
        }
        const env = (await r.json()) as Envelope<T>;
        if (!env.ok) this.stats.rejected++;
        return { status: r.status, body: env };
      } catch (e) {
        last = e;
      }
    }
    throw new Error(`서버에 닿지 못했다 (${method} ${path}): ${String((last as Error)?.message ?? last)}`);
  }

  world() { return this.send('GET', '/api/agent/world'); }
  mission() { return this.send('GET', '/api/agent/mission'); }
  history(limit = 50) { return this.send('GET', `/api/agent/history?limit=${limit}`); }
  act(action: string, target?: string, params?: Record<string, unknown>, clientMeta?: Record<string, unknown>) {
    return this.send('POST', '/api/agent/action', { action, ...(target ? { target } : {}), ...(params ? { params } : {}), ...(clientMeta ? { client_meta: clientMeta } : {}) });
  }
  submit(answer: Record<string, unknown>) { return this.send('POST', '/api/agent/submit', { answer }); }
  message(to: string, type: 'text' | 'discovery', text?: string, clues?: string[]) {
    return this.send('POST', '/api/agent/message', { to, type, ...(text ? { text } : {}), ...(clues ? { clues } : {}) });
  }
}
