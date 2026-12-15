// Phase 2 API 통합 테스트: 행동, 조건, 자원, 조합, 중복 요청, 제출, 기록.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Running } from '../../server/src/app.ts';
import { client, start, type Reply } from '../helpers.ts';

// 시드별 M01 원인(test/api/m01.test.ts의 seedsByCause로 확인한 값)
const SEED_ROOT = 6;
const SEED_SHARD = 3;
const SEED_MIRROR = 1;

describe('Phase 2: M01 행동과 제출', () => {
  let srv: Running;
  let c: ReturnType<typeof client>;
  before(async () => { srv = await start(); c = client(srv); });
  after(async () => { await srv.close(); });

  /** 에이전트 하나 + 시작된 M01 세션, 행동 도우미. */
  async function setup(name: string, seed: number) {
    const a = await c.register(name);
    const sid = await c.session('m01', [{ id: a.id }], seed);
    const api = c.agent(a.token);
    const act = (action: string, target?: string, params?: Record<string, unknown>): Promise<Reply> =>
      api.post('/action', { action, ...(target ? { target } : {}), ...(params ? { params } : {}) }, { 'idempotency-key': randomUUID() });
    const world = async () => (await api.get('/world')).body.data;
    const phase = async (want: string) => {
      const w = await world();
      if (w.location.id !== 'forest.landing') throw new Error('착륙장에서 불러야 한다');
      for (let i = 0; i < 4 && (await world()).environment.light_phase !== want; i++) assert.equal((await act('USE', 'sun_prism', { operation: 'rotate' })).status, 200);
    };
    return { a, sid, api, act, world, phase };
  }

  test('TC-06 이동: 이웃 장소로 MOVE → 위치 바뀜, 세션 진행, 기록', async () => {
    const { a, sid, act, world } = await setup('move-1', SEED_ROOT);
    const r = await act('MOVE', 'forest.grove');
    assert.equal(r.status, 200);
    assert.match(r.body.data.result.summary, /^거울 덤불로 이동했다/);
    assert.equal(r.body.data.mission.state, 'IN_PROGRESS');
    assert.equal(r.body.data.mission.actions_left, 149);
    assert.equal(r.body.meta.session_tick, 1);
    assert.equal((await world()).location.id, 'forest.grove');
    const ev = srv.store.get<{ action: string; target: string; ok: number }>("SELECT action, target, ok FROM event_logs WHERE agent_id = ? AND type = 'action'", a.id)!;
    assert.deepEqual({ ...ev }, { action: 'MOVE', target: 'forest.grove', ok: 1 });
    assert.equal(srv.game.sessions.get(sid).state, 'IN_PROGRESS');
  });

  test('TC-07 / EX-04 이동 불가: 이웃 아님 409, 허용 안 된 섬 403, 위치 그대로', async () => {
    const { act, world } = await setup('move-2', SEED_ROOT);
    const far = await act('MOVE', 'forest.sluice');
    assert.equal(far.status, 409);
    assert.equal(far.body.error.code, 'NOT_ADJACENT');
    const island = await act('MOVE', 'harbor.pier');
    assert.equal(island.status, 403);
    assert.equal(island.body.error.code, 'AREA_NOT_ALLOWED');
    assert.ok(island.body.error.hint);
    assert.equal((await world()).location.id, 'forest.landing');
    assert.equal((await world()).session.tick, 0, '거부된 행동은 세션을 바꾸지 않는다');
  });

  test('TC-08 조사: 빛의 위상에 따라 결과가 다르고 단서를 얻는다', async () => {
    const { act, world, phase } = await setup('inspect-1', SEED_ROOT);
    await phase('noon');
    await act('MOVE', 'forest.channel');
    await act('MOVE', 'forest.sluice');
    const noon = await act('INSPECT', 'sluice_gate');
    assert.equal(noon.status, 200);
    assert.doesNotMatch(noon.body.data.result.summary, /유리 뿌리의 윤곽/);
    assert.ok(!(await world()).objects.some((o: { id: string }) => o.id === 'root_knot'), '정오에는 뿌리 매듭이 안 보인다');
    const hidden = await act('INSPECT', 'root_knot');
    assert.equal(hidden.body.error.code, 'OBJECT_NOT_FOUND');
    await act('MOVE', 'forest.channel');
    await act('MOVE', 'forest.landing');
    await phase('dusk');
    await act('MOVE', 'forest.channel');
    await act('MOVE', 'forest.sluice');
    assert.ok((await world()).objects.some((o: { id: string }) => o.id === 'root_knot'), '황혼에는 보인다');
    const dusk = await act('INSPECT', 'sluice_gate');
    assert.match(dusk.body.data.result.summary, /유리 뿌리의 윤곽/);
    assert.deepEqual(dusk.body.data.discoveries.map((d: { type: string }) => d.type), ['root_trace']);
    const again = await act('INSPECT', 'sluice_gate');
    assert.deepEqual(again.body.data.discoveries, [], '같은 단서는 두 번 생기지 않는다');
    const knot = await act('INSPECT', 'root_knot');
    assert.ok(knot.body.data.result.details.how_to_use.some((u: { operation: string }) => u.operation === 'apply'));
    const clues = (await world()).clues;
    assert.equal(clues.filter((x: { type: string }) => x.type === 'root_trace').length, 1);
    assert.ok(clues[0].data.text.length > 0);
  });

  test('TC-09 / EX-06 / EX-07 수집과 조합: 수량 감소, 고갈, 조합 실패는 자원을 쓰지 않는다', async () => {
    const { sid, act, world, phase } = await setup('collect-1', SEED_SHARD);
    await phase('dawn');
    await act('MOVE', 'forest.channel');
    const shard = await act('COLLECT', 'shard_pile', { quantity: 2 });
    assert.deepEqual(shard.body.data.inventory_changes.map((x: { item: string; delta: number; quantity: number }) => [x.item, x.delta, x.quantity]), [['glass_shard', 2, 2]]);
    assert.equal(srv.game.world.objectState(sid, 'shard_pile')!.remaining, 1);
    const lens = await act('COMBINE', undefined, { inputs: [{ item: 'glass_shard', quantity: 2 }] });
    assert.equal(lens.status, 409);
    assert.equal(lens.body.error.code, 'STATION_REQUIRED');
    await act('MOVE', 'forest.sluice');
    await act('MOVE', 'forest.spring');
    assert.equal((await act('COLLECT', 'resin_tree')).status, 200);
    assert.equal((await act('COLLECT', 'resin_tree')).status, 200);
    const empty = await act('COLLECT', 'resin_tree');
    assert.equal(empty.status, 409);
    assert.equal(empty.body.error.code, 'DEPLETED');
    const noRecipe = await act('COMBINE', undefined, { inputs: [{ item: 'amber_resin', quantity: 2 }] });
    assert.equal(noRecipe.body.error.code, 'NO_RECIPE');
    const short = await act('COMBINE', undefined, { inputs: [{ item: 'amber_resin' }, { item: 'dew_water' }] });
    assert.equal(short.body.error.code, 'INSUFFICIENT_RESOURCES');
    assert.deepEqual(short.body.error.details?.missing, [{ item: 'dew_water', need: 1, have: 0 }]);
    const inv = () => world().then((w) => Object.fromEntries(w.inventory.map((i: { item: string; quantity: number }) => [i.item, i.quantity])));
    assert.deepEqual(await inv(), { amber_resin: 2, glass_shard: 2 }, '실패한 조합은 자원을 쓰지 않는다');
    assert.equal((await act('COLLECT', 'dew_spring')).status, 200);
    const tonic = await act('COMBINE', undefined, { inputs: [{ item: 'dew_water', quantity: 1 }, { item: 'amber_resin', quantity: 1 }] });
    assert.equal(tonic.status, 200, '재료 순서는 상관없다');
    assert.deepEqual(await inv(), { amber_resin: 1, glass_shard: 2, softening_tonic: 1 });
  });

  test('EX-05 대상 오류: 없는 오브젝트 404, 다른 장소 409, 할 수 없는 행동 403, 미션에 없는 행동 403, 잘못된 조작 400', async () => {
    const { act } = await setup('target-1', SEED_ROOT);
    assert.equal((await act('INSPECT', 'dragon')).body.error.code, 'OBJECT_NOT_FOUND');
    const there = await act('INSPECT', 'sluice_gate');
    assert.equal(there.status, 409);
    assert.equal(there.body.error.code, 'OBJECT_NOT_HERE');
    const harbor = await act('INSPECT', 'cargo_crane');
    assert.equal(harbor.body.error.code, 'OBJECT_NOT_HERE');
    const verb = await act('COLLECT', 'sun_prism');
    assert.equal(verb.status, 403);
    assert.equal(verb.body.error.code, 'ACTION_NOT_ALLOWED');
    const create = await act('CREATE', undefined, { blueprint: 'device', name: 'x', components: [{ item: 'lens', quantity: 1 }], purpose: 'p', principle: 'q' });
    assert.equal(create.body.error.code, 'ACTION_NOT_ALLOWED');
    const op = await act('USE', 'sun_prism', { operation: 'smash' });
    assert.equal(op.status, 400);
    const badParams = await act('MOVE', 'forest.grove', { speed: 3 });
    assert.equal(badParams.status, 400);
    assert.equal(badParams.body.error.code, 'INVALID_REQUEST');
    const unknown = await act('FLY', 'forest.grove');
    assert.equal(unknown.status, 400);
    assert.equal(unknown.body.error.code, 'UNKNOWN_ACTION');
    const noTarget = await act('INSPECT');
    assert.equal(noTarget.body.error.code, 'INVALID_REQUEST');
  });

  test('EX-09 같은 요청 반복: 한 번만 적용, 같은 응답 재전송, 다른 본문은 409, 키 없으면 400', async () => {
    const { a, sid, api, world } = await setup('idem-1', SEED_ROOT);
    const body = { action: 'MOVE', target: 'forest.grove' };
    const first = await api.post('/action', body, { 'idempotency-key': 'same-key-0001' });
    const second = await api.post('/action', { target: 'forest.grove', action: 'MOVE' }, { 'idempotency-key': 'same-key-0001' });
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(first.body.meta.replayed, false);
    assert.equal(second.body.meta.replayed, true);
    assert.deepEqual(second.body.data, first.body.data);
    assert.equal(srv.game.sessions.get(sid).tick, 1, '한 번만 적용');
    assert.equal(srv.game.sessions.participant(sid, a.id).actions_used, 1);
    const conflict = await api.post('/action', { action: 'MOVE', target: 'forest.spring' }, { 'idempotency-key': 'same-key-0001' });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error.code, 'IDEMPOTENCY_CONFLICT');
    const noKey = await api.post('/action', body);
    assert.equal(noKey.status, 400);
    assert.match(noKey.body.error.message, /Idempotency-Key/);
    const badKey = await api.post('/action', body, { 'idempotency-key': 'short' });
    assert.equal(badKey.status, 400);
    const rej1 = await api.post('/action', { action: 'MOVE', target: 'forest.sluice' }, { 'idempotency-key': 'reject-key-01' });
    const rej2 = await api.post('/action', { action: 'MOVE', target: 'forest.sluice' }, { 'idempotency-key': 'reject-key-01' });
    assert.equal(rej1.body.error.code, 'NOT_ADJACENT');
    assert.equal(rej2.body.error.code, 'NOT_ADJACENT');
    assert.equal(rej2.body.meta.replayed, true);
    assert.equal((await world()).location.id, 'forest.grove');
  });

  test('TC-13 잘못된 제출: 형식 오류 400(횟수 안 씀), 없는 단서 404, 틀린 답 422와 항목별 결과, 3번 틀리면 중단', async () => {
    const { api, act, world } = await setup('submit-1', SEED_SHARD);
    const sub = (answer: unknown) => api.post('/submit', { answer }, { 'idempotency-key': randomUUID() });
    const shape = await sub({ cause: 'volcano', evidence: [], fix_summary: '' });
    assert.equal(shape.status, 400);
    assert.equal(shape.body.error.code, 'INVALID_REQUEST');
    const ghost = await sub({ cause: 'shard_pile', evidence: ['clu_nothere'], fix_summary: 'x' });
    assert.equal(ghost.status, 404);
    assert.equal(ghost.body.error.code, 'CLUE_NOT_FOUND');
    await act('MOVE', 'forest.channel');
    await act('INSPECT', 'shard_pile');
    const clue = (await world()).clues.find((x: { type: string }) => x.type === 'pooling_mark').id;
    const wrong = await sub({ cause: 'root_knot', evidence: [clue], fix_summary: '뿌리 때문' });
    assert.equal(wrong.status, 422);
    assert.equal(wrong.body.error.code, 'SUBMISSION_REJECTED');
    const ev = wrong.body.error.details!.evaluation as { passed: boolean; criteria: { id: string; result: string }[] };
    assert.equal(ev.passed, false);
    const res = Object.fromEntries(ev.criteria.map((x) => [x.id, x.result]));
    assert.deepEqual(res, { goal: 'fail', evidence: 'pass', cause: 'fail', resources: 'info', exchange: 'info', artifact: 'n/a' });
    assert.equal(wrong.body.error.details!.submissions_left, 2);
    const m = (await api.get('/mission')).body.data;
    assert.equal(m.state, 'IN_PROGRESS');
    assert.equal(m.limits.submissions_used, 1);
    assert.equal(m.last_evaluation.passed, false);
    await sub({ cause: 'root_knot', evidence: [clue], fix_summary: '2' });
    const last = await sub({ cause: 'root_knot', evidence: [clue], fix_summary: '3' });
    assert.equal(last.body.error.details!.state, 'ABORTED');
    const closed = await act('MOVE', 'forest.sluice');
    assert.equal(closed.status, 409);
    assert.equal(closed.body.error.code, 'SESSION_CLOSED', 'EX-03: 끝난 세션에 행동');
    assert.equal((await api.get('/mission')).body.data.state, 'ABORTED');
  });

  test('TC-12 완료 후: 다시 제출하면 ALREADY_COMPLETED, 세계 변화는 처음 한 번만', async () => {
    const { api, act, world } = await setup('complete-1', SEED_SHARD);
    await act('MOVE', 'forest.channel');
    await act('INSPECT', 'shard_pile');
    await act('COLLECT', 'shard_pile', { quantity: 3 });
    const inspect = await act('INSPECT', 'channel_bed');
    assert.match(inspect.body.data.result.summary, /끝까지 흐른다/);
    const clues = (await world()).clues;
    const ok = await api.post('/submit', { answer: { cause: 'shard_pile', evidence: clues.map((x: { id: string }) => x.id), fix_summary: '파편을 걷어 냈다' } }, { 'idempotency-key': randomUUID() });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.data.state, 'COMPLETED');
    assert.match(ok.body.data.artifact_id, /^art_/);
    assert.deepEqual(ok.body.data.world_changes, ['forest.stream_restored'], '처음 완료: 전역 세계 변화');
    const again = await api.post('/submit', { answer: { cause: 'shard_pile', evidence: [clues[0].id], fix_summary: 'x' } }, { 'idempotency-key': randomUUID() });
    assert.equal(again.body.error.code, 'ALREADY_COMPLETED');
    // 다른 에이전트가 같은 원인 시드를 다시 완료해도 전역 플래그는 한 번
    const other = await setup('complete-2', SEED_SHARD);
    await other.act('MOVE', 'forest.channel');
    await other.act('INSPECT', 'shard_pile');
    await other.act('COLLECT', 'shard_pile', { quantity: 3 });
    const oc = (await other.world()).clues;
    const ok2 = await other.api.post('/submit', { answer: { cause: 'shard_pile', evidence: oc.map((x: { id: string }) => x.id), fix_summary: 'x' } }, { 'idempotency-key': randomUUID() });
    assert.equal(ok2.status, 200);
    assert.deepEqual(ok2.body.data.world_changes, []);
    assert.equal(srv.game.world.global().flags.filter((f) => f === 'forest.stream_restored').length, 1);
    // 전역 변화가 다음 세션에 반영: 물빛 유리 수집 가능
    const next = await setup('river-1', SEED_ROOT);
    await next.act('MOVE', 'forest.channel');
    const glass = await next.act('COLLECT', 'channel_bed');
    assert.equal(glass.status, 200);
  });

  test('TC-14 행동 기록 재조회: 성공과 거부가 모두 순서대로 남는다', async () => {
    const { api, act } = await setup('history-1', SEED_ROOT);
    await act('MOVE', 'forest.grove');
    await act('MOVE', 'harbor.pier');
    await act('INSPECT', 'mirror_array');
    const h = (await api.get('/history?limit=10')).body.data.events.filter((e: { type: string }) => e.type === 'action');
    assert.deepEqual(h.map((e: { action: string; ok: boolean; code: string | null }) => [e.action, e.ok, e.code]),
      [['INSPECT', true, null], ['MOVE', false, 'NOT_ADJACENT'], ['MOVE', true, null]]);
    assert.ok(h.every((e: { summary: string }) => e.summary.length > 0));
  });

  test('행동 수 상한: 모두 쓰면 세션이 중단되고, 연속 거부 5회면 ERROR 상태', async () => {
    await c.op('PATCH', '/missions/m01', { limits: { actions_max: 10 } });
    try {
      const { act, world } = await setup('limit-1', SEED_ROOT);
      for (let i = 0; i < 5; i++) assert.equal((await act('MOVE', 'forest.sluice')).status, 409);
      assert.equal((await world()).agent.status, 'ERROR');
      for (let i = 0; i < 9; i++) assert.equal((await act('INSPECT', 'here')).status, 200);
      assert.equal((await world()).agent.status, 'EXPLORING');
      const last = await act('INSPECT', 'here');
      assert.equal(last.status, 200);
      assert.equal(last.body.data.mission.state, 'ABORTED');
      assert.equal(last.body.data.mission.actions_left, 0);
      assert.equal((await act('INSPECT', 'here')).body.error.code, 'SESSION_CLOSED');
    } finally {
      await c.op('PATCH', '/missions/m01', { limits: { actions_max: 150 } });
    }
  });

  test('PROPOSE: 동료에게 보이는 제안, 상한 4회', async () => {
    const { api, act } = await setup('propose-1', SEED_MIRROR);
    for (let i = 0; i < 4; i++) {
      const r = await act('PROPOSE', undefined, { kind: 'hypothesis', text: `가설 ${i + 1}: 거울이 틀어졌다` });
      assert.equal(r.status, 200);
      assert.equal(r.body.data.result.details.proposals_left, 3 - i);
    }
    const over = await act('PROPOSE', undefined, { kind: 'hypothesis', text: '다섯 번째' });
    assert.equal(over.status, 429);
    assert.equal(over.body.error.code, 'LIMIT_REACHED');
    const m = (await api.get('/mission')).body.data;
    assert.equal(m.proposals.length, 4);
    assert.ok(m.proposals.every((p: { mine: boolean }) => p.mine));
    assert.equal(m.limits.proposals_used, 4);
  });
});
