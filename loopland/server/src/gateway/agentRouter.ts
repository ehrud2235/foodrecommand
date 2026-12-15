// /api/agent/* : 외부 에이전트가 쓰는 API.
import { Router, type Request, type Response } from 'express';
import { GameError } from '../../../shared/errors.ts';
import type { Game, WriteResult } from '../game.ts';
import type { AgentRow } from '../session/agents.ts';
import type { RateLimiter } from './rateLimit.ts';
import { agentAuth } from './auth.ts';
import { errorBody, meta, sendOk } from './respond.ts';
import { idempotencyKey, lookup, requestHash, save } from './idempotency.ts';
import { submit } from '../evaluation/submit.ts';
import { sendMessage } from '../interaction/message.ts';

function intParam(req: Request, name: string, def: number | undefined, min: number, max: number): number | undefined {
  const raw = req.query[name];
  if (raw === undefined) return def;
  const n = typeof raw === 'string' && /^[0-9]{1,12}$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new GameError('INVALID_REQUEST', `${name}는 ${min}~${max} 사이의 정수여야 한다.`, undefined,
      { errors: [{ path: `/query/${name}`, problem: `${min}~${max} 정수` }] });
  }
  return n;
}

export function agentRouter(game: Game, limiter: RateLimiter): Router {
  const r = Router();
  r.use(agentAuth(game, limiter));

  /** 조회 요청: 활동 시각과 상태를 먼저 갱신하고(별도 트랜잭션), 조회는 한 트랜잭션 안에서. */
  const read = (fn: (req: Request, agentId: string) => unknown) => (req: Request, res: Response) => {
    const agent = res.locals.agent as AgentRow;
    game.store.tx(() => game.noteRequest(agent.agent_id));
    const data = game.store.tx(() => fn(req, agent.agent_id));
    const cur = game.sessions.current(agent.agent_id);
    sendOk(res, data, 200, cur ? { session_tick: cur.session.tick } : {});
  };

  r.get('/world', read((_req, id) => game.worldView(id)));
  r.get('/mission', read((_req, id) => game.missionView(id)));
  r.get('/history', read((req, id) => game.history(id, intParam(req, 'limit', 50, 1, 100)!, intParam(req, 'before', undefined, 1, Number.MAX_SAFE_INTEGER))));

  /** 쓰기 요청: Idempotency-Key 확인 → 한 트랜잭션에서 적용과 응답 저장. 거부는 기록하고 같은 키로 다시 오면 같은 거부를 돌려준다. */
  const write = (kind: 'action' | 'message' | 'submit', run: (agentId: string, body: unknown) => WriteResult) => (req: Request, res: Response) => {
    const id = (res.locals.agent as AgentRow).agent_id;
    const reject = (err: GameError, key?: string, hash?: string): never => {
      game.store.tx(() => {
        game.recordReject(id, kind, req.body, err);
        if (key && hash) save(game.store, id, key, hash, { status: err.status, body: errorBody(res, err) }, game.now());
      });
      throw err;
    };
    let key: string;
    let hash: string;
    try {
      key = idempotencyKey(req);
      hash = requestHash(req);
      const prev = game.store.tx(() => lookup(game.store, id, key, hash, game.now()));
      if (prev) {
        const m = (prev.body.meta ?? {}) as Record<string, unknown>;
        res.status(prev.status).json({ ...prev.body, meta: { ...m, server_time: new Date().toISOString(), replayed: true } });
        return;
      }
    } catch (e) {
      if (e instanceof GameError) reject(e);
      throw e;
    }
    let result: WriteResult;
    try {
      result = game.store.tx(() => {
        const r = run(id, req.body);
        const tickMeta = r.tick === null ? {} : { session_tick: r.tick };
        const body = r.ok ? { ok: true, data: r.data, meta: meta(res, { ...tickMeta, replayed: false }) } : errorBody(res, r.error);
        save(game.store, id, key, hash, { status: r.ok ? r.status : r.error.status, body }, game.now());
        res.locals.body = body;
        return r;
      });
    } catch (e) {
      if (e instanceof GameError && e.code !== 'INTERNAL') reject(e, key, hash);
      throw e;
    }
    res.status(result.ok ? result.status : result.error.status).json(res.locals.body);
  };

  r.post('/action', write('action', (id, body) => game.act(id, body)));
  r.post('/message', write('message', (id, body) => sendMessage(game, id, body)));
  r.post('/submit', write('submit', (id, body) => submit(game, id, body)));

  return r;
}
