// 대시보드 실행기 연동(D-02, D-56): POST/DELETE /api/ops/runs. 실제로 실행기 자식 프로세스를 띄운다.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Running } from '../../server/src/app.ts';
import { RunManager } from '../../server/src/ops/runs.ts';
import { client, start } from '../helpers.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe('실행기 연동 /api/ops/runs', () => {
  let srv: Running;
  let c: ReturnType<typeof client>;
  before(async () => {
    // 공급자 키가 없는 서버 환경(호스트의 키가 새어 들어가지 않게 PATH와 HOME만)
    srv = await start({ runnerEnv: { PATH: process.env.PATH, HOME: process.env.HOME } });
    c = client(srv);
  });
  after(async () => { await srv.close(); });

  const waitRun = async (id: string, done: (s: string) => boolean, ms = 60_000) => {
    const t0 = Date.now();
    for (;;) {
      const r = (await c.op('GET', `/runs/${id}`)).body.data.run;
      if (done(r.status)) return r;
      if (Date.now() - t0 > ms) throw new Error(`실행 ${id}가 ${ms}ms 안에 끝나지 않았다: ${JSON.stringify(r)}`);
      await sleep(200);
    }
  };

  test('공급자 목록: 키가 없는 공급자는 쓸 수 없다고 나오고, 시작하면 409', async () => {
    const r = await c.op('GET', '/runs');
    assert.equal(r.status, 200);
    const p = Object.fromEntries(r.body.data.providers.map((x: any) => [x.id, x.available]));
    assert.deepEqual(p, { scripted: true, anthropic: false, openai: false });
    const a = await c.register('run-nokey');
    const sid = await c.session('m01', [{ id: a.id }], 3);
    const no = await c.op('POST', '/runs', { session_id: sid, provider: 'anthropic' });
    assert.equal(no.status, 409);
    assert.equal(no.body.error.code, 'PROVIDER_UNAVAILABLE');
    assert.equal((await c.op('POST', '/runs', { session_id: sid, provider: 'gemini' })).status, 400);
    assert.equal((await c.op('POST', '/runs', { session_id: sid, provider: 'scripted', max_calls: 0 })).status, 400);
    assert.equal((await c.op('POST', '/runs', { session_id: sid, provider: 'scripted', agent_ids: ['agt_nothere'] })).status, 400);
    assert.equal((await c.op('POST', '/sessions/' + sid + '/abort', { reason: '정리' })).status, 200);
    const ended = await c.op('POST', '/runs', { session_id: sid, provider: 'scripted' });
    assert.equal(ended.status, 409);
    assert.equal(ended.body.error.code, 'SESSION_STATE');
    assert.equal((await c.op('GET', '/runs/run_nothing')).status, 404);
  });

  test('스크립트 실행기 3개를 띄워 M04 세션을 끝낸다. 토큰은 새로 발급되고 이전 토큰은 막힌다. 같은 세션 두 번째 실행은 409', async () => {
    const team = [await c.register('run-a'), await c.register('run-b'), await c.register('run-c')];
    const sid = await c.session('m04', team.map((t) => ({ id: t.id })), 21);
    const r = await c.op('POST', '/runs', { session_id: sid, provider: 'scripted' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const run = r.body.data.run;
    assert.equal(run.status, 'RUNNING');
    assert.equal(run.agents.length, 3);
    assert.ok(run.agents.every((a: any) => Number.isInteger(a.pid)));
    assert.match(r.body.data.token_notice, /토큰/);
    assert.equal(JSON.stringify(r.body).includes('lpa_'), false, '새 토큰은 응답에 나오지 않는다');
    assert.equal((await c.agent(team[0].token).get('/world')).status, 401, '이전 토큰은 무효');
    const again = await c.op('POST', '/runs', { session_id: sid, provider: 'scripted' });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'RUN_ACTIVE');
    const done = await waitRun(run.run_id, (s) => s !== 'RUNNING');
    assert.equal(done.status, 'FINISHED', JSON.stringify(done.agents.map((a: any) => [a.status, a.log.slice(-3)])));
    assert.ok(done.agents.every((a: any) => a.status === 'passed' && a.exit_code === 0 && a.result?.passed === true));
    assert.ok(done.agents.some((a: any) => a.log.length > 0), '실행기 출력이 남는다');
    const s = (await c.op('GET', `/sessions/${sid}`)).body.data.session;
    assert.equal(s.state, 'COMPLETED');
    const ops = (await c.op('GET', `/sessions/${sid}/events?type=operator`)).body.data.events.map((e: any) => e.summary);
    assert.ok(ops.some((x: string) => x.startsWith('실행기 시작')));
    assert.ok(ops.some((x: string) => x.startsWith('실행기 끝: FINISHED')));
    const list = (await c.op('GET', `/runs?session=${sid}`)).body.data.runs;
    assert.equal(list.length, 1);
    assert.equal(list[0].status, 'FINISHED');
  });

  test('서버가 다시 뜨면 끝나지 않은 실행은 INTERRUPTED로 바뀐다', async () => {
    srv.store.run(`INSERT INTO runs (run_id, session_id, agent_ids, provider, status, started_at, stats) VALUES ('run_ghost', 'ses_0', '[]', 'scripted', 'RUNNING', ?, '{}')`, new Date().toISOString());
    new RunManager(srv.game, { serverUrl: () => srv.url });
    assert.equal((await c.op('GET', '/runs/run_ghost')).body.data.run.status, 'INTERRUPTED');
  });

  test('실행 중지: 자식 프로세스가 끝나고 STOPPED로 남는다', async () => {
    const a = await c.register('run-stop');
    const sid = await c.session('m02', [{ id: a.id }], 39);
    const r = await c.op('POST', '/runs', { session_id: sid, provider: 'scripted' });
    assert.equal(r.status, 201);
    const pid = r.body.data.run.agents[0].pid as number;
    assert.ok(alive(pid));
    const d = await c.op('DELETE', `/runs/${r.body.data.run.run_id}`);
    assert.equal(d.status, 200);
    const done = await waitRun(r.body.data.run.run_id, (s) => s !== 'RUNNING', 10_000);
    assert.equal(done.status, 'STOPPED');
    assert.equal(done.agents[0].status, 'stopped');
    assert.equal(alive(pid), false);
    assert.notEqual((await c.op('GET', `/sessions/${sid}`)).body.data.session.state, 'COMPLETED');
  });
});
