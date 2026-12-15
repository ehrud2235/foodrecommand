// M05 새로운 장치 만들기: 문제 3가지 완주 + CREATE·설치·시험 규칙과 평가, 키트로 풀 수 있는 설계가 여럿인지.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { LooplandClient } from '../../runner/src/client.ts';
import { runScripted } from '../../runner/src/providers/scripted/index.ts';
import { planDevice, searchDesigns, type PartProps, type Recipe } from '../../runner/src/providers/scripted/m05.ts';
import { loadContent } from '../../server/src/content/loader.ts';
import { M05_PROBLEMS, M05_REQUIRE, M05_SITE, deviceStats, isComponent, m05Variant, shortfalls, type Problem } from '../../server/src/mission/mechanics/m05.ts';
import '../../server/src/mission/mechanics/all.ts';
import type { Running } from '../../server/src/app.ts';
import { client, start, type Reply } from '../helpers.ts';

const content = loadContent();
const parts: Record<string, PartProps> = Object.fromEntries([...content.items.values()].filter((i) => isComponent(i.props)).map((i) => [i.id, i.props!]));
const recipes = content.recipes as Recipe[];
const LOCKER = { gear: 2, spring: 1, copper_coil: 3, punch_card: 1, scrap_metal: 4 };

/** 문제마다 첫 시드 */
function seedsByProblem(): Map<Problem, number> {
  const out = new Map<Problem, number>();
  for (let seed = 1; seed < 200 && out.size < 3; seed++) {
    const p = m05Variant(seed).problem;
    if (!out.has(p)) out.set(p, seed);
  }
  return out;
}

/** 서로 다른 부품 조합 수(설계 다양성) */
function countDesigns(have: Record<string, number>, problem: Problem): number {
  const seen = new Set<string>();
  searchDesigns(parts, recipes, have, M05_REQUIRE[problem], (d) => seen.add([...d.comp].map(([k, q]) => `${k}x${q}`).join('+')));
  return seen.size;
}

test('M05 시드 변형: 문제 3가지가 모두 나오고, 키트와 항구 자원으로 조건을 만족하는 설계가 여러 가지다', () => {
  assert.equal(seedsByProblem().size, 3);
  for (let seed = 1; seed <= 30; seed++) {
    for (const flags of [[], ['forest.stream_restored']]) {
      const v = m05Variant(seed, flags);
      assert.deepEqual(v, m05Variant(seed, flags));
      assert.equal(v.site, M05_SITE[v.problem]);
      assert.equal(v.kit.river_glass ?? 0, flags.length ? 2 : 0);
      const have: Record<string, number> = { ...LOCKER };
      for (const [k, n] of Object.entries(v.kit)) have[k] = (have[k] ?? 0) + n;
      const plan = planDevice(parts, recipes, have, M05_REQUIRE[v.problem]);
      assert.ok(plan, `시드 ${seed} ${v.problem}: 풀 수 있는 설계가 없다`);
      // 서버 계산과 풀이 계산이 같다
      assert.deepEqual(shortfalls(v.problem, deviceStats(content, plan.components)), []);
      if (seed <= 6) assert.ok(countDesigns(have, v.problem) >= 5, `시드 ${seed} ${v.problem}: 설계가 다섯 가지보다 적다`);
    }
  }
});

for (const [problem, seed] of seedsByProblem()) {
  test(`M05 완주: ${problem}(${M05_SITE[problem]}), 시드 ${seed}`, async () => {
    const srv = await start();
    try {
      const c = client(srv);
      const a = await c.register(`m05-${seed}`);
      const sid = await c.session('m05', [{ id: a.id }], seed);
      const lines: string[] = [];
      const r = await runScripted(new LooplandClient({ baseUrl: srv.url, token: a.token }), (s) => lines.push(s));
      assert.equal(r.passed, true, `${lines.join('\n')}\n${JSON.stringify(r.evaluation, null, 2)}`);
      assert.ok(r.actions < 40, `행동 수 ${r.actions}`);
      const d = srv.game.sessionDetail(sid);
      assert.ok(d.session.stages.every((s: { status: string }) => s.status === 'done'), JSON.stringify(d.session.stages));
      const installed = (d.objects[M05_SITE[problem]] as { installed_device: { artifact_id: string } }).installed_device;
      const art = srv.game.store.get<{ kind: string; evaluation: string }>('SELECT kind, evaluation FROM artifacts WHERE artifact_id = ?', installed.artifact_id)!;
      assert.equal(art.kind, 'device');
      assert.equal(JSON.parse(art.evaluation).passed, true);
      const g = srv.game.world.global();
      assert.ok(g.flags.includes('harbor.device_installed'));
      assert.equal(g.devices!.at(-1)!.site, M05_SITE[problem]);
    } finally {
      await srv.close();
    }
  });
}

describe('M05 규칙', () => {
  let srv: Running;
  let c: ReturnType<typeof client>;
  before(async () => { srv = await start(); c = client(srv); });
  after(async () => { await srv.close(); });

  async function setup(name: string, seed: number) {
    const a = await c.register(name);
    const sid = await c.session('m05', [{ id: a.id }], seed);
    const act = (action: string, target?: string, params?: Record<string, unknown>): Promise<Reply> =>
      c.agent(a.token).post('/action', { action, ...(target ? { target } : {}), ...(params ? { params } : {}) }, { 'idempotency-key': randomUUID() });
    const world = async () => (await c.agent(a.token).get('/world')).body.data;
    const qty = async (item: string) => ((await world()).inventory.find((i: { item: string }) => i.item === item)?.quantity ?? 0) as number;
    return { a, sid, act, world, qty };
  }
  const create = (components: { item: string; quantity: number }[], name = '시험 장치') =>
    ({ blueprint: 'device', name, components, purpose: '항구의 문제를 푸는 장치', principle: '부품 속성을 더해 요구 조건을 맞춘다' });

  test('시작 키트: 참가자마다 같은 묶음을 받고, 작업대 조사에 부품 속성표가 나온다', async () => {
    const seed = seedsByProblem().get('lamp')!;
    const v = m05Variant(seed);
    const a = await c.register('kit-a');
    const b = await c.register('kit-b');
    await c.session('m05', [{ id: a.id }, { id: b.id }], seed);
    for (const t of [a.token, b.token]) {
      const inv = (await c.agent(t).get('/world')).body.data.inventory as { item: string; quantity: number }[];
      assert.deepEqual(Object.fromEntries(inv.map((i) => [i.item, i.quantity])), v.kit);
    }
    const look = await c.agent(a.token).post('/action', { action: 'INSPECT', target: 'workbench' }, { 'idempotency-key': randomUUID() });
    assert.match(look.body.data.result.summary, /장치 부품 속성: .*렌즈\(빛3 무게1\)/);
    assert.match(look.body.data.result.summary, /빛 전지 = 구리 코일 \+ 나방 가루/);
    assert.deepEqual(look.body.data.result.details.parts.scrap_metal, { seal: 2, weight: 2, frame: true });
  });

  test('CREATE: 작업대 앞에서만, 부품 속성이 있는 자원만, 뼈대 필수. 성공하면 부품이 줄고 장치가 인벤토리와 결과물에 생긴다', async () => {
    const seed = seedsByProblem().get('lamp')!;
    const { act, qty, sid } = await setup('create', seed);
    await act('MOVE', 'harbor.pier');
    const far = await act('CREATE', undefined, create([{ item: 'glass_shard', quantity: 1 }]));
    assert.equal(far.status, 409);
    assert.equal(far.body.error.code, 'CONDITION_NOT_MET');
    await act('MOVE', 'harbor.workshop');
    const notPart = await act('CREATE', undefined, create([{ item: 'moth_dust', quantity: 1 }]));
    assert.equal(notPart.status, 400);
    assert.ok((notPart.body.error.details!.choices as string[]).includes('lens'));
    const unknown = await act('CREATE', undefined, create([{ item: 'unobtainium', quantity: 1 }]));
    assert.equal(unknown.body.error.code, 'ITEM_NOT_FOUND');
    const noFrame = await act('CREATE', undefined, create([{ item: 'glass_shard', quantity: 2 }]));
    assert.equal(noFrame.body.error.code, 'CONDITION_NOT_MET');
    assert.match(noFrame.body.error.hint!, /고철/);
    const notHeld = await act('CREATE', undefined, create([{ item: 'scrap_metal', quantity: 1 }]));
    assert.equal(notHeld.body.error.code, 'INSUFFICIENT_RESOURCES');
    // 고철 하나 + 유리 파편 둘(같은 부품을 나눠 적어도 합친다)
    await act('MOVE', 'harbor.pier');
    await act('MOVE', 'harbor.warehouse');
    await act('COLLECT', 'scrap_heap', { quantity: 1 });
    await act('MOVE', 'harbor.lighthouse');
    await act('MOVE', 'harbor.workshop');
    const glass = await qty('glass_shard');
    const ok = await act('CREATE', undefined, create([{ item: 'scrap_metal', quantity: 1 }, { item: 'glass_shard', quantity: 1 }, { item: 'glass_shard', quantity: 1 }], '작은 등'));
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const det = ok.body.data.result.details;
    assert.match(det.device_id, /^art_[0-9a-f]+$/);
    assert.deepEqual(det.components, [{ item: 'scrap_metal', quantity: 1 }, { item: 'glass_shard', quantity: 2 }]);
    assert.deepEqual(det.stats, { light: 2, pump: 0, pull: 0, seal: 2, power: 0, weight: 4, power_need: 1, frame: true });
    assert.match(ok.body.data.result.summary, /작은 등을 만들었다/);
    assert.equal(await qty('glass_shard'), glass - 2);
    assert.equal(await qty('scrap_metal'), 0);
    assert.equal(await qty(`device:${det.device_id}`), 1);
    const art = srv.game.store.get<{ kind: string; session_id: string; evaluation: string | null }>('SELECT kind, session_id, evaluation FROM artifacts WHERE artifact_id = ?', det.device_id)!;
    assert.deepEqual({ ...art }, { kind: 'device', session_id: sid, evaluation: null });
    // 단계: 문제 파악 전이라 제작 단계는 아직 잠겨 있다(단계는 순서대로)
    assert.equal(srv.game.sessionDetail(sid).session.stages[0].status, 'active');
  });

  test('설치와 시험: 문제 현장에만, 장치만. 조사하면 시험 기록이 남고, 교체하면 먼저 장치는 만든 이에게 돌아간다', async () => {
    const seed = seedsByProblem().get('lamp')!;
    const { act, qty, sid } = await setup('install', seed);
    await act('MOVE', 'harbor.pier');
    await act('MOVE', 'harbor.warehouse');
    await act('COLLECT', 'scrap_heap', { quantity: 2 });
    // 문제 없는 현장
    const quiet = await act('INSPECT', 'bilge_pump');
    assert.match(quiet.body.data.result.summary, /손볼 필요가 없다/);
    assert.equal(quiet.body.data.discoveries.length, 0);
    await act('MOVE', 'harbor.lighthouse');
    const spec = await act('INSPECT', 'lighthouse_lamp');
    assert.match(spec.body.data.result.summary, /빛 7 이상, 무게 8 이하/);
    assert.equal(spec.body.data.discoveries[0].type, 'site_spec');
    await act('MOVE', 'harbor.workshop');
    const weak = (await act('CREATE', undefined, create([{ item: 'scrap_metal', quantity: 1 }, { item: 'glass_shard', quantity: 2 }], '약한 등'))).body.data.result.details.device_id;
    await act('COMBINE', undefined, { inputs: [{ item: 'glass_shard', quantity: 2 }] });
    await act('MOVE', 'harbor.pier');
    await act('MOVE', 'harbor.warehouse');
    await act('COLLECT', 'parts_locker', { item: 'copper_coil', quantity: 1 });
    await act('COMBINE', undefined, { inputs: [{ item: 'copper_coil', quantity: 1 }, { item: 'moth_dust', quantity: 1 }] });
    await act('MOVE', 'harbor.lighthouse');
    await act('MOVE', 'harbor.workshop');
    // 렌즈 하나 + 빛 전지 + 고철: 빛 4라 모자람
    const mid = (await act('CREATE', undefined, create([{ item: 'scrap_metal', quantity: 1 }, { item: 'lens', quantity: 1 }, { item: 'glow_cell', quantity: 1 }], '중간 등'))).body.data.result.details.device_id;
    // 다른 현장, 장치 아닌 것, 없는 장치
    await act('MOVE', 'harbor.pier');
    const wrongSite = await act('USE', 'ferry_winch', { operation: 'install', item: `device:${weak}` });
    assert.equal(wrongSite.body.error.code, 'CONDITION_NOT_MET');
    await act('MOVE', 'harbor.warehouse');
    await act('MOVE', 'harbor.lighthouse');
    const notDevice = await act('USE', 'lighthouse_lamp', { operation: 'install', item: 'lens' });
    assert.equal(notDevice.status, 400);
    const missing = await act('USE', 'lighthouse_lamp', { operation: 'install', item: 'device:art_00000000' });
    assert.equal(missing.body.error.code, 'ITEM_NOT_FOUND');
    const badOp = await act('USE', 'lighthouse_lamp', { operation: 'start' });
    assert.equal(badOp.body.error.code, 'CONDITION_NOT_MET');
    // 설치(결과물 id만 적어도 된다) → 조사 = 시험(모자람)
    const inst = await act('USE', 'lighthouse_lamp', { operation: 'install', item: weak });
    assert.equal(inst.status, 200, JSON.stringify(inst.body));
    assert.equal(await qty(`device:${weak}`), 0);
    const t1 = await act('INSPECT', 'lighthouse_lamp');
    assert.match(t1.body.data.result.summary, /모자란 것: 빛 2\(7 이상 필요\)/);
    assert.equal(t1.body.data.result.details.test.meets, false);
    assert.equal(t1.body.data.discoveries.find((x: { type: string }) => x.type === 'device_test') !== undefined, true);
    // 교체: 약한 등은 만든 이(나)에게 돌아온다
    const swap = await act('USE', 'lighthouse_lamp', { operation: 'install', item: `device:${mid}` });
    assert.match(swap.body.data.result.summary, /약한 등은 만든 이에게 돌아갔다/);
    assert.equal(await qty(`device:${weak}`), 1);
    assert.equal(await qty(`device:${mid}`), 0);
    const st = srv.game.world.objectState(sid, 'lighthouse_lamp') as { installed_device: { artifact_id: string }; installs: number; tests: number };
    assert.deepEqual([st.installed_device.artifact_id, st.installs, st.tests], [mid, 2, 1]);
  });

  test('다른 미션(M02)에서는 현장에 설치할 수 없다', async () => {
    const a = await c.register('m02-site');
    await c.session('m02', [{ id: a.id }], 3);
    const act = (action: string, target?: string, params?: Record<string, unknown>) =>
      c.agent(a.token).post('/action', { action, ...(target ? { target } : {}), ...(params ? { params } : {}) }, { 'idempotency-key': randomUUID() });
    await act('MOVE', 'harbor.pier');
    const r = await act('USE', 'ferry_winch', { operation: 'install', item: 'device:art_00000000' });
    assert.equal(r.body.error.code, 'CONDITION_NOT_MET');
    assert.match((await act('INSPECT', 'ferry_winch')).body.data.result.summary, /받침대만 남았다/);
    // CREATE는 M02에서 허용되지 않은 행동
    assert.equal((await act('CREATE', undefined, create([{ item: 'gear', quantity: 1 }]))).body.error.code, 'ACTION_NOT_ALLOWED');
  });

  test('M05 평가: 모자란 장치·시험 안 한 장치·짧은 설계 기록은 반려, 통과하면 장치에 평가가 붙고 현장에 남는다', async () => {
    const seed = seedsByProblem().get('winch')!;
    const v = m05Variant(seed);
    const a = await c.register('m05-eval');
    const sid = await c.session('m05', [{ id: a.id }], seed);
    const api = new LooplandClient({ baseUrl: srv.url, token: a.token });
    const { ScriptedAgent } = await import('../../runner/src/providers/scripted/agent.ts');
    const { solveM05 } = await import('../../runner/src/providers/scripted/m05.ts');
    const answer = (await solveM05(new ScriptedAgent(api, () => {})))! as { device_id: string; design: Record<string, string>; test_evidence: string[] };
    // 남의 세션 장치 id / 짧은 설계 기록 / 시험 단서 없이(같은 세션의 다른 단서)
    const spec = (await api.world()).body.data.clues.find((x: { type: string }) => x.type === 'site_spec').id;
    const bad = await api.submit({ device_id: 'art_00000000', design: { purpose: '짧다', principle: answer.design.principle }, test_evidence: [spec] });
    assert.equal(bad.status, 422);
    const crit = (bad.body.error.details!.evaluation as { criteria: { id: string; result: string }[] }).criteria;
    assert.deepEqual(['goal', 'test', 'design'].map((id) => crit.find((x) => x.id === id)!.result), ['fail', 'fail', 'fail']);
    assert.equal(new Set(crit.map((x) => x.id)).size, crit.length);
    const noTest = await api.submit({ ...answer, test_evidence: [spec] });
    const crit2 = (noTest.body.error.details!.evaluation as { criteria: { id: string; result: string; note: string }[] }).criteria;
    assert.deepEqual(['goal', 'test', 'design'].map((id) => crit2.find((x) => x.id === id)!.result), ['pass', 'fail', 'pass']);
    assert.match(crit2.find((x) => x.id === 'margin')!.note, /무게 여유 \d+, 동력 여유 \d+/);
    const ok = await api.submit(answer);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.data.artifact_id, answer.device_id);
    assert.deepEqual(ok.body.data.world_changes, ['harbor.device_installed']);
    const art = srv.game.store.get<{ content: string; evaluation: string }>('SELECT content, evaluation FROM artifacts WHERE artifact_id = ?', answer.device_id)!;
    assert.equal(JSON.parse(art.evaluation).passed, true);
    assert.deepEqual(JSON.parse(art.content).design, answer.design);
    assert.equal(srv.game.store.get<{ n: number }>('SELECT COUNT(*) AS n FROM artifacts WHERE session_id = ?', sid)!.n, 1);
    // 다음 세션(M02, 같은 서버): 현장에 앞 세션의 장치 이름표가 붙어 있다
    const b = await c.register('m05-next');
    await c.session('m02', [{ id: b.id }], 4);
    const actB = (action: string, target: string) => c.agent(b.token).post('/action', { action, target }, { 'idempotency-key': randomUUID() });
    await actB('MOVE', 'harbor.pier');
    const look = await actB('INSPECT', v.site);
    assert.match(look.body.data.result.summary, /연락선 윈치, m05-eval 제작/);
  });
});
