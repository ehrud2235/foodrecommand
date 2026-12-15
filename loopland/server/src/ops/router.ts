// /api/ops/* : 운영자(대시보드) API. Phase 1은 에이전트·세션·미션·세계 조회의 최소 범위.
import { Router, type NextFunction, type Request, type Response } from 'express';
import { GameError } from '../../../shared/errors.ts';
import type { Role } from '../../../shared/types.ts';
import { check } from '../../../shared/validate.ts';
import type { Game } from '../game.ts';
import type { AgentRow } from '../session/agents.ts';
import { bearer } from '../gateway/auth.ts';
import { sendOk } from '../gateway/respond.ts';
import type { OperatorKeyCheck } from './operatorKey.ts';

export function operatorAuth(game: Game, key: OperatorKeyCheck) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = bearer(req);
    if (!key.verify(token)) {
      game.logger.log({
        type: 'auth', ok: false, code: 'UNAUTHORIZED', summary: `운영자 인증 실패: ${req.method} ${req.baseUrl}${req.path}`,
        payload: { scope: 'ops', reason: token ? 'invalid' : 'missing' },
      });
      throw new GameError('UNAUTHORIZED', token ? '운영자 키가 틀렸다.' : '운영자 키가 없다.',
        'Authorization: Bearer <운영자 키>. 키는 서버 첫 실행 때 콘솔에 한 번 나오거나 LOOPLAND_OPERATOR_KEY 값이다.');
    }
    next();
  };
}

const body = (req: Request): unknown => req.body ?? {};

export function opsRouter(game: Game, key: OperatorKeyCheck): Router {
  const r = Router();
  r.use(operatorAuth(game, key));

  const agentOut = (a: AgentRow) => ({ ...a, enabled: a.enabled === 1, status: game.agents.effectiveStatus(a) });
  const opLog = (summary: string, payload: Record<string, unknown>, agentId: string | null = null) =>
    game.logger.log({ type: 'operator', ok: true, agent_id: agentId, summary, payload });

  // ---------- 에이전트 ----------
  r.get('/agents', (_req, res) => sendOk(res, { agents: game.agents.list().map(agentOut) }));

  r.post('/agents', (req, res) => {
    const input = check<{ display_name: string; provider?: string; capability?: string }>('api/ops.agent.create', body(req));
    const out = game.store.tx(() => {
      const { agent, token } = game.agents.register(input);
      opLog(`에이전트 등록: ${agent.display_name}`, { provider: agent.provider }, agent.agent_id);
      return { agent: agentOut(agent), token };
    });
    sendOk(res, { ...out, token_notice: '토큰은 지금 한 번만 보인다. 잃어버리면 rotate-token으로 새로 발급하라.' }, 201);
  });

  r.get('/agents/:id', (req, res) => sendOk(res, { agent: agentOut(game.agents.get(String(req.params.id))) }));

  r.post('/agents/:id/rotate-token', (req, res) => {
    const out = game.store.tx(() => {
      const { agent, token } = game.agents.rotateToken(String(req.params.id));
      opLog(`토큰 재발급: ${agent.display_name}`, {}, agent.agent_id);
      return { agent: agentOut(agent), token };
    });
    sendOk(res, { ...out, token_notice: '이전 토큰은 더 이상 쓸 수 없다.' });
  });

  r.post('/agents/:id/disable', (req, res) => {
    const agent = game.store.tx(() => {
      const a = game.agents.setEnabled(String(req.params.id), false);
      opLog(`에이전트 비활성화: ${a.display_name}`, {}, a.agent_id);
      return a;
    });
    sendOk(res, { agent: agentOut(agent) });
  });

  // ---------- 세션 ----------
  r.get('/sessions', (_req, res) => sendOk(res, {
    sessions: game.sessions.list().map((s) => ({
      ...s, participants: game.sessions.participants(s.session_id).map((p) => ({ agent_id: p.agent_id, slot: p.slot, role: p.role, active: p.active === 1 })),
    })),
  }));

  r.post('/sessions', (req, res) => {
    const input = check<{ mission_id: string; seed?: number; participants: { agent_id: string; role?: Role }[] }>('api/ops.session.create', body(req));
    const s = game.sessions.create(input);
    sendOk(res, game.sessionDetail(s.session_id), 201);
  });

  r.get('/sessions/:id', (req, res) => sendOk(res, game.sessionDetail(String(req.params.id))));

  r.post('/sessions/:id/start', (req, res) => {
    const s = game.sessions.start(String(req.params.id));
    sendOk(res, game.sessionDetail(s.session_id));
  });

  r.post('/sessions/:id/abort', (req, res) => {
    const input = check<{ reason?: string }>('api/ops.session.abort', body(req));
    const s = game.sessions.abort(String(req.params.id), input.reason ?? '운영자가 중단');
    sendOk(res, game.sessionDetail(s.session_id));
  });

  // ---------- 미션 ----------
  r.get('/missions', (_req, res) => sendOk(res, { missions: game.missions.list() }));

  r.patch('/missions/:id', (req, res) => {
    const input = check<{ enabled?: boolean; title?: string; description?: string; limits?: Record<string, number> }>('api/ops.mission.patch', body(req));
    const m = game.store.tx(() => {
      const out = game.missions.patch(String(req.params.id), input);
      opLog(`미션 수정: ${out.id}`, { changes: input });
      return out;
    });
    sendOk(res, { mission: m });
  });

  // ---------- 세계 ----------
  r.get('/world', (_req, res) => sendOk(res, { global: game.world.global() }));

  return r;
}
