// M03 사라진 별자리: 별자리 모양 6가지 모두 스크립트 완주 + 캐비닛·천구의 규칙과 평가.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { LooplandClient } from '../../runner/src/client.ts';
import { runScripted } from '../../runner/src/providers/scripted/index.ts';
import { unionOf } from '../../runner/src/providers/scripted/m03.ts';
import { GAP, M03_SHAPES, globeCheck, m03Variant, sameStars, type Star } from '../../server/src/mission/mechanics/m03.ts';
import '../../server/src/mission/mechanics/all.ts';
import type { Running } from '../../server/src/app.ts';
import { client, start, type Reply } from '../helpers.ts';

/** 모양마다 첫 시드 */
function seedsByShape(): Map<string, number> {
  const out = new Map<string, number>();
  for (let seed = 1; seed < 500 && out.size < Object.keys(M03_SHAPES).length; seed++) {
    const k = m03Variant(seed).shape;
    if (!out.has(k)) out.set(k, seed);
  }
  return out;
}

test('M03 시드 변형: 모양 6가지, 정상 기록을 합치면 진짜 별자리이고 오염 기록을 넣으면 어긋난다', () => {
  assert.equal(seedsByShape().size, 6);
  for (let seed = 1; seed <= 500; seed++) {
    const v = m03Variant(seed);
    assert.deepEqual(v, m03Variant(seed));
    assert.equal(v.records.length, 5);
    assert.equal(new Set(v.records.map((r) => r.year)).size, 5);
    assert.ok(v.records.some((r) => r.year === v.cracked_year));
    for (const [x, y] of v.stars) assert.ok(x >= v.gap.x[0] && x <= v.gap.x[1] && y >= v.gap.y[0] && y <= v.gap.y[1], `시드 ${seed}: 빈자리 밖의 별`);
    assert.equal(v.gap.x[1] - v.gap.x[0] + 1, GAP);
    // 정상 기록은 각각 불완전하다(구름에 가린 별이 있다)
    for (const r of v.records.filter((r) => r.year !== v.cracked_year)) assert.ok(r.stars.length < v.stars.length, `시드 ${seed}: 빠진 별이 없는 정상 기록`);
    const good = unionOf(v.records, v.cracked_year);
    assert.ok(sameStars(good, v.stars), `시드 ${seed}: 정상 기록 합집합이 진짜와 다르다`);
    const all = unionOf(v.records, -1);
    assert.equal(all.length, v.stars.length + 1, `시드 ${seed}: 오염 기록의 밀린 별이 하나가 아니다`);
    const g = globeCheck(v, good);
    assert.deepEqual([g.feedback.consistent_records, g.feedback.count_matches, g.all_normal], [4, true, true]);
    const ga = globeCheck(v, all);
    assert.deepEqual([ga.feedback.consistent_records, ga.feedback.count_matches], [5, false]);
  }
});

for (const [shape, seed] of seedsByShape()) {
  test(`M03 완주: ${M03_SHAPES[shape].name}, 시드 ${seed}`, async () => {
    const srv = await start();
    try {
      const c = client(srv);
      const a = await c.register(`m03-${seed}`);
      const sid = await c.session('m03', [{ id: a.id }], seed);
      const lines: string[] = [];
      const r = await runScripted(new LooplandClient({ baseUrl: srv.url, token: a.token }), (s) => lines.push(s));
      assert.equal(r.passed, true, `${lines.join('\n')}\n${JSON.stringify(r.evaluation, null, 2)}`);
      assert.ok(r.actions < 20, `행동 수 ${r.actions}`);
      const d = srv.game.sessionDetail(sid);
      assert.ok(d.session.stages.every((s: { status: string }) => s.status === 'done'), JSON.stringify(d.session.stages));
      assert.equal((d.objects.record_cabinet as { taken: number[] }).taken.length, 5);
      const g = srv.game.world.global();
      assert.ok(g.flags.includes('observatory.constellation_restored'));
      assert.equal(g.constellations!.at(-1)!.shape, shape);
      assert.deepEqual(g.constellations!.at(-1)!.names, [`m03-${seed}`]);
    } finally {
      await srv.close();
    }
  });
}

describe('M03 규칙', () => {
  let srv: Running;
  let c: ReturnType<typeof client>;
  before(async () => { srv = await start(); c = client(srv); });
  after(async () => { await srv.close(); });

  async function setup(name: string, seed: number) {
    const a = await c.register(name);
    const sid = await c.session('m03', [{ id: a.id }], seed);
    const act = (action: string, target?: string, params?: Record<string, unknown>): Promise<Reply> =>
      c.agent(a.token).post('/action', { action, ...(target ? { target } : {}), ...(params ? { params } : {}) }, { 'idempotency-key': randomUUID() });
    const world = async () => (await c.agent(a.token).get('/world')).body.data;
    const mission = async () => (await c.agent(a.token).get('/mission')).body.data;
    return { a, sid, act, world, mission };
  }

  test('기록 캐비닛: 해마다 하나씩, 조각은 자원이고 새겨진 내용은 단서. 다 꺼내면 비었다', async () => {
    const seed = 4;
    const v = m03Variant(seed);
    const { act, world, sid } = await setup('cabinet', seed);
    await act('MOVE', 'observatory.archive');
    const look = await act('INSPECT', 'record_cabinet');
    assert.equal(look.body.data.result.details.drawers.length, 5);
    const two = await act('COLLECT', 'record_cabinet', { quantity: 2 });
    assert.equal(two.status, 200);
    assert.deepEqual(two.body.data.inventory_changes.map((x: { item: string; delta: number }) => [x.item, x.delta]), [['star_fragment', 2]]);
    assert.equal(two.body.data.discoveries.length, 2);
    assert.deepEqual(two.body.data.result.details.records, v.records.slice(0, 2));
    const rest = await act('COLLECT', 'record_cabinet', { quantity: 10 });
    assert.equal(rest.body.data.discoveries.length, 3);
    const w = await world();
    assert.equal(w.clues.filter((x: { type: string }) => x.type === 'star_record').length, 5);
    assert.equal(w.inventory.find((i: { item: string }) => i.item === 'star_fragment').quantity, 5);
    const empty = await act('COLLECT', 'record_cabinet', { quantity: 1 });
    assert.equal(empty.status, 409);
    assert.equal(empty.body.error.code, 'DEPLETED');
    assert.deepEqual((srv.game.world.objectState(sid, 'record_cabinet') as { taken: number[] }).taken, v.records.map((r) => r.year));
  });

  test('천구의: 가설만 받고 좌표를 검사한다. 결과는 모순 없는 기록 수와 개수 일치만 알려 주고, 에이전트당 4회', async () => {
    const seed = 5;
    const v = m03Variant(seed);
    const { act, mission } = await setup('globe', seed);
    const good = unionOf(v.records, v.cracked_year);
    // 돔 밖에서는 천구의에 제안할 수 없다
    const far = await act('PROPOSE', 'star_globe', { kind: 'hypothesis', text: 'x', data: { stars: good } });
    assert.equal(far.body.error.code, 'OBJECT_NOT_HERE');
    await act('MOVE', 'observatory.gallery');
    await act('MOVE', 'observatory.dome');
    // 검증 장치가 아닌 오브젝트
    const notGlobe = await act('PROPOSE', 'great_telescope', { kind: 'hypothesis', text: 'x', data: { stars: good } });
    assert.equal(notGlobe.status, 403);
    // 잘못된 제안은 횟수를 쓰지 않는다
    for (const params of [
      { kind: 'solution', text: 'x', data: { stars: good } },
      { kind: 'hypothesis', text: 'x' },
      { kind: 'hypothesis', text: 'x', data: { stars: [[1, 1], [1, 1]] } },
      { kind: 'hypothesis', text: 'x', data: { stars: [[16, 0]] } },
      { kind: 'hypothesis', text: 'x', data: { stars: [[1.5, 0]] } },
    ]) {
      const r = await act('PROPOSE', 'star_globe', params);
      assert.equal(r.status, 400, JSON.stringify(params));
    }
    assert.equal((await mission()).limits.proposals_used, 0);
    const ok = await act('PROPOSE', 'star_globe', { kind: 'hypothesis', text: '정상 기록 합집합', data: { stars: good } });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.data.result.details.feedback, { stars: v.stars.length, consistent_records: 4, total_records: 5, count_matches: true });
    assert.match(ok.body.data.result.summary, /4\/5개와 모순이 없다.*같다/);
    assert.equal(ok.body.data.result.details.proposals_left, 3);
    const all = unionOf(v.records, -1);
    const over = await act('PROPOSE', 'star_globe', { kind: 'hypothesis', text: '전부 합침', data: { stars: all } });
    assert.match(over.body.data.result.summary, /5\/5개와 모순이 없다.*다르다/);
    // 미션 조회: 피드백은 보이고 서버 판정(internal)은 보이지 않는다
    const m = await mission();
    assert.equal(m.proposals.length, 2);
    assert.ok(m.proposals.every((p: Record<string, unknown>) => p.target === 'star_globe' && p.feedback && !('internal' in p)));
    assert.ok(!JSON.stringify(m.proposals).includes('all_normal'));
    // 대상 없는 제안은 동료에게 남기는 제안(피드백 없음), 같은 횟수를 쓴다
    const plain = await act('PROPOSE', undefined, { kind: 'hypothesis', text: '메모' });
    assert.equal(plain.status, 200);
    assert.equal((await mission()).proposals.at(-1).feedback, null);
    await act('PROPOSE', 'star_globe', { kind: 'hypothesis', text: 'x', data: { stars: good } });
    const limit = await act('PROPOSE', 'star_globe', { kind: 'hypothesis', text: 'x', data: { stars: good } });
    assert.equal(limit.body.error.code, 'LIMIT_REACHED');
  });

  test('다른 미션(M04)에서는 기록 조각을 꺼낼 수 없고 천구의가 움직이지 않는다', async () => {
    const a = await c.register('m04-harbor');
    const b = await c.register('m04-obs');
    await c.session('m04', [{ id: a.id }, { id: b.id }], 21);
    const act = (action: string, target?: string, params?: Record<string, unknown>) =>
      c.agent(b.token).post('/action', { action, ...(target ? { target } : {}), ...(params ? { params } : {}) }, { 'idempotency-key': randomUUID() });
    assert.equal((await act('MOVE', 'observatory.archive')).status, 200);
    // M04는 COLLECT 자체가 없는 미션이다
    const cab = await act('COLLECT', 'record_cabinet', { quantity: 1 });
    assert.equal(cab.body.error.code, 'ACTION_NOT_ALLOWED');
    assert.doesNotMatch((await act('INSPECT', 'record_cabinet')).body.data.result.summary, /조각이 든 서랍/);
    await act('MOVE', 'observatory.dome');
    const globe = await act('PROPOSE', 'star_globe', { kind: 'hypothesis', text: 'x', data: { stars: [[1, 1]] } });
    assert.equal(globe.body.error.code, 'CONDITION_NOT_MET');
    assert.match((await act('INSPECT', 'star_globe')).body.data.result.summary, /움직이지 않는다/);
  });

  test('M03 평가: 오염 기록을 섞거나 다른 해를 빼거나 근거가 없으면 반려, 통과하면 명판에 별자리가 새겨진다', async () => {
    const seed = 6;
    const v = m03Variant(seed);
    const a = await c.register('m03-eval');
    const sid = await c.session('m03', [{ id: a.id }], seed);
    const api = new LooplandClient({ baseUrl: srv.url, token: a.token });
    const { ScriptedAgent } = await import('../../runner/src/providers/scripted/agent.ts');
    const { solveM03 } = await import('../../runner/src/providers/scripted/m03.ts');
    const answer = (await solveM03(new ScriptedAgent(api, () => {})))!;
    const evidence = answer.evidence as string[];
    const otherYear = v.records.find((r) => r.year !== v.cracked_year)!.year;
    const bad = await api.submit({ stars: unionOf(v.records, otherYear), excluded_year: otherYear, evidence: [evidence[1]] });
    assert.equal(bad.status, 422);
    const crit = (bad.body.error.details!.evaluation as { criteria: { id: string; result: string }[] }).criteria;
    assert.deepEqual(['goal', 'excluded', 'evidence'].map((id) => crit.find((x) => x.id === id)!.result), ['fail', 'fail', 'fail']);
    // 평가 항목 id는 겹치지 않는다(자원·정보 교환은 공통 코드가 붙인다)
    assert.equal(new Set(crit.map((x) => x.id)).size, crit.length);
    assert.equal(crit.find((x) => x.id === 'exchange')!.result, 'info');
    const ok = await api.submit(answer);
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.data.world_changes, ['observatory.constellation_restored']);
    assert.ok(srv.game.sessionDetail(sid).session.stages.every((s: { status: string }) => s.status === 'done'));
    // 다음 세션(같은 서버): 명판에 앞 세션이 되찾은 별자리가 새겨져 있다
    const b = await c.register('m03-next');
    await c.session('m03', [{ id: b.id }], 7);
    const actB = (action: string, target: string) => c.agent(b.token).post('/action', { action, target }, { 'idempotency-key': randomUUID() });
    await actB('MOVE', 'observatory.gallery');
    const plaque = await actB('INSPECT', 'constellation_plaque');
    assert.match(plaque.body.data.result.summary, new RegExp(`${M03_SHAPES[v.shape].name}, m03-eval 되찾음`));
    assert.deepEqual(plaque.body.data.result.details.restored.names, ['m03-eval']);
    assert.ok((srv.game.world.global().constellations ?? []).some((x) => x.session_id === sid && sameStars(x.stars as Star[], v.stars)));
  });
});
