// Phase 5 Operator API 테스트: 개요, 콘텐츠, 세션 로그(필터·페이지), 기록, 갤러리와 메모, 9-5 지표, 세계 초기화, 쿼리·본문 검사.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Running } from '../../server/src/app.ts';
import { LooplandClient } from '../../runner/src/client.ts';
import { runScripted } from '../../runner/src/providers/scripted/index.ts';
import { client, start, OPERATOR_KEY } from '../helpers.ts';

describe('Phase 5: 대시보드용 Operator API', () => {
  let srv: Running;
  let c: ReturnType<typeof client>;
  /** m01을 끝까지 푼 세션, m04 2인 진행 중 세션 */
  let done: string;
  let doneAgent: { id: string; token: string };
  before(async () => {
    srv = await start();
    c = client(srv);
    doneAgent = await c.register('p5-solo');
    done = await c.session('m01', [{ id: doneAgent.id }], 7);
    const r = await runScripted(new LooplandClient({ baseUrl: srv.url, token: doneAgent.token }), () => {}, { pollMs: 20, maxPolls: 500 });
    assert.ok(r.passed, JSON.stringify(r));
  });
  after(async () => { await srv.close(); });

  const act = (token: string, action: string, target?: string) =>
    c.agent(token).post('/action', { action, ...(target ? { target } : {}) }, { 'idempotency-key': randomUUID() });

  test('운영자 키 없이는 새 경로도 401', async () => {
    for (const p of ['/overview', '/content', '/archive', '/gallery', '/metrics', `/sessions/${done}/events`]) {
      const r = await c.send('GET', `/api/ops${p}`, null);
      assert.equal(r.status, 401, p);
    }
    const r = await c.send('POST', '/api/ops/world/reset', 'lpa_not_operator', { confirm: 'RESET' });
    assert.equal(r.status, 401);
  });

  test('GET /overview: 수치 4개, 진행 중 탐험, 최근 발견, 미션 카드, 연대기', async () => {
    const [x, y] = [await c.register('p5-ov-a'), await c.register('p5-ov-b')];
    const sid = await c.session('m04', [{ id: x.id }, { id: y.id }], 3);
    await act(x.token, 'INSPECT', 'bridge_debris');
    const r = await c.op('GET', '/overview');
    assert.equal(r.status, 200);
    const d = r.body.data;
    assert.deepEqual(Object.keys(d.stats).sort(), ['active_sessions', 'completed_missions', 'connected_agents', 'discoveries_today']);
    assert.equal(d.stats.active_sessions, 1);
    assert.equal(d.stats.completed_missions, 1);
    assert.ok(d.stats.connected_agents >= 2, '방금 요청한 에이전트는 접속 중');
    assert.ok(d.stats.discoveries_today >= 3, 'm01 단서·결과물·세계 변화가 오늘 발견에 들어간다');
    const row = d.sessions.find((s: { session_id: string }) => s.session_id === sid);
    assert.ok(row);
    assert.equal(row.mission_title, srv.game.missions.def('m04').title);
    assert.equal(row.participants.length, 2);
    assert.deepEqual(row.participants.map((p: { name: string }) => p.name), ['p5-ov-a', 'p5-ov-b']);
    assert.equal(row.stages.total, srv.game.missions.def('m04').stages.length);
    assert.ok(!d.sessions.some((s: { session_id: string }) => s.session_id === done), '끝난 세션은 진행 중 표에 없다');
    assert.ok(d.recent.length > 0 && d.recent.length <= 10);
    assert.ok(d.recent.some((e: { kind: string }) => e.kind === 'world_change'));
    assert.ok(d.recent.some((e: { kind: string }) => e.kind === 'artifact'));
    for (let i = 1; i < d.recent.length; i++) assert.ok(d.recent[i - 1].at >= d.recent[i].at, '최근 것이 먼저');
    assert.equal(d.missions.length, 5);
    assert.deepEqual(d.chronicle.map((e: { flag: string }) => e.flag), ['forest.stream_restored']);
    await c.op('POST', `/sessions/${sid}/abort`, { reason: '테스트 정리' });
  });

  test('GET /content: 지도 좌표가 있는 지역·장소·통로와 오브젝트 30개', async () => {
    const r = await c.op('GET', '/content');
    const d = r.body.data;
    assert.equal(d.areas.length, 3);
    assert.ok(d.areas.every((a: { center: { x: number } }) => typeof a.center.x === 'number'));
    assert.equal(d.locations.length, 13);
    assert.ok(d.locations.every((l: { x: number; y: number }) => Number.isFinite(l.x) && Number.isFinite(l.y)));
    assert.equal(d.routes.length, 3);
    assert.equal(d.objects.length, 30);
    assert.ok(d.objects.every((o: { area: string }) => ['forest', 'harbor', 'observatory'].includes(o.area)));
    assert.ok(d.items.length > 0 && d.recipes.length > 0 && d.clues.length > 0);
    assert.equal(d.hash, srv.game.content.hash);
  });

  test('GET /sessions/:id: 결과물과 단서 최초 발견이 붙는다', async () => {
    const r = await c.op('GET', `/sessions/${done}`);
    const d = r.body.data;
    assert.equal(d.session.state, 'COMPLETED');
    assert.equal(d.artifacts.length, 1);
    assert.equal(d.artifacts[0].kind, 'expedition_record');
    assert.equal(d.artifacts[0].passed, true);
    assert.ok(d.discoveries.length > 0);
    assert.ok(d.discoveries.every((x: { agent_name: string }) => x.agent_name === 'p5-solo'));
  });

  test('GET /sessions/:id/events: 처음엔 최근 것, after로 이어 받기, before로 과거, 필터', async () => {
    const all = (await c.op('GET', `/sessions/${done}/events?limit=1000`)).body.data;
    assert.equal(all.more, false);
    const ids = all.events.map((e: { event_id: number }) => e.event_id);
    assert.deepEqual(ids, [...ids].sort((a: number, b: number) => a - b), '오름차순');
    assert.ok(all.events.length > 10);
    // 최근 5개
    const last5 = (await c.op('GET', `/sessions/${done}/events?limit=5`)).body.data;
    assert.deepEqual(last5.events.map((e: { event_id: number }) => e.event_id), ids.slice(-5));
    assert.equal(last5.more, true);
    // 그 앞 5개
    const prev = (await c.op('GET', `/sessions/${done}/events?limit=5&before=${ids[ids.length - 5]}`)).body.data;
    assert.deepEqual(prev.events.map((e: { event_id: number }) => e.event_id), ids.slice(-10, -5));
    // after: 이어 받기
    const next = (await c.op('GET', `/sessions/${done}/events?after=${ids[2]}&limit=3`)).body.data;
    assert.deepEqual(next.events.map((e: { event_id: number }) => e.event_id), ids.slice(3, 6));
    assert.equal(next.direction, 'after');
    // 필터: 행동 종류, 성공 여부, 에이전트, 대상
    const moves = (await c.op('GET', `/sessions/${done}/events?type=action&action=MOVE&ok=true&agent=${doneAgent.id}`)).body.data.events;
    assert.ok(moves.length > 0);
    assert.ok(moves.every((e: { action: string; ok: boolean; agent_name: string }) => e.action === 'MOVE' && e.ok && e.agent_name === 'p5-solo'));
    const sluice = (await c.op('GET', `/sessions/${done}/events?target=sluice_gate`)).body.data.events;
    assert.ok(sluice.every((e: { target: string }) => e.target === 'sluice_gate'));
    // 거부된 행동만 고르기
    const x = await c.register('p5-ev');
    const sid = await c.session('m01', [{ id: x.id }], 2);
    await act(x.token, 'INSPECT', 'no_such_thing');
    await act(x.token, 'INSPECT', 'sun_prism');
    const bad = (await c.op('GET', `/sessions/${sid}/events?ok=false`)).body.data.events;
    assert.equal(bad.length, 1);
    assert.equal(bad[0].code, 'OBJECT_NOT_FOUND');
    await c.op('POST', `/sessions/${sid}/abort`, {});
  });

  test('세션 로그 쿼리 검사: 모르는 키, 잘못된 값, after와 before 함께, 없는 세션', async () => {
    for (const q of ['?limit=0', '?limit=1001', '?after=-1', '?ok=yes', '?agent=bob', '?type=chat', '?foo=1', `?after=1&before=9`, '?limit=1&limit=2']) {
      const r = await c.op('GET', `/sessions/${done}/events${q}`);
      assert.equal(r.status, 400, q);
      assert.equal(r.body.error.code, 'INVALID_REQUEST', q);
    }
    const r = await c.op('GET', '/sessions/ses_nothere/events');
    assert.equal(r.status, 404);
    assert.equal(r.body.error.code, 'SESSION_NOT_FOUND');
  });

  test('GET /archive: 끝난 세션만, 평가와 수치', async () => {
    const d = (await c.op('GET', '/archive')).body.data;
    assert.ok(d.sessions.length >= 1);
    assert.ok(d.sessions.every((s: { state: string }) => ['COMPLETED', 'ABORTED'].includes(s.state)));
    const row = d.sessions.find((s: { session_id: string }) => s.session_id === done);
    assert.equal(row.passed, true);
    assert.equal(row.artifacts, 1);
    assert.ok(row.actions > 0);
    assert.equal(row.stages.done, row.stages.total);
    assert.equal(row.participants[0].name, 'p5-solo');
  });

  test('GET /gallery와 PATCH /gallery/:id 메모', async () => {
    const g = (await c.op('GET', '/gallery')).body.data.artifacts;
    assert.ok(g.length >= 1);
    const art = g.find((a: { session_id: string }) => a.session_id === done);
    assert.equal(art.creators[0].name, 'p5-solo');
    assert.equal(art.operator_note, '');
    assert.equal((await c.op('GET', '/gallery?kind=device')).body.data.artifacts.length, 0);
    assert.equal((await c.op('GET', `/gallery?session=${done}`)).body.data.artifacts.length, 1);
    assert.equal((await c.op('GET', '/gallery?kind=Bad-Kind')).status, 400);
    const memo = '<b>물길</b> 보고가 깔끔하다';
    const p = await c.op('PATCH', `/gallery/${art.artifact_id}`, { operator_note: memo });
    assert.equal(p.status, 200);
    assert.equal(p.body.data.artifact.operator_note, memo, '메모는 글자 그대로 저장(화면에서 이스케이프)');
    assert.equal((await c.op('GET', '/gallery')).body.data.artifacts.find((a: { artifact_id: string }) => a.artifact_id === art.artifact_id).operator_note, memo);
    // 지우기, 검사, 없는 것
    assert.equal((await c.op('PATCH', `/gallery/${art.artifact_id}`, { operator_note: '' })).body.data.artifact.operator_note, '');
    assert.equal((await c.op('PATCH', `/gallery/${art.artifact_id}`, { operator_note: 'x'.repeat(1001) })).status, 400);
    assert.equal((await c.op('PATCH', `/gallery/${art.artifact_id}`, { note: 'x' })).status, 400);
    const nf = await c.op('PATCH', '/gallery/art_nothere', { operator_note: 'x' });
    assert.equal(nf.status, 404);
    assert.equal(nf.body.error.code, 'NOT_FOUND');
    const log = srv.game.logger.recent(20, ['operator']).find((e) => e.summary.startsWith('결과물 메모'));
    assert.ok(log, '메모 수정은 운영자 로그에 남는다');
    assert.ok(!JSON.stringify(log.payload).includes('물길'), '로그에는 메모 본문 대신 길이만');
  });

  test('GET /metrics: 9-5 지표(완료, 행동 다양성, 미탐험 비율, 공유, 거부 비율, 결과물 유효성)', async () => {
    const one = (await c.op('GET', `/metrics?session=${done}`)).body.data;
    assert.equal(one.sessions.length, 1);
    const m = one.sessions[0];
    assert.equal(m.completed, true);
    assert.ok(m.actions.kinds_used >= 3);
    assert.ok(m.actions.kinds_used <= m.actions.kinds_available);
    assert.equal(m.exploration.locations, 5, 'm01은 유리숲 5곳');
    assert.ok(m.exploration.visited >= 3);
    assert.equal(m.exploration.unvisited_ratio, Math.round(((5 - m.exploration.visited) / 5) * 1000) / 1000);
    assert.equal(m.requests.rejected, 0);
    assert.equal(m.artifacts.validity, 1);
    assert.equal(m.collaboration.multi_agent, false);
    assert.equal(m.agents[0].name, 'p5-solo');
    // 메시지와 거부가 있는 2인 세션
    const [x, y] = [await c.register('p5-mx'), await c.register('p5-my')];
    const sid = await c.session('m04', [{ id: x.id }, { id: y.id }], 5);
    await act(x.token, 'INSPECT', 'bridge_debris');
    const clue = (await c.agent(x.token).get('/world')).body.data.clues[0].id;
    await c.agent(x.token).post('/message', { to: y.id, type: 'discovery', text: '잔해 자국', clues: [clue] }, { 'idempotency-key': randomUUID() });
    await act(y.token, 'INSPECT', 'no_such_thing');
    const mm = (await c.op('GET', `/metrics?session=${sid}`)).body.data.sessions[0];
    assert.equal(mm.sharing.messages, 1);
    assert.equal(mm.sharing.clues_shared, 1);
    assert.equal(mm.requests.total, 3);
    assert.equal(mm.requests.rejected, 1);
    assert.equal(mm.requests.reject_rate, 0.333);
    assert.equal(mm.collaboration.multi_agent, true);
    assert.equal(mm.agents.find((a: { name: string }) => a.name === 'p5-my').rejected, 1);
    // 전체 합계
    const all = (await c.op('GET', '/metrics')).body.data;
    assert.ok(all.sessions.length >= 2);
    assert.ok(all.totals.completed >= 1);
    assert.ok(all.totals.messages >= 1);
    assert.equal((await c.op('GET', '/metrics?session=bad')).status, 400);
    assert.equal((await c.op('GET', '/metrics?session=ses_00000000')).status, 404);
    await c.op('POST', `/sessions/${sid}/abort`, {});
  });

  test('POST /world/reset: 확인 문구 필요, 진행 중 세션이 있으면 409, 끝나면 플래그·기록을 비운다', async () => {
    assert.ok(srv.game.world.global().flags.includes('forest.stream_restored'));
    for (const b of [{}, { confirm: 'reset' }, { confirm: 'RESET', extra: 1 }]) {
      const r = await c.op('POST', '/world/reset', b);
      assert.equal(r.status, 400, JSON.stringify(b));
    }
    const x = await c.register('p5-reset');
    const sid = await c.session('m01', [{ id: x.id }], 9);
    const busy = await c.op('POST', '/world/reset', { confirm: 'RESET' });
    assert.equal(busy.status, 409);
    assert.equal(busy.body.error.code, 'SESSION_STATE');
    assert.deepEqual(busy.body.error.details?.sessions, [sid]);
    assert.ok(srv.game.world.global().flags.length > 0, '거부되면 그대로');
    await c.op('POST', `/sessions/${sid}/abort`, {});
    const ok = await c.op('POST', '/world/reset', { confirm: 'RESET' });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.data.cleared_flags, ['forest.stream_restored']);
    assert.deepEqual(ok.body.data.global.flags, []);
    assert.deepEqual((await c.op('GET', '/world')).body.data.global, { flags: [], chronicle: [], memorial: null });
    assert.deepEqual((await c.op('GET', '/overview')).body.data.chronicle, []);
    // 기록·결과물은 남는다
    assert.equal((await c.op('GET', `/gallery?session=${done}`)).body.data.artifacts.length, 1);
    const ev = srv.game.logger.recent(5, ['world_change'])[0];
    assert.equal(ev.target, 'reset');
  });

  test('운영자 키는 Bearer로만: 쿼리 문자열 키는 받지 않는다', async () => {
    const r = await fetch(`${srv.url}/api/ops/overview?token=${OPERATOR_KEY}`);
    assert.equal(r.status, 401);
  });
});
