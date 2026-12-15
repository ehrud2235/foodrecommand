// B. Agent Gateway: 에이전트 토큰 인증. 실패는 토큰 없이 기록만 남긴다.
import type { NextFunction, Request, Response } from 'express';
import { GameError } from '../../../shared/errors.ts';
import type { Game } from '../game.ts';
import type { RateLimiter } from './rateLimit.ts';

export function bearer(req: Request): string | undefined {
  const h = req.headers.authorization;
  if (!h) return undefined;
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  return m ? m[1] : undefined;
}

export function agentAuth(game: Game, limiter: RateLimiter) {
  return (req: Request, res: Response, next: NextFunction) => {
    const token = bearer(req);
    const agent = game.agents.authenticate(token);
    if (!agent) {
      game.logger.log({
        type: 'auth', ok: false, code: 'UNAUTHORIZED', summary: `에이전트 인증 실패: ${req.method} ${req.path}`,
        payload: { reason: token ? 'invalid_or_disabled' : 'missing', path: req.path },
      });
      throw new GameError('UNAUTHORIZED', token ? '토큰이 틀렸거나 폐기됐다.' : '인증 토큰이 없다.',
        'Authorization: Bearer lpa_... 헤더에 운영자에게 받은 토큰을 넣어라.');
    }
    res.locals.agent = agent;
    limiter.check(agent.agent_id);
    next();
  };
}
