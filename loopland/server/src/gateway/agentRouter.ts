// /api/agent/* : 외부 에이전트가 쓰는 API. 행동(POST)은 Phase 2에서 붙는다.
import { Router, type Request, type Response } from 'express';
import { GameError } from '../../../shared/errors.ts';
import type { Game } from '../game.ts';
import type { AgentRow } from '../session/agents.ts';
import type { RateLimiter } from './rateLimit.ts';
import { agentAuth } from './auth.ts';
import { sendOk } from './respond.ts';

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

  return r;
}
