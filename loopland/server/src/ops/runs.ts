// 대시보드에서 실행기 시작·중지 (D-02, D-56). 서버는 게임 로직과 따로 실행기 프로세스를 띄울 뿐이고,
// 실행기는 외부 에이전트와 똑같이 HTTP Agent API로만 움직인다.
// 실행기에 줄 에이전트 토큰: 서버에는 해시만 있으므로 실행을 시작할 때 토큰을 새로 발급해 그 프로세스 환경변수로만 넘긴다.
import { spawn, type ChildProcess } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameError } from '../../../shared/errors.ts';
import { json, newId } from '../data/store.ts';
import type { Game } from '../game.ts';

export const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const RUNNER_CLI = join(PROJECT_ROOT, 'runner', 'src', 'cli.ts');
/** 실행기 프로세스에 넘기는 환경변수(이것만). 운영자 키 같은 다른 값은 넘기지 않는다. */
const PASS_ENV = ['PATH', 'HOME', 'USERPROFILE', 'SYSTEMROOT', 'TEMP', 'TMP', 'APPDATA', 'LOCALAPPDATA', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE',
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'OPENAI_API_KEY', 'OPENAI_BASE_URL'];

export type RunProvider = 'scripted' | 'anthropic' | 'openai';

export interface RunRequest {
  session_id: string;
  provider: RunProvider;
  model?: string;
  effort?: string;
  max_calls?: number;
  max_tokens?: number;
  agent_ids?: string[];
}

interface AgentRun {
  agent_id: string;
  name: string;
  pid: number | null;
  status: 'running' | 'passed' | 'failed' | 'stopped' | 'error';
  exit_code: number | null;
  result: Record<string, unknown> | null;
  log: string[];
}

interface Live { children: Map<string, ChildProcess>; agents: AgentRun[]; stopping: boolean }

export interface RunManagerOptions {
  /** 실행기가 붙을 서버 주소(서버가 뜬 뒤 정해짐). */
  serverUrl: () => string;
  /** 공급자 키를 찾을 환경. 기본 process.env. 테스트에서 바꾼다. */
  env?: NodeJS.ProcessEnv;
}

const LOG_LINES = 40;

export class RunManager {
  private live = new Map<string, Live>();
  private env: NodeJS.ProcessEnv;

  constructor(private game: Game, private o: RunManagerOptions) {
    this.env = o.env ?? process.env;
    // 서버가 꺼질 때 돌던 실행은 이어 갈 수 없다(프로세스를 추적하지 못함)
    const n = this.game.store.run(`UPDATE runs SET status = 'INTERRUPTED', ended_at = ? WHERE status = 'RUNNING'`, this.game.now().toISOString());
    if (Number(n.changes) > 0) this.game.store.tx(() => this.game.logger.log({ type: 'operator', ok: true, summary: `서버 재시작으로 끝나지 않은 실행 ${n.changes}개를 중단됨으로 표시`, payload: {} }));
  }

  providers() {
    const e = this.env;
    return [
      { id: 'scripted', name: '스크립트(규칙 풀이)', available: true, needs_model: false, default_model: null },
      { id: 'anthropic', name: 'Anthropic Claude', available: Boolean(e.ANTHROPIC_API_KEY || e.ANTHROPIC_AUTH_TOKEN), needs_model: false, default_model: 'claude-opus-5-5' },
      { id: 'openai', name: 'OpenAI 호환', available: Boolean(e.OPENAI_API_KEY), needs_model: true, default_model: null },
    ];
  }

  start(req: RunRequest) {
    const p = this.providers().find((x) => x.id === req.provider)!;
    if (!p.available) {
      throw new GameError('PROVIDER_UNAVAILABLE', `${p.name} 키가 서버 환경변수에 없다.`,
        req.provider === 'anthropic' ? '서버를 ANTHROPIC_API_KEY 환경변수와 함께 다시 실행하라(키를 화면에 넣지 않는다).' : '서버를 OPENAI_API_KEY(필요하면 OPENAI_BASE_URL) 환경변수와 함께 다시 실행하라.');
    }
    if (p.needs_model && !req.model) throw new GameError('INVALID_REQUEST', `${p.name} 공급자는 model이 필요하다.`, 'model에 모델 이름을 넣어라.', { errors: [{ path: '/model', problem: '필수' }] });
    const s = this.game.sessions.get(req.session_id);
    if (!['ACCEPTED', 'IN_PROGRESS'].includes(s.state)) {
      throw new GameError('SESSION_STATE', `세션이 ${s.state} 상태라 실행할 수 없다.`, '시작한(ACCEPTED·IN_PROGRESS) 세션에서만 실행한다.');
    }
    const busy = this.game.store.get(`SELECT run_id FROM runs WHERE session_id = ? AND status = 'RUNNING'`, s.session_id);
    if (busy) throw new GameError('RUN_ACTIVE', `이 세션에는 이미 돌고 있는 실행(${String(busy.run_id)})이 있다.`, '그 실행을 멈추거나 끝나기를 기다려라.', { run_id: busy.run_id });
    const parts = this.game.sessions.participants(s.session_id);
    const ids = req.agent_ids ?? parts.map((x) => x.agent_id);
    for (const id of ids) {
      if (!parts.some((x) => x.agent_id === id)) throw new GameError('INVALID_REQUEST', `${id}는 이 세션 참가자가 아니다.`, '세션 참가자 id만 넣어라.', { errors: [{ path: '/agent_ids', problem: id }] });
    }
    const runId = newId('run');
    const at = this.game.now().toISOString();
    // 토큰을 새로 발급한다(이전 토큰은 무효). 같은 트랜잭션에서 실행 기록과 운영자 로그.
    const tokens = this.game.store.tx(() => {
      const out = ids.map((id) => {
        const { agent, token } = this.game.agents.rotateToken(id);
        return { agent_id: id, name: agent.display_name, token };
      });
      this.game.store.run('INSERT INTO runs (run_id, session_id, agent_ids, provider, status, started_at, stats) VALUES (?,?,?,?,?,?,?)',
        runId, s.session_id, json.str(ids), req.provider, 'RUNNING', at, json.str({ model: req.model ?? p.default_model, effort: req.effort ?? null, max_calls: req.max_calls ?? null, max_tokens: req.max_tokens ?? null }));
      this.game.logger.log({ type: 'operator', ok: true, session_id: s.session_id, action: 'RUN', target: runId,
        summary: `실행기 시작: ${p.name}${req.model ? ` (${req.model})` : ''}, 에이전트 ${ids.length}명 (토큰 새로 발급)`, payload: { run_id: runId, provider: req.provider, model: req.model ?? p.default_model, agents: ids } });
      return out;
    });

    const live: Live = { children: new Map(), agents: [], stopping: false };
    this.live.set(runId, live);
    for (const t of tokens) {
      const a: AgentRun = { agent_id: t.agent_id, name: t.name, pid: null, status: 'running', exit_code: null, result: null, log: [] };
      live.agents.push(a);
      const env: NodeJS.ProcessEnv = {};
      for (const k of PASS_ENV) if (this.env[k] !== undefined) env[k] = this.env[k];
      env.LOOPLAND_AGENT_TOKEN = t.token;
      const args = ['--disable-warning=ExperimentalWarning', '--import', 'tsx', RUNNER_CLI, '--server', this.o.serverUrl(), '--provider', req.provider, '--json'];
      if (req.model) args.push('--model', req.model);
      if (req.effort) args.push('--effort', req.effort);
      if (req.max_calls) args.push('--max-calls', String(req.max_calls));
      if (req.max_tokens) args.push('--max-tokens', String(req.max_tokens));
      const child = spawn(process.execPath, args, { cwd: PROJECT_ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      a.pid = child.pid ?? null;
      live.children.set(t.agent_id, child);
      const onLine = (line: string) => {
        if (!line.trim()) return;
        if (line.startsWith('RESULT ')) {
          try { a.result = JSON.parse(line.slice(7)); } catch { a.log.push('(결과 줄을 읽지 못함)'); }
          return;
        }
        a.log.push(line.slice(0, 300));
        if (a.log.length > LOG_LINES) a.log.shift();
      };
      let buf = '';
      child.stdout!.on('data', (d: Buffer) => {
        buf += d.toString('utf8');
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';
        lines.forEach(onLine);
      });
      child.stderr!.on('data', (d: Buffer) => d.toString('utf8').split('\n').forEach((l) => onLine(l ? `! ${l}` : '')));
      child.on('error', (e) => { a.status = 'error'; a.log.push(`! 시작 실패: ${e.message}`); });
      child.on('exit', (code) => {
        if (buf) onLine(buf);
        a.exit_code = code;
        a.status = live.stopping ? 'stopped' : code === 0 ? 'passed' : a.status === 'error' ? 'error' : 'failed';
        live.children.delete(t.agent_id);
        if (live.children.size === 0) this.finish(runId, live);
      });
    }
    return this.get(runId);
  }

  private finish(runId: string, live: Live) {
    const status = live.stopping ? 'STOPPED' : live.agents.every((a) => a.status === 'passed') ? 'FINISHED' : 'FAILED';
    const row = this.game.store.get('SELECT session_id, stats FROM runs WHERE run_id = ?', runId);
    if (!row) return;
    const stats = { ...json.parse<Record<string, unknown>>(row.stats, {}), agents: live.agents.map(({ log: _log, ...rest }) => rest) };
    this.game.store.tx(() => {
      this.game.store.run('UPDATE runs SET status = ?, ended_at = ?, stats = ? WHERE run_id = ?', status, this.game.now().toISOString(), json.str(stats), runId);
      this.game.logger.log({ type: 'operator', ok: status !== 'FAILED', session_id: String(row.session_id), action: 'RUN', target: runId,
        summary: `실행기 끝: ${status} (${live.agents.map((a) => `${a.name} ${a.status}`).join(', ')})`, payload: { run_id: runId, status } });
    });
    // 로그는 끝난 뒤에도 잠시 보이게 메모리에 남긴다(최근 20개 실행)
    const keys = [...this.live.keys()];
    if (keys.length > 20) this.live.delete(keys[0]);
  }

  stop(runId: string) {
    const live = this.live.get(runId);
    const row = this.game.store.get('SELECT status FROM runs WHERE run_id = ?', runId);
    if (!row) throw new GameError('NOT_FOUND', `없는 실행: ${runId}`, 'GET /api/ops/runs에서 run_id를 확인하라.');
    if (row.status !== 'RUNNING' || !live) return this.get(runId);
    live.stopping = true;
    for (const c of live.children.values()) c.kill('SIGTERM');
    return this.get(runId);
  }

  /** 서버를 끌 때: 돌고 있는 실행기를 모두 멈춘다. */
  stopAll(): Promise<void> {
    const waits: Promise<void>[] = [];
    for (const live of this.live.values()) {
      live.stopping = true;
      for (const c of live.children.values()) {
        waits.push(new Promise((ok) => { c.once('exit', () => ok()); setTimeout(ok, 3000); }));
        c.kill('SIGTERM');
      }
    }
    return Promise.all(waits).then(() => undefined);
  }

  get(runId: string) {
    const r = this.game.store.get('SELECT * FROM runs WHERE run_id = ?', runId);
    if (!r) throw new GameError('NOT_FOUND', `없는 실행: ${runId}`, 'GET /api/ops/runs에서 run_id를 확인하라.');
    return this.out(r);
  }

  list(sessionId?: string) {
    const rows = sessionId
      ? this.game.store.all('SELECT * FROM runs WHERE session_id = ? ORDER BY started_at DESC LIMIT 50', sessionId)
      : this.game.store.all('SELECT * FROM runs ORDER BY started_at DESC LIMIT 50');
    return rows.map((r) => this.out(r));
  }

  private out(r: Record<string, unknown>) {
    const stats = json.parse<Record<string, any>>(r.stats, {});
    const live = this.live.get(String(r.run_id));
    const ids = json.parse<string[]>(r.agent_ids, []);
    const agents = live
      ? live.agents.map((a) => ({ ...a, log: [...a.log] }))
      : ((stats.agents as AgentRun[] | undefined) ?? ids.map((id) => ({ agent_id: id, name: null, pid: null, status: 'unknown', exit_code: null, result: null }))).map((a) => ({ ...a, log: [] }));
    const { agents: _a, ...settings } = stats;
    return {
      run_id: String(r.run_id), session_id: String(r.session_id), provider: String(r.provider), status: String(r.status),
      started_at: String(r.started_at), ended_at: (r.ended_at as string) ?? null, settings, agents,
    };
  }

}
