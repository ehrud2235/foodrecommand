// Phase 3 API 통합 테스트: 여러 에이전트 한 세션, 메시지 수신자, 단서 공유, 동시 행동, 오류 격리.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Running } from '../../server/src/app.ts';
import { client, start, type Reply } from '../helpers.ts';

describe('Phase 3: 여러 에이전트와 메시지', () => {
  let srv: Running;
  let c: ReturnType<typeof client>;
  before(async () => { srv = await start(); c = client(srv); });
  after(async () => { await srv.close(); });

  type Who = { id: string; token: string };
  const key = () => ({ 'idempotency-key': randomUUID() });
  const act = (w: Who, action: string, target?: string, params?: Record<string, unknown>): Promise<Reply> =>
    c.agent(w.token).post('/action', { action, ...(target ? { target } : {}), ...(params ? { params } : {}) }, key());
  const msg = (w: Who, body: Record<string, unknown>, extra = key()): Promise<Reply> => c.agent(w.token).post('/message', body, extra);
  const world = async (w: Who) => (await c.agent(w.token).get('/world')).body.data;
  const mission = async (w: Who) => (await c.agent(w.token).get('/mission')).body.data;

  async function team(prefix: string, n: number, missionId = 'm04', seed = 1) {
    const ws: Who[] = [];
    for (let i = 0; i < n; i++) ws.push(await c.register(`${prefix}-${i}`));
    const sid = await c.session(missionId, ws, seed);
    return { ws, sid };
  }

  test('TC-10 여러 에이전트 한 세션: 자리별 섬·시작 위치, 위치·인벤토리·단서가 따로', async () => {
    const { ws: [a, b, x] } = await team('tc10', 3);
    const ma = await mission(a); const mb = await mission(b); const mx = await mission(x);
    assert.deepEqual([ma.slot.allowed_areas, mb.slot.allowed_areas, mx.slot.allowed_areas], [['forest'], ['harbor'], ['observatory']]);
    assert.deepEqual([ma.slot.index, mb.slot.index, mx.slot.index], [1, 2, 3]);
    assert.equal(ma.participants.length, 2);
    assert.deepEqual([(await world(a)).location.id, (await world(b)).location.id, (await world(x)).location.id], ['forest.landing', 'harbor.pier', 'observatory.lift']);
    // 자리 밖 섬으로는 못 간다
    const cross = await act(a, 'MOVE', 'harbor.pier');
    assert.equal(cross.status, 403);
    assert.equal(cross.body.error.code, 'AREA_NOT_ALLOWED');
    // 각자 조사한 단서는 자기 것만
    assert.equal((await act(a, 'INSPECT', 'bridge_debris')).status, 200);
    assert.equal((await act(b, 'INSPECT', 'harbor_clock')).status, 200);
    assert.deepEqual((await world(a)).clues.map((cl: { type: string }) => cl.type), ['wreck_mark']);
    assert.deepEqual((await world(b)).clues.map((cl: { type: string }) => cl.type), ['clock_drift']);
    assert.deepEqual((await world(x)).clues, []);
    // 다른 섬 오브젝트는 여기 없다
    const far = await act(x, 'INSPECT', 'harbor_ledger');
    assert.equal(far.body.error.code, 'OBJECT_NOT_HERE');
    // 같은 장소에 있는 동료만 agents_here에 보인다
    assert.deepEqual((await world(a)).agents_here, []);
    // 인원 범위 밖이면 세션을 만들 수 없다
    const solo = await c.register('tc10-solo');
    const r = await c.op('POST', '/sessions', { mission_id: 'm04', participants: [{ agent_id: solo.id }] });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'CONDITION_NOT_MET');
  });

  test('TC-11 / EX-08 메시지 수신자: 지정 상대만, all은 같은 세션 전원, 다른 세션은 못 받고 403', async () => {
    const { ws: [a, b, x] } = await team('tc11', 3);
    const [d] = (await team('tc11-other', 2, 'm04', 2)).ws;
    const one = await msg(a, { to: b.id, type: 'text', text: '항구 기록 찾으면 알려 줘' });
    assert.equal(one.status, 200);
    assert.deepEqual(one.body.data.delivered_to, [b.id]);
    const all = await msg(a, { to: 'all', type: 'text', text: '모두 안녕' });
    assert.deepEqual(all.body.data.delivered_to.sort(), [b.id, x.id].sort());
    const inboxB = (await mission(b)).inbox;
    const inboxX = (await mission(x)).inbox;
    const inboxD = (await mission(d)).inbox;
    assert.deepEqual(inboxB.map((m: { text: string }) => m.text), ['항구 기록 찾으면 알려 줘', '모두 안녕']);
    assert.deepEqual(inboxX.map((m: { text: string }) => m.text), ['모두 안녕']);
    assert.deepEqual(inboxD, []);
    assert.ok(inboxB.every((m: { untrusted: boolean; from: string }) => m.untrusted === true && m.from === a.id));
    assert.equal(inboxB[0].unread, true);
    assert.equal((await mission(b)).inbox[0].unread, false, '한 번 조회하면 읽음');
    assert.deepEqual((await mission(a)).inbox, [], '보낸 사람 받은함에는 없다');
    // 다른 세션 에이전트, 없는 id: 같은 거부(존재를 알리지 않는다)
    for (const to of [d.id, 'agt_nobody00']) {
      const r = await msg(a, { to, type: 'text', text: '들리니?' });
      assert.equal(r.status, 403);
      assert.equal(r.body.error.code, 'RECIPIENT_NOT_IN_SESSION');
      assert.ok(!JSON.stringify(r.body.error).includes(d.id) || to === d.id, '다른 세션 참가자 목록을 알리지 않는다');
    }
    assert.equal((await mission(d)).inbox.length, 0);
    const self = await msg(a, { to: a.id, type: 'text', text: '나에게' });
    assert.equal(self.status, 400);
    // 형식: discovery에는 단서, text에는 글
    assert.equal((await msg(a, { to: b.id, type: 'discovery' })).status, 400);
    assert.equal((await msg(a, { to: b.id, type: 'text' })).status, 400);
    assert.equal((await msg(a, { to: b.id, type: 'text', text: 'x'.repeat(1001) })).status, 400);
    const rows = srv.store.all("SELECT recipient_id FROM messages WHERE sender_id = ?", a.id);
    assert.equal(rows.length, 2, '거부된 메시지는 저장하지 않는다');
  });

  test('단서 공유: 받는 쪽 지식에 복사, 처음 발견자 유지, 내가 가진 단서만, 같은 키 재전송은 한 번만', async () => {
    const { ws: [a, b] } = await team('share', 2);
    await act(a, 'INSPECT', 'bridge_debris');
    const mine = (await world(a)).clues[0];
    const notMine = await msg(b, { to: a.id, type: 'discovery', clues: [mine.id] });
    assert.equal(notMine.status, 404);
    assert.equal(notMine.body.error.code, 'CLUE_NOT_FOUND');
    const k = key();
    const r = await msg(a, { to: b.id, type: 'discovery', text: '잔해 흔적', clues: [mine.id] }, k);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.data.shared_clues, [mine.id]);
    assert.equal(r.body.data.new_copies, 1);
    const again = await msg(a, { to: b.id, type: 'discovery', text: '잔해 흔적', clues: [mine.id] }, k);
    assert.equal(again.body.meta.replayed, true);
    assert.equal(again.body.data.message_id, r.body.data.message_id);
    const clB = (await world(b)).clues;
    assert.equal(clB.length, 1);
    assert.equal(clB[0].type, 'wreck_mark');
    assert.notEqual(clB[0].id, mine.id, '받는 쪽은 자기 사본 id');
    assert.equal(clB[0].from, a.id);
    assert.equal(clB[0].found_by, a.id);
    assert.deepEqual(clB[0].data, mine.data);
    // 받은함에는 받는 쪽 사본 id가 보인다(그 id로 조합·제출·전달 가능)
    assert.deepEqual((await mission(b)).inbox[0].clues, [clB[0].id]);
    // 다시 보내도 같은 내용은 또 복사하지 않는다
    const dup = await msg(a, { to: b.id, type: 'discovery', clues: [mine.id] });
    assert.equal(dup.body.data.new_copies, 0);
    assert.equal((await world(b)).clues.length, 1);
    // 받은 단서를 되돌려 보내도 처음 발견자는 그대로
    const back = await msg(b, { to: a.id, type: 'discovery', clues: [clB[0].id] });
    assert.equal(back.body.data.new_copies, 0, '보낸 사람이 원래 가진 단서');
    assert.equal(srv.store.all("SELECT 1 FROM messages WHERE sender_id = ?", a.id).length, 2, '재전송은 메시지를 새로 만들지 않는다');
    // 메시지는 행동 수에 들어가지 않는다
    assert.equal((await mission(a)).limits.actions_used, 1);
  });

  test('단서 조합: 출항 기록 + 시계 오차 → 보정된 출항 시각, 단서는 남고, 다른 조합은 NO_RECIPE', async () => {
    const { ws: [a, b], sid } = await team('combine', 3, 'm04', 7);
    await act(b, 'INSPECT', 'harbor_ledger');
    const ledger = (await world(b)).clues[0];
    const lone = await act(b, 'COMBINE', undefined, { inputs: [{ clue: ledger.id }] });
    assert.equal(lone.body.error.code, 'NO_RECIPE');
    const mixed = await act(b, 'COMBINE', undefined, { inputs: [{ clue: ledger.id }, { item: 'gear', quantity: 1 }] });
    assert.equal(mixed.body.error.code, 'NO_RECIPE');
    const other = await act(b, 'COMBINE', undefined, { inputs: [{ clue: ledger.id }, { clue: 'clu_nothere0' }] });
    assert.equal(other.body.error.code, 'CLUE_NOT_FOUND');
    await act(b, 'INSPECT', 'harbor_clock');
    const drift = (await world(b)).clues.find((cl: { type: string }) => cl.type === 'clock_drift');
    const ok = await act(b, 'COMBINE', undefined, { inputs: [{ clue: drift.id }, { clue: ledger.id }] });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.discoveries[0].type, 'corrected_departure');
    const v = srv.game.sessions.get(sid).variant as { times: { ship_passed: string }; ledger_time: string; drift: number };
    const corrected = (await world(b)).clues.find((cl: { type: string }) => cl.type === 'corrected_departure');
    assert.equal(corrected.data.time, v.times.ship_passed);
    assert.ok(ok.body.data.result.summary.includes(v.ledger_time) && ok.body.data.result.summary.includes(`${v.drift}분`));
    assert.equal((await world(b)).clues.length, 3, '입력 단서는 그대로 남는다');
    const twice = await act(b, 'COMBINE', undefined, { inputs: [{ clue: ledger.id }, { clue: drift.id }] });
    assert.match(twice.body.data.result.summary, /이미 알고 있는 내용/);
    assert.equal((await world(b)).clues.length, 3);
    // 단계: 보정만으로는 아직(1단계 수집이 먼저)
    const st = (await mission(a)).stages;
    assert.equal(st[0].status, 'active');
  });

  test('M04 제출 평가: 보정 안 한 시각·순서·원인·증거(한 명만 찾은 단서) 각각 반려', async () => {
    const { ws: [a, b, x], sid } = await team('m04eval', 3, 'm04', 9);
    await act(a, 'INSPECT', 'bridge_debris');
    await act(b, 'INSPECT', 'harbor_ledger');
    await act(b, 'INSPECT', 'harbor_clock');
    await act(x, 'MOVE', 'observatory.archive');
    await act(x, 'INSPECT', 'observer_logbook');
    await act(x, 'MOVE', 'observatory.lift');
    await act(x, 'MOVE', 'observatory.gallery');
    await act(x, 'INSPECT', 'silent_bell');
    const wb = await world(b);
    const t = (w: { clues: { type: string; id: string }[] }, type: string) => w.clues.find((cl) => cl.type === type)!.id;
    await act(b, 'COMBINE', undefined, { inputs: [{ clue: t(wb, 'harbor_departure') }, { clue: t(wb, 'clock_drift') }] });
    for (const [from, to] of [[a, b], [x, b], [b, a]] as const) {
      const ids = (await world(from)).clues.filter((cl: { from: string }) => cl.from === 'self').map((cl: { id: string }) => cl.id);
      assert.equal((await msg(from, { to: to.id, type: 'discovery', clues: ids })).status, 200);
    }
    const st = (await mission(b)).stages;
    assert.deepEqual(st.map((s: { status: string }) => s.status), ['done', 'done', 'done', 'active']);
    const v = srv.game.sessions.get(sid).variant as { cause: string; times: Record<string, string>; ledger_time: string };
    const right = Object.entries(v.times).map(([event, time]) => ({ event, time })).sort((p, q) => p.time.localeCompare(q.time));
    const w = await world(b);
    const evidence = ['corrected_departure', 'wreck_mark', 'bell_time'].map((ty) => t(w, ty));
    const sub = (answer: Record<string, unknown>) => c.agent(b.token).post('/submit', { answer }, key());
    type Crit = { id: string; result: string; note?: string };
    const criteria = (r: Reply): Crit[] => (r.body.error.details as { evaluation: { criteria: Crit[] } }).evaluation.criteria;
    const crit = (r: Reply, id: string) => criteria(r).find((cr) => cr.id === id)!.result;
    // 1. 보정하지 않은 장부 시각
    const raw = right.map((e) => (e.event === 'ship_passed' ? { ...e, time: v.ledger_time } : e)).sort((p, q) => p.time.localeCompare(q.time));
    const r1 = await sub({ timeline: raw, cause: v.cause, evidence });
    assert.equal(r1.status, 422);
    assert.equal(crit(r1, 'goal'), 'fail');
    assert.equal(crit(r1, 'cause'), 'pass');
    // 2. 시각은 맞지만 순서가 거꾸로 + 원인 틀림 + 한 명이 찾은 단서만
    const wrongCause = ['gust_rope', 'mast_strike', 'resin_fire'].find((x2) => x2 !== v.cause);
    const r2 = await sub({ timeline: [...right].reverse(), cause: wrongCause, evidence: [t(w, 'corrected_departure'), t(w, 'clock_drift')] });
    assert.equal(r2.status, 422);
    assert.equal(crit(r2, 'goal'), 'fail');
    assert.match(criteria(r2)[0].note!, /시간순/);
    assert.equal(crit(r2, 'cause'), 'fail');
    assert.equal(crit(r2, 'evidence'), 'fail');
    assert.equal(r2.body.error.details!.submissions_left, 1);
    // 3. 맞는 답
    const r3 = await sub({ timeline: right, cause: v.cause, evidence });
    assert.equal(r3.status, 200, JSON.stringify(r3.body));
    assert.equal(r3.body.data.state, 'COMPLETED');
    // 다른 참가자도 완료를 본다
    assert.equal((await mission(a)).state, 'COMPLETED');
    assert.equal((await world(x)).agent.status, 'COMPLETED');
    const art = srv.store.get<{ kind: string; content: string }>('SELECT kind, content FROM artifacts WHERE session_id = ?', sid)!;
    assert.equal(art.kind, 'reconstruction');
    assert.deepEqual(JSON.parse(art.content).timeline, right);
    // 기념 명판: 다음 세션 유리숲 착륙장에 보이고, 재구성을 보여 준다
    const [n1] = (await team('memorial', 1, 'm01', 1)).ws;
    const objs = (await world(n1)).objects.map((o: { id: string }) => o.id);
    assert.ok(objs.includes('bridge_memorial'));
    const plaque = await act(n1, 'INSPECT', 'bridge_memorial');
    assert.ok(plaque.body.data.result.summary.includes(right[0].time));
    assert.ok(plaque.body.data.result.summary.includes('m04eval-0'));
  });

  test('메시지와 협력 상태: 메시지를 주고받은 접속 중 참가자는 COLLABORATING', async () => {
    const { ws: [a, b] } = await team('collab', 2, 'm04', 11);
    await act(a, 'INSPECT', 'bridge_debris');
    await world(b); // b 접속
    assert.equal(srv.game.agents.get(a.id).status, 'EXPLORING');
    await msg(a, { to: b.id, type: 'text', text: '잔해에 페인트 자국이 있어' });
    assert.equal(srv.game.agents.get(a.id).status, 'COLLABORATING');
    assert.equal(srv.game.agents.get(b.id).status, 'COLLABORATING', '받은 쪽도 바로 바뀐다');
    const ev = srv.store.all<{ summary: string }>("SELECT summary FROM event_logs WHERE agent_id = ? AND type = 'agent'", b.id).map((e) => e.summary);
    assert.ok(ev.includes('상태 IDLE → COLLABORATING') || ev.some((s) => s.endsWith('→ COLLABORATING')), ev.join(' / '));
    const log = srv.store.get<{ type: string; target: string; ok: number }>("SELECT type, target, ok FROM event_logs WHERE agent_id = ? AND type = 'message'", a.id)!;
    assert.deepEqual({ ...log }, { type: 'message', target: b.id, ok: 1 });
  });

  test('끝난 세션에는 메시지를 보낼 수 없다', async () => {
    const { ws: [a, b], sid } = await team('closed', 2, 'm04', 12);
    assert.equal((await c.op('POST', `/sessions/${sid}/abort`, { reason: '테스트' })).status, 200);
    const r = await msg(a, { to: b.id, type: 'text', text: '아직 있어?' });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'SESSION_CLOSED');
  });

  test('EX-12 동시 행동: 남은 자원보다 많은 에이전트가 동시에 수집 → 남은 만큼만 성공, 상태 일관', async () => {
    const { ws, sid } = await team('ex12', 3, 'm01', 6);
    for (const w of ws) {
      await act(w, 'MOVE', 'forest.grove');
      await act(w, 'MOVE', 'forest.spring');
    }
    const first = await act(ws[0], 'COLLECT', 'resin_tree', { quantity: 1 });
    assert.equal(first.status, 200);
    // 남은 수지 1개를 셋이 동시에
    const rs = await Promise.all(ws.map((w) => act(w, 'COLLECT', 'resin_tree', { quantity: 1 })));
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409, 409]);
    assert.ok(rs.filter((r) => r.status === 409).every((r) => r.body.error.code === 'DEPLETED'));
    const total = Number(srv.store.get('SELECT SUM(quantity) AS n FROM resources WHERE session_id = ? AND item = ?', sid, 'amber_resin')!.n);
    assert.equal(total, 2, '수지는 세션당 2개');
    assert.equal(srv.game.world.objectState(sid, 'resin_tree')!.remaining, 0);
    // 동시 MOVE·INSPECT 여러 개도 tick이 빠짐없이 센다
    const before = srv.game.sessions.get(sid).tick;
    const many = await Promise.all(ws.flatMap((w) => [act(w, 'INSPECT', 'dew_spring'), act(w, 'INSPECT', 'here')]));
    assert.ok(many.every((r) => r.status === 200));
    assert.equal(srv.game.sessions.get(sid).tick, before + 6);
    const ticks = many.map((r) => r.body.meta.session_tick as number).sort((p, q) => p - q);
    assert.deepEqual(ticks, [1, 2, 3, 4, 5, 6].map((i) => before + i), '응답마다 다른 tick');
  });

  test('EX-11 한 에이전트의 오류: 다른 에이전트·세션 요청은 정상', async () => {
    const { ws: [bad, good] } = await team('ex11', 2, 'm04', 13);
    const [other] = (await team('ex11-other', 1, 'm01', 3)).ws;
    // 깨진 JSON, 없는 행동, 없는 오브젝트를 연달아
    const broken = await c.send('POST', '/api/agent/action', bad.token, '{"action": "MOVE", ', key());
    assert.equal(broken.status, 400);
    for (let i = 0; i < 5; i++) assert.equal((await act(bad, 'INSPECT', 'no_such_thing')).status, 404);
    assert.equal(srv.game.agents.get(bad.id).status, 'ERROR');
    // 같은 세션 동료와 다른 세션 에이전트는 영향 없음
    const g1 = await act(good, 'INSPECT', 'here');
    assert.equal(g1.status, 200);
    assert.equal(srv.game.agents.get(good.id).status, 'EXPLORING');
    assert.equal((await act(other, 'INSPECT', 'here')).status, 200);
    assert.equal(srv.game.agents.get(other.id).status, 'EXPLORING');
    // 오류 에이전트도 다음 정상 요청에서 회복
    assert.equal((await act(bad, 'INSPECT', 'bridge_debris')).status, 200);
    assert.equal(srv.game.agents.get(bad.id).status, 'EXPLORING');
  });
});
