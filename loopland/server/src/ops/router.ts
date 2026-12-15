// /api/ops/* : 운영자(대시보드) API. Phase 1: 에이전트·세션·미션·세계 조회. Phase 5: 개요, 콘텐츠, 세션 로그, 기록, 갤러리, 지표, 세계 초기화.
import { Router, type NextFunction, type Request, type Response } from 'express';
import { GameError } from '../../../shared/errors.ts';
import type { Role } from '../../../shared/types.ts';
import { check } from '../../../shared/validate.ts';
import type { Game } from '../game.ts';
import type { AgentRow } from '../session/agents.ts';
import { bearer } from '../gateway/auth.ts';
import { sendOk } from '../gateway/respond.ts';
import type { OperatorKeyCheck } from './operatorKey.ts';
import { OpsViews } from './views.ts';
import type { RunManager, RunRequest } from './runs.ts';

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
const query = (req: Request): Record<string, unknown> => ({ ...(req.query as Record<string, unknown>) });
const int = (v: unknown): number | undefined => (typeof v === 'string' ? Number(v) : undefined);

export function opsRouter(game: Game, key: OperatorKeyCheck, runs?: RunManager): Router {
  const r = Router();
  r.use(operatorAuth(game, key));
  const views = new OpsViews(game);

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

  r.get('/sessions/:id', (req, res) => {
    const id = String(req.params.id);
    sendOk(res, { ...game.sessionDetail(id), ...views.sessionExtras(id) });
  });

  r.get('/sessions/:id/events', (req, res) => {
    const q = check<Record<string, string>>('api/ops.events.query', query(req));
    sendOk(res, views.events(String(req.params.id), {
      after: int(q.after), before: int(q.before), limit: int(q.limit) ?? 200,
      agent: q.agent, action: q.action, type: q.type, target: q.target, ok: q.ok === undefined ? undefined : q.ok === 'true',
    }));
  });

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

  // ---------- 개요·콘텐츠 ----------
  r.get('/overview', (_req, res) => sendOk(res, views.overview()));
  r.get('/content', (_req, res) => sendOk(res, views.content()));

  // ---------- 기록·결과물·지표 ----------
  r.get('/archive', (_req, res) => sendOk(res, views.archive()));

  r.get('/gallery', (req, res) => {
    const q = check<{ kind?: string; session?: string }>('api/ops.gallery.query', query(req));
    sendOk(res, { artifacts: views.artifacts({ kind: q.kind, sessionId: q.session }) });
  });

  r.patch('/gallery/:id', (req, res) => {
    const input = check<{ operator_note: string }>('api/ops.gallery.patch', body(req));
    const art = game.store.tx(() => {
      const a = views.setNote(String(req.params.id), input.operator_note);
      opLog(`결과물 메모: ${a.title}`, { artifact_id: a.artifact_id, length: input.operator_note.length });
      return a;
    });
    sendOk(res, { artifact: art });
  });

  r.get('/metrics', (req, res) => {
    const q = check<{ session?: string }>('api/ops.metrics.query', query(req));
    sendOk(res, views.metrics(q.session));
  });

  // ---------- 실행기 (D-02, D-56) ----------
  const needRuns = (): RunManager => {
    if (!runs) throw new GameError('NOT_FOUND', '이 서버에는 실행기 관리가 없다.', '');
    return runs;
  };
  r.get('/runs', (req, res) => {
    const q = check<{ session?: string }>('api/ops.runs.query', query(req));
    const m = needRuns();
    sendOk(res, { providers: m.providers(), runs: m.list(q.session) });
  });
  r.get('/runs/:id', (req, res) => sendOk(res, { run: needRuns().get(String(req.params.id)) }));
  r.post('/runs', (req, res) => {
    const input = check<RunRequest>('api/ops.run.create', body(req));
    sendOk(res, { run: needRuns().start(input), token_notice: '실행에 참가한 에이전트의 토큰을 새로 발급해 실행기에만 넘겼다. 이전 토큰은 더 이상 쓸 수 없다.' }, 201);
  });
  r.delete('/runs/:id', (req, res) => {
    const run = needRuns().stop(String(req.params.id));
    game.store.tx(() => opLog(`실행기 중지 요청: ${run.run_id}`, { run_id: run.run_id, session_id: run.session_id }));
    sendOk(res, { run });
  });

  // ---------- 세계 ----------
  r.get('/world', (_req, res) => sendOk(res, { global: game.world.global() }));

  r.post('/world/reset', (req, res) => {
    check<{ confirm: 'RESET' }>('api/ops.world.reset', body(req));
    const out = game.store.tx(() => {
      const o = views.resetWorld();
      opLog('전역 세계 초기화', { cleared_flags: o.before.flags });
      game.logger.log({ type: 'world_change', ok: true, action: 'global', target: 'reset', summary: `운영자가 전역 세계를 초기화했다 (플래그 ${o.before.flags.length}개 해제)` });
      return o;
    });
    sendOk(res, { global: out.global, cleared_flags: out.before.flags });
  });

  return r;
}
