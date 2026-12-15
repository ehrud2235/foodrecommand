// M02 멈춰버린 항구: 설치 순서 6가지 모두 스크립트 완주 + 크레인·보관함 규칙과 평가.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { LooplandClient } from '../../runner/src/client.ts';
import { runScripted } from '../../runner/src/providers/scripted/index.ts';
import { orderFrom } from '../../runner/src/providers/scripted/m02.ts';
import { m02Variant } from '../../server/src/mission/mechanics/m02.ts';
import '../../server/src/mission/mechanics/all.ts';
import type { Running } from '../../server/src/app.ts';
import { client, start, type Reply } from '../helpers.ts';

/** 설치 순서마다 첫 시드 */
function seedsByOrder(): Map<string, number> {
  const out = new Map<string, number>();
  for (let seed = 1; seed < 500 && out.size < 6; seed++) {
    const k = m02Variant(seed).order.join('>');
    if (!out.has(k)) out.set(k, seed);
  }
  return out;
}

test('M02 시드 변형: 순서 6가지가 모두 나오고, 두 제약을 합치면 순서가 하나로 정해진다', () => {
  const seeds = seedsByOrder();
  assert.equal(seeds.size, 6);
  for (let seed = 1; seed <= 200; seed++) {
    const v = m02Variant(seed);
    const pairs = [v.plate, v.rule].map(([first, then]) => ({ first, then }));
    assert.deepEqual(orderFrom(pairs), v.order, `시드 ${seed}`);
    assert.deepEqual(v, m02Variant(seed));
  }
});

for (const [order, seed] of seedsByOrder()) {
  test(`M02 완주: 순서 ${order}, 시드 ${seed}`, async () => {
    const srv = await start();
    try {
      const c = client(srv);
      const a = await c.register(`m02-${seed}`);
      const sid = await c.session('m02', [{ id: a.id }], seed);
      const lines: string[] = [];
      const r = await runScripted(new LooplandClient({ baseUrl: srv.url, token: a.token }), (s) => lines.push(s));
      assert.equal(r.passed, true, `${lines.join('\n')}\n${JSON.stringify(r.evaluation, null, 2)}`);
      assert.ok(r.actions < 45, `행동 수 ${r.actions}`);
      const d = srv.game.sessionDetail(sid);
      assert.ok(d.session.stages.every((s: { status: string }) => s.status === 'done'));
      assert.deepEqual((d.objects.cargo_crane as { installed: string[] }).installed, order.split('>'));
      assert.ok(srv.game.world.global().flags.includes('harbor.power_restored'));
    } finally {
      await srv.close();
    }
  });
}

describe('M02 규칙', () => {
  let srv: Running;
  let c: ReturnType<typeof client>;
  before(async () => { srv = await start(); c = client(srv); });
  after(async () => { await srv.close(); });

  async function setup(name: string, seed: number) {
    const a = await c.register(name);
    const sid = await c.session('m02', [{ id: a.id }], seed);
    const act = (action: string, target?: string, params?: Record<string, unknown>): Promise<Reply> =>
      c.agent(a.token).post('/action', { action, ...(target ? { target } : {}), ...(params ? { params } : {}) }, { 'idempotency-key': randomUUID() });
    const world = async () => (await c.agent(a.token).get('/world')).body.data;
    return { a, sid, act, world };
  }

  test('부품 보관함: 고를 자원(params.item)이 필요하고, 칸마다 수량이 따로 줄어든다', async () => {
    const { act, world, sid } = await setup('locker', 1);
    await act('MOVE', 'harbor.warehouse');
    const none = await act('COLLECT', 'parts_locker', { quantity: 1 });
    assert.equal(none.status, 400);
    assert.deepEqual(none.body.error.details!.choices, ['gear', 'spring', 'copper_coil', 'punch_card']);
    const bad = await act('COLLECT', 'parts_locker', { item: 'moth_dust' });
    assert.equal(bad.status, 400);
    const ok = await act('COLLECT', 'parts_locker', { item: 'spring', quantity: 5 });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.data.inventory_changes.map((x: { item: string; delta: number }) => [x.item, x.delta]), [['spring', 1]]);
    const again = await act('COLLECT', 'parts_locker', { item: 'spring' });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'DEPLETED');
    assert.equal((srv.game.world.objectState(sid, 'parts_locker') as { stock: Record<string, number> }).stock.gear, 2);
    // 한 가지만 나오는 오브젝트에 다른 자원을 적으면 거부되고 아무것도 바뀌지 않는다
    const wrong = await act('COLLECT', 'scrap_heap', { item: 'gear', quantity: 1 });
    assert.equal(wrong.status, 400);
    assert.equal(srv.game.world.objectState(sid, 'scrap_heap')!.remaining, 4);
    assert.equal((await act('COLLECT', 'scrap_heap', { item: 'scrap_metal', quantity: 2 })).status, 200);
    assert.deepEqual((await world()).inventory.map((i: { item: string; quantity: number }) => [i.item, i.quantity]), [['scrap_metal', 2], ['spring', 1]]);
  });

  test('작업대·용광로 조사는 그 앞에서 되는 조합을 알려 준다', async () => {
    const { act } = await setup('stations', 1);
    await act('MOVE', 'harbor.workshop');
    const w = await act('INSPECT', 'workbench');
    assert.match(w.body.data.result.summary, /기어열 = 톱니 2 \+ 태엽/);
    assert.match(w.body.data.result.summary, /제어 카드 = 천공 카드 \+ 구리 코일/);
    const f = await act('INSPECT', 'furnace');
    assert.match(f.body.data.result.summary, /톱니 = 고철 2/);
  });

  test('크레인: 모듈이 아니면 거부, 차례가 아니면 튕겨 나와 모듈이 남고 시도 횟수만 늘어난다, 다 끼우기 전 가동 거부', async () => {
    const seed = [...seedsByOrder().entries()].find(([o]) => !o.startsWith('motion'))![1];
    const v = m02Variant(seed);
    const { act, world, sid } = await setup('crane', seed);
    const insp = await act('INSPECT', 'cargo_crane');
    assert.ok(insp.body.data.result.details.how_to_use.some((o: { operation: string }) => o.operation === 'install'));
    assert.equal(insp.body.data.discoveries[0].type, 'slot_plate');
    assert.equal((await act('USE', 'cargo_crane', { operation: 'start' })).body.error.code, 'CONDITION_NOT_MET');
    assert.equal((await act('USE', 'cargo_crane', { operation: 'install', item: 'gear' })).body.error.code, 'CONDITION_NOT_MET');
    assert.equal((await act('USE', 'cargo_crane', { operation: 'install', item: 'gear_train' })).body.error.code, 'ITEM_NOT_FOUND');
    // 기어열을 만든다
    await act('MOVE', 'harbor.warehouse');
    await act('COLLECT', 'parts_locker', { item: 'gear', quantity: 2 });
    await act('COLLECT', 'parts_locker', { item: 'spring' });
    await act('MOVE', 'harbor.pier');
    assert.equal((await act('COMBINE', undefined, { inputs: [{ item: 'gear', quantity: 2 }, { item: 'spring', quantity: 1 }] })).body.error.code, 'STATION_REQUIRED');
    await act('MOVE', 'harbor.workshop');
    assert.equal((await act('COMBINE', undefined, { inputs: [{ item: 'gear', quantity: 2 }, { item: 'spring', quantity: 1 }] })).status, 200);
    await act('MOVE', 'harbor.pier');
    // 첫 차례가 구동(motion)이 아닌 시드: 기어열은 튕겨 나온다
    assert.notEqual(v.order[0], 'motion');
    const mism = await act('USE', 'cargo_crane', { operation: 'install', item: 'gear_train', slot: 'power' });
    assert.equal(mism.body.error.code, 'CONDITION_NOT_MET');
    const ej = await act('USE', 'cargo_crane', { operation: 'install', item: 'gear_train' });
    assert.equal(ej.status, 200);
    assert.match(ej.body.data.result.summary, /튕겨 나왔다/);
    assert.equal(ej.body.data.result.details.ejected, 'gear_train');
    assert.deepEqual(ej.body.data.inventory_changes, []);
    assert.equal((await world()).inventory.find((i: { item: string }) => i.item === 'gear_train').quantity, 1);
    assert.deepEqual(srv.game.world.objectState(sid, 'cargo_crane'), { installed: [], running: false, failed_installs: 1 });
  });

  test('M02 평가: 순서 근거 단서가 빠지면 반려, 통과하면 케이블 리프트에 전력', async () => {
    const seed = 2;
    const a = await c.register('m02-eval');
    await c.session('m02', [{ id: a.id }], seed);
    const api = new LooplandClient({ baseUrl: srv.url, token: a.token });
    const { ScriptedAgent } = await import('../../runner/src/providers/scripted/agent.ts');
    const { solveM02 } = await import('../../runner/src/providers/scripted/m02.ts');
    const answer = (await solveM02(new ScriptedAgent(api, () => {})))!;
    // 통과 전: 리프트 출구는 전력이 없어서 닫혀 있다
    const before = await c.op('GET', '/world');
    assert.ok(!before.body.data.global.flags.includes('harbor.power_restored'));
    const thin = await api.submit({ ...answer, evidence: [(answer.evidence as string[])[0]] });
    assert.equal(thin.status, 422);
    const crit = (thin.body.error.details!.evaluation as { criteria: { id: string; result: string }[] }).criteria;
    assert.equal(crit.find((x) => x.id === 'evidence')!.result, 'fail');
    assert.equal(crit.find((x) => x.id === 'goal')!.result, 'pass');
    const wrongOrder = await api.submit({ ...answer, install_order: [...(answer.install_order as string[])].reverse() });
    assert.equal(wrongOrder.status, 422);
    const ok = await api.submit(answer);
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.data.world_changes, ['harbor.power_restored']);
    // 다음 세션: 리프트에 전력이 들어와 있다. M02는 관측소가 허용 섬이 아니라서 출구는 여전히 닫혀 있고, 닫힌 이유가 전력에서 허용 섬으로 바뀐다.
    const b = await c.register('m02-after');
    await c.session('m02', [{ id: b.id }], 3);
    const actB = (action: string, target: string) => c.agent(b.token).post('/action', { action, target }, { 'idempotency-key': randomUUID() });
    await actB('MOVE', 'harbor.warehouse');
    await actB('MOVE', 'harbor.lighthouse');
    const w = (await c.agent(b.token).get('/world')).body.data;
    const lift = w.location.exits.find((e: { to: string }) => e.to === 'observatory.lift');
    assert.equal(lift.open, false);
    assert.match(lift.reason, /갈 수 없다/);
    assert.doesNotMatch(lift.reason, /전력/);
    assert.match((await actB('INSPECT', 'cable_lift')).body.data.result.summary, /표시등이 켜져/);
  });
});
