// M01 시드 변형별 완주: 스크립트 에이전트가 API만으로 원인을 찾고 복구하고 제출한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LooplandClient } from '../../runner/src/client.ts';
import { runScripted } from '../../runner/src/providers/scripted/index.ts';
import { loadContent } from '../../server/src/content/loader.ts';
import { setupFor } from '../../server/src/mission/mechanics/index.ts';
import '../../server/src/mission/mechanics/all.ts';
import { client, start } from '../helpers.ts';

const def = loadContent().missions.get('m01')!;

/** 원인마다 그 원인이 나오는 첫 시드 몇 개(테스트용으로 서버 변형 함수를 직접 부른다). */
export function seedsByCause(count = 2): Record<string, number[]> {
  const out: Record<string, number[]> = { root_knot: [], shard_pile: [], mirror_misaligned: [] };
  for (let seed = 1; seed < 500 && Object.values(out).some((v) => v.length < count); seed++) {
    const cause = setupFor(def, seed, []).variant.cause as string;
    if (out[cause].length < count) out[cause].push(seed);
  }
  return out;
}

const seeds = seedsByCause(2);

for (const [cause, list] of Object.entries(seeds)) {
  for (const seed of list) {
    test(`M01 완주: 원인 ${cause}, 시드 ${seed}`, async () => {
      const srv = await start();
      try {
        const c = client(srv);
        const a = await c.register(`m01-${seed}`);
        const sid = await c.session('m01', [{ id: a.id }], seed);
        const lines: string[] = [];
        const r = await runScripted(new LooplandClient({ baseUrl: srv.url, token: a.token }), (s) => lines.push(s));
        assert.equal(r.passed, true, `통과해야 한다:\n${lines.join('\n')}\n${JSON.stringify(r.evaluation, null, 2)}`);
        assert.equal(r.state, 'COMPLETED');
        assert.ok(r.actions < 60, `행동 수 ${r.actions}`);
        const detail = srv.game.sessionDetail(sid);
        assert.equal(detail.session.state, 'COMPLETED');
        assert.ok(detail.session.stages.every((s: { status: string }) => s.status === 'done'));
        assert.equal(srv.store.all('SELECT 1 FROM artifacts WHERE session_id = ?', sid).length, 1, '탐험 기록 결과물 1개');
        assert.ok(srv.game.world.global().flags.includes('forest.stream_restored'), '세계 변화');
        const m = await c.agent(a.token).get('/mission');
        assert.equal(m.body.data.state, 'COMPLETED');
        assert.equal(m.body.data.last_evaluation.passed, true);
        const w = await c.agent(a.token).get('/world');
        assert.equal(w.body.data.agent.status, 'COMPLETED');
      } finally {
        await srv.close();
      }
    });
  }
}

test('시드 변형: 세 원인이 모두 나오고, 같은 시드는 같은 변형', () => {
  for (const list of Object.values(seeds)) assert.equal(list.length, 2);
  for (const seed of [1, 2, 3, 77]) assert.deepEqual(setupFor(def, seed, []), setupFor(def, seed, []));
});
