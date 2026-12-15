// Phase 1 API 통합 테스트: 실제 HTTP 서버(임시 포트)에 요청을 보낸다.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Running } from '../../server/src/app.ts';
import { isValid } from '../../shared/validate.ts';
import { client, OPERATOR_KEY, start } from '../helpers.ts';

describe('Phase 1: 인증, 세션, 세계 조회', () => {
  let srv: Running;
  let c: ReturnType<typeof client>;
  before(async () => { srv = await start(); c = client(srv); });
  after(async () => { await srv.close(); });

  test('TC-01 에이전트 등록: 201, 토큰은 응답에 한 번, DB에는 해시만', async () => {
    const r = await c.op('POST', '/agents', { display_name: 'Scout-01', provider: 'scripted', capability: '탐색 위주' });
    assert.equal(r.status, 201);
    const token = r.body.data.token as string;
    assert.match(token, /^lpa_/);
    assert.equal(r.body.data.agent.status, 'DISCONNECTED');
    assert.equal(r.body.data.agent.enabled, true);
    assert.ok(!('token_hash' in r.body.data.agent));
    const rows = JSON.stringify(srv.store.all('SELECT * FROM agents'));
    assert.ok(!rows.includes(token));
    const list = await c.op('GET', '/agents');
    assert.ok(!JSON.stringify(list.body).includes(token), '목록에 토큰이 다시 나오면 안 된다');
    assert.ok(!JSON.stringify(list.body).includes('token_hash'));
    const dup = await c.op('POST', '/agents', { display_name: 'Scout-01' });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'NAME_TAKEN');
    const bad = await c.op('POST', '/agents', { display_name: '' });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error.code, 'INVALID_REQUEST');
    assert.ok(Array.isArray(bad.body.error.details?.errors));
  });

  test('TC-02 올바른 토큰으로 조회: 200, 상태가 DISCONNECTED → CONNECTING → IDLE로 기록', async () => {
    const a = await c.register('Scout-02');
    const r = await c.agent(a.token).get('/world');
    assert.equal(r.status, 200);
    assert.equal(r.body.data.agent.id, a.id);
    assert.equal(r.body.data.agent.status, 'IDLE');
    assert.equal(r.body.data.session, null);
    assert.deepEqual(isValid('api/world.response', r.body.data).problems, [], '세션 없는 world 응답도 스키마와 같다');
    assert.match(String(r.body.meta.request_id), /^req_/);
    const logs = srv.store.all<{ summary: string }>("SELECT summary FROM event_logs WHERE agent_id = ? AND type = 'agent' ORDER BY event_id", a.id).map((x) => x.summary);
    assert.deepEqual(logs, ['상태 DISCONNECTED → CONNECTING', '상태 CONNECTING → IDLE']);
    const again = await c.agent(a.token).get('/world');
    assert.equal(again.status, 200);
    assert.equal(srv.store.all("SELECT 1 FROM event_logs WHERE agent_id = ? AND type = 'agent'", a.id).length, 2, '상태가 안 바뀌면 기록하지 않는다');
  });

  test('TC-03 / EX-01 인증 안 된 요청 거부와 기록(토큰은 남기지 않음)', async () => {
    const a = await c.register('Scout-03');
    const before = srv.store.all("SELECT 1 FROM event_logs WHERE type = 'auth'").length;
    const none = await c.send('GET', '/api/agent/world', null);
    assert.equal(none.status, 401);
    assert.equal(none.body.error.code, 'UNAUTHORIZED');
    assert.ok(none.body.error.hint);
    const wrong = await c.send('GET', '/api/agent/world', 'lpa_this-is-not-a-real-token');
    assert.equal(wrong.status, 401);
    const opKeyOnAgent = await c.send('GET', '/api/agent/world', OPERATOR_KEY);
    assert.equal(opKeyOnAgent.status, 401, '운영자 키로 에이전트 API를 쓸 수 없다');
    const agentOnOps = await c.send('GET', '/api/ops/agents', a.token);
    assert.equal(agentOnOps.status, 401, '에이전트 토큰으로 운영자 API를 쓸 수 없다');
    const noOps = await c.send('GET', '/api/ops/agents', null);
    assert.equal(noOps.status, 401);

    const rot = await c.op('POST', `/agents/${a.id}/rotate-token`);
    assert.equal(rot.status, 200);
    assert.equal((await c.agent(a.token).get('/world')).status, 401, '재발급 뒤 예전 토큰은 폐기');
    assert.equal((await c.agent(rot.body.data.token).get('/world')).status, 200);
    const dis = await c.op('POST', `/agents/${a.id}/disable`);
    assert.equal(dis.body.data.agent.enabled, false);
    assert.equal((await c.agent(rot.body.data.token).get('/world')).status, 401, '비활성화된 에이전트');

    const authLogs = srv.store.all<{ payload: string; ok: number; code: string }>("SELECT payload, ok, code FROM event_logs WHERE type = 'auth'");
    assert.equal(authLogs.length - before, 7);
    assert.ok(authLogs.every((l) => l.ok === 0 && l.code === 'UNAUTHORIZED'));
    const dump = JSON.stringify(srv.store.all('SELECT * FROM event_logs'));
    assert.ok(!dump.includes(a.token) && !dump.includes(rot.body.data.token) && !dump.includes('lpa_this-is-not'), '로그에 토큰이 없어야 한다');
  });

  test('TC-04 미션 참여: 세션 생성 → 시작 → mission 조회에 미션과 자리 정보', async () => {
    const a = await c.register('Scout-04');
    const sid = await c.session('m01', [{ id: a.id }], 11, false);
    const early = await c.agent(a.token).get('/mission');
    assert.equal(early.status, 409, '시작 전 세션은 보이지 않는다');
    assert.equal(early.body.error.code, 'NO_ACTIVE_SESSION');

    const st = await c.op('POST', `/sessions/${sid}/start`);
    assert.equal(st.status, 200);
    assert.equal(st.body.data.session.state, 'ACCEPTED');
    const r = await c.agent(a.token).get('/mission');
    assert.equal(r.status, 200);
    const d = r.body.data;
    assert.deepEqual(isValid('api/mission.response', d).problems, [], 'mission 응답이 스키마와 같다');
    assert.equal(d.session_id, sid);
    assert.equal(d.seed, 11);
    assert.equal(d.state, 'ACCEPTED');
    assert.equal(d.mission.id, 'm01');
    assert.deepEqual(d.mission.allowed_areas, ['forest']);
    assert.ok(d.mission.initial_info.length > 0);
    assert.equal(d.mission.submission_schema.type, 'object');
    assert.equal(d.slot.index, 1, '참가 자리는 1부터 (DATA_MODEL)');
    assert.equal(d.slot.role, 'explorer');
    assert.equal(d.slot.start_location, 'forest.landing');
    assert.equal(d.stages[0].status, 'active');
    assert.ok(d.stages.slice(1).every((s: { status: string }) => s.status === 'locked'));
    assert.deepEqual(d.limits, { actions_used: 0, actions_max: 150, submissions_used: 0, submissions_max: 3, proposals_used: 0, proposals_max: 4 });
    assert.equal(r.body.meta.session_tick, 0);

    const again = await c.op('POST', `/sessions/${sid}/start`);
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'SESSION_STATE');
  });

  test('TC-05 세계 상태 조회: 장소, 출구, 오브젝트, 인벤토리, 빛의 위상, 지도', async () => {
    const a = await c.register('Scout-05');
    const sid = await c.session('m01', [{ id: a.id }], 3);
    const r = await c.agent(a.token).get('/world');
    assert.equal(r.status, 200);
    const d = r.body.data;
    assert.deepEqual(isValid('api/world.response', d).problems, [], 'world 응답이 스키마와 같다');
    assert.equal(d.session.id, sid);
    assert.equal(d.session.state, 'ACCEPTED');
    assert.equal(d.location.id, 'forest.landing');
    assert.equal(d.location.area, 'forest');
    assert.ok(d.location.description.length > 0);
    const exits = Object.fromEntries(d.location.exits.map((e: { to: string; open: boolean }) => [e.to, e.open]));
    assert.deepEqual(exits, { 'forest.grove': true, 'forest.channel': true, 'harbor.pier': false });
    assert.ok(d.objects.some((o: { id: string }) => o.id === 'sun_prism'));
    for (const o of d.objects) assert.ok(o.name && o.summary && o.actions.length > 0);
    assert.deepEqual(d.inventory, []);
    assert.deepEqual(d.clues, []);
    assert.ok(['dawn', 'noon', 'dusk', 'night'].includes(d.environment.light_phase));
    assert.equal(d.area_map.locations.length, 5);
    assert.deepEqual(d.agents_here, []);
  });

  test('세션 규칙: 인원 범위, 다른 세션에 배정된 에이전트, 비활성 미션, 없는 대상', async () => {
    const a = await c.register('Busy-A');
    const b = await c.register('Busy-B');
    const solo = await c.op('POST', '/sessions', { mission_id: 'm04', participants: [{ agent_id: a.id }] });
    assert.equal(solo.status, 409);
    assert.equal(solo.body.error.code, 'CONDITION_NOT_MET');
    const sid = await c.session('m01', [{ id: a.id }]);
    const busy = await c.op('POST', '/sessions', { mission_id: 'm02', participants: [{ agent_id: a.id }] });
    assert.equal(busy.status, 409);
    assert.equal(busy.body.error.code, 'AGENT_BUSY');
    const ab = await c.op('POST', `/sessions/${sid}/abort`, { reason: '테스트' });
    assert.equal(ab.status, 200);
    const pair = await c.op('POST', '/sessions', { mission_id: 'm04', seed: 5, participants: [{ agent_id: a.id }, { agent_id: b.id, role: 'analyst' }] });
    assert.equal(pair.status, 201, '중단 뒤에는 새 세션에 넣을 수 있다');
    const slots = pair.body.data.participants.map((p: { slot: number; role: string }) => [p.slot, p.role]);
    assert.deepEqual(slots, [[1, 'explorer'], [2, 'analyst']]);
    const allowed = pair.body.data.participants.map((p: { allowed_areas: string[] }) => p.allowed_areas);
    assert.deepEqual(allowed, [['forest', 'harbor'], ['observatory']], 'M04 2인 자리별 허용 섬');

    const off = await c.op('PATCH', '/missions/m03', { enabled: false });
    assert.equal(off.status, 200);
    assert.equal(off.body.data.mission.enabled, false);
    const c3 = await c.register('Busy-C');
    const disabled = await c.op('POST', '/sessions', { mission_id: 'm03', participants: [{ agent_id: c3.id }] });
    assert.equal(disabled.body.error.code, 'CONDITION_NOT_MET');
    await c.op('PATCH', '/missions/m03', { enabled: true });

    assert.equal((await c.op('GET', '/agents/agt_nobody')).body.error.code, 'AGENT_NOT_FOUND', 'EX-02');
    assert.equal((await c.op('GET', '/agents/agt_nobody')).status, 404);
    assert.equal((await c.op('GET', '/sessions/ses_nothing')).status, 404);
    assert.equal((await c.op('PATCH', '/missions/m99', { enabled: true })).body.error.code, 'MISSION_NOT_FOUND');
    assert.equal((await c.op('POST', '/sessions', { mission_id: 'm01', participants: [{ agent_id: 'agt_ghost' }] })).body.error.code, 'AGENT_NOT_FOUND');
    assert.equal((await c.op('GET', '/no-such-thing')).body.error.code, 'NOT_FOUND');
    const detail = await c.op('GET', `/sessions/${pair.body.data.session.session_id}`);
    assert.ok(!JSON.stringify(detail.body).includes('token_hash'));
  });

  test('EX-03 종료된 세션: 상태는 ABORTED로 보이고, 행동 경로는 SESSION_CLOSED, 다시 시작 불가', async () => {
    const a = await c.register('Closed-01');
    const sid = await c.session('m01', [{ id: a.id }]);
    await c.op('POST', `/sessions/${sid}/abort`, {});
    const m = await c.agent(a.token).get('/mission');
    assert.equal(m.status, 200);
    assert.equal(m.body.data.state, 'ABORTED');
    assert.throws(() => srv.game.sessions.requireOpen(a.id), { code: 'SESSION_CLOSED' });
    const restart = await c.op('POST', `/sessions/${sid}/start`);
    assert.equal(restart.status, 409);
    assert.equal(restart.body.error.code, 'SESSION_STATE');
    const abortAgain = await c.op('POST', `/sessions/${sid}/abort`);
    assert.equal(abortAgain.body.error.code, 'SESSION_STATE');
    const fresh = await c.register('Closed-02');
    assert.throws(() => srv.game.sessions.requireOpen(fresh.id), { code: 'NO_ACTIVE_SESSION' });
  });

  test('history: 자기 기록만 최신순, limit·before로 나눠 받기, 잘못된 값은 400', async () => {
    const a = await c.register('Hist-01');
    const other = await c.register('Hist-02');
    await c.agent(other.token).get('/world');
    await c.session('m01', [{ id: a.id }]);
    await c.agent(a.token).get('/world');
    const all = await c.agent(a.token).get('/history?limit=100');
    assert.equal(all.status, 200);
    const ids = all.body.data.events.map((e: { id: number }) => e.id);
    assert.deepEqual(ids, [...ids].sort((x, y) => y - x), '최신순');
    assert.ok(all.body.data.events.length >= 3);
    const ownIds = new Set(srv.store.all<{ event_id: number }>('SELECT event_id FROM event_logs WHERE agent_id = ?', a.id).map((r) => r.event_id));
    assert.ok(ids.every((id: number) => ownIds.has(id)), '다른 에이전트 기록이 섞이면 안 된다');
    const page1 = await c.agent(a.token).get('/history?limit=2');
    assert.equal(page1.body.data.events.length, 2);
    const page2 = await c.agent(a.token).get(`/history?limit=2&before=${page1.body.data.next_before}`);
    assert.ok(page2.body.data.events.every((e: { id: number }) => e.id < page1.body.data.next_before));
    for (const q of ['limit=0', 'limit=101', 'limit=abc', 'before=-1']) {
      const bad = await c.agent(a.token).get(`/history?${q}`);
      assert.equal(bad.status, 400, q);
      assert.equal(bad.body.error.code, 'INVALID_REQUEST');
    }
  });

  test('요청 본문 오류: 깨진 JSON 400, 16KB 초과 413, JSON 아닌 형식은 스키마 오류', async () => {
    const broken = await c.send('POST', '/api/ops/agents', OPERATOR_KEY, '{"display_name": ');
    assert.equal(broken.status, 400);
    assert.equal(broken.body.error.code, 'INVALID_REQUEST');
    const big = await c.send('POST', '/api/ops/agents', OPERATOR_KEY, { display_name: 'Big', capability: 'x'.repeat(17 * 1024) });
    assert.equal(big.status, 413);
    assert.equal(big.body.error.code, 'PAYLOAD_TOO_LARGE');
    const text = await c.send('POST', '/api/ops/agents', OPERATOR_KEY, 'display_name=Text', { 'content-type': 'text/plain' });
    assert.equal(text.status, 400);
  });
});

test('요청 빈도 제한: 상한을 넘으면 429와 Retry-After, 다른 에이전트는 영향 없음', async () => {
  const srv = await start({ rateLimit: { limit: 3, windowMs: 60_000 } });
  try {
    const c = client(srv);
    const a = await c.register('Fast');
    const b = await c.register('Slow');
    for (let i = 0; i < 3; i++) assert.equal((await c.agent(a.token).get('/world')).status, 200);
    const r = await c.agent(a.token).get('/world');
    assert.equal(r.status, 429);
    assert.equal(r.body.error.code, 'RATE_LIMITED');
    assert.ok(Number(r.body.error.details?.retry_after_ms) > 0);
    assert.ok(Number(r.headers.get('retry-after')) >= 1);
    assert.equal((await c.agent(b.token).get('/world')).status, 200);
  } finally { await srv.close(); }
});

test('TC-15 재시작 후 유지: 파일 DB로 껐다 켜도 에이전트, 세션, 위치, 기록, 운영자 키가 그대로', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'loopland-db-'));
  const dbPath = join(dir, 'loopland.db');
  try {
    const first = await start({ dbPath, operatorKey: undefined });
    const opKey = first.operator.generated!;
    assert.match(opKey, /^lpo_/);
    const send = async (base: string, method: string, path: string, token: string, body?: unknown) => {
      const r = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    };
    const reg = await send(first.url, 'POST', '/api/ops/agents', opKey, { display_name: 'Persist' });
    const token = reg.body.data.token;
    const ses = await send(first.url, 'POST', '/api/ops/sessions', opKey, { mission_id: 'm01', seed: 99, participants: [{ agent_id: reg.body.data.agent.agent_id }] });
    const sid = ses.body.data.session.session_id;
    await send(first.url, 'POST', `/api/ops/sessions/${sid}/start`, opKey);
    const w1 = await send(first.url, 'GET', '/api/agent/world', token);
    const h1 = await send(first.url, 'GET', '/api/agent/history', token);
    await first.close();

    const second = await start({ dbPath, operatorKey: undefined });
    try {
      assert.equal(second.operator.generated, null, '재시작 때 운영자 키를 새로 만들지 않는다');
      const w2 = await send(second.url, 'GET', '/api/agent/world', token);
      assert.equal(w2.status, 200, '토큰이 재시작 뒤에도 유효');
      assert.equal(w2.body.data.session.id, sid);
      assert.equal(w2.body.data.location.id, w1.body.data.location.id);
      assert.equal(w2.body.data.environment.light_phase, w1.body.data.environment.light_phase);
      assert.deepEqual(w2.body.data.objects, w1.body.data.objects);
      const m2 = await send(second.url, 'GET', '/api/agent/mission', token);
      assert.equal(m2.body.data.seed, 99);
      assert.equal(m2.body.data.state, 'ACCEPTED');
      const h2 = await send(second.url, 'GET', '/api/agent/history?limit=100', token);
      const oldIds = h1.body.data.events.map((e: { id: number }) => e.id);
      const newIds = new Set(h2.body.data.events.map((e: { id: number }) => e.id));
      assert.ok(oldIds.every((id: number) => newIds.has(id)), '이전 기록이 남아 있다');
      assert.equal((await send(second.url, 'GET', '/api/ops/agents', opKey)).status, 200, '처음 만든 운영자 키가 계속 유효');
    } finally { await second.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
