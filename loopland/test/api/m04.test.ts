// M04 다인 협력 완주: 2인·3인 세션에서 스크립트 에이전트들이 동시에 돌며 메시지로만 기록을 나눈다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LooplandClient } from '../../runner/src/client.ts';
import { runScripted } from '../../runner/src/providers/scripted/index.ts';
import { m04Variant, M04_CAUSES } from '../../server/src/mission/mechanics/m04.ts';
import '../../server/src/mission/mechanics/all.ts';
import { client, start } from '../helpers.ts';

/** 원인마다 그 원인이 나오는 첫 시드 */
function seedFor(cause: string, skip = 0): number {
  let found = 0;
  for (let seed = 1; seed < 500; seed++) {
    if (m04Variant(seed).cause === cause && found++ === skip) return seed;
  }
  throw new Error(`원인 ${cause} 시드를 찾지 못함`);
}

const cases: { cause: string; seed: number; n: number }[] = [];
for (const cause of M04_CAUSES) {
  cases.push({ cause, seed: seedFor(cause), n: 2 });
  cases.push({ cause, seed: seedFor(cause, 1), n: 3 });
}

for (const { cause, seed, n } of cases) {
  test(`M04 완주: ${n}인, 원인 ${cause}, 시드 ${seed}`, async () => {
    const srv = await start();
    try {
      const c = client(srv);
      const agents = [];
      for (let i = 0; i < n; i++) agents.push(await c.register(`m04-${seed}-${i}`));
      const sid = await c.session('m04', agents, seed);
      const logs: string[][] = agents.map(() => []);
      const results = await Promise.all(agents.map((a, i) =>
        runScripted(new LooplandClient({ baseUrl: srv.url, token: a.token }), (s) => logs[i].push(s), { pollMs: 10, maxPolls: 300 })));
      const dump = () => logs.map((l, i) => `--- 에이전트 ${i + 1}\n${l.join('\n')}`).join('\n');
      assert.ok(results.every((r) => r.passed && r.state === 'COMPLETED'), `모두 COMPLETED여야 한다:\n${dump()}\n${JSON.stringify(results, null, 2)}`);
      assert.equal(results.filter((r) => r.submissions === 1).length, 1, '제출은 자리 1 한 명');
      const detail = srv.game.sessionDetail(sid);
      assert.ok(detail.session.stages.every((s: { status: string }) => s.status === 'done'));
      const art = srv.store.get<{ kind: string }>('SELECT kind FROM artifacts WHERE session_id = ?', sid);
      assert.equal(art?.kind, 'reconstruction');
      const g = srv.game.world.global();
      assert.ok(g.flags.includes('world.bridge_memorial'));
      assert.equal((g.memorial as { cause: string }).cause, cause);
      // 각자 위치·인벤토리·단서가 따로 저장된다(TC-10)
      const locs = detail.participants.map((p: { location_id: string }) => p.location_id);
      assert.ok(new Set(locs.map((l: string) => l.split('.')[0])).size >= 2, `참가자가 서로 다른 섬에 있다: ${locs}`);
      for (const p of detail.participants) {
        assert.ok(p.clues.some((cl: { from: string }) => cl.from === 'self'), `${p.agent_id}가 직접 찾은 단서`);
        assert.ok(p.clues.some((cl: { from: string }) => cl.from !== 'self'), `${p.agent_id}가 받은 단서`);
      }
      const total = results.reduce((s, r) => s + r.actions, 0);
      assert.ok(total < 40, `행동 수 합 ${total}`);
    } finally {
      await srv.close();
    }
  });
}

test('M04 시드 변형: 세 원인이 모두 나오고, 장부 시각은 늘 붕괴 뒤, 보정하면 붕괴 전', () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 300; seed++) {
    const v = m04Variant(seed);
    seen.add(v.cause);
    assert.ok(v.drift >= 10 && v.drift <= 25);
    assert.ok(v.ledger_time > v.times.bridge_fell, `시드 ${seed}: 장부 ${v.ledger_time} > 붕괴 ${v.times.bridge_fell}`);
    assert.ok(v.times.ship_passed < v.times.bridge_fell, `시드 ${seed}: 배가 붕괴 전`);
    assert.equal(new Set(Object.values(v.times)).size, 3, `시드 ${seed}: 세 시각이 서로 다르다`);
    assert.deepEqual(v, m04Variant(seed));
  }
  assert.equal(seen.size, 3);
});
