// 콘텐츠 품질 자동 검사 (TEST_PLAN 4절, 설계 9-3).
// 정적 검사(밀도, 겹치는 오브젝트)와, 모든 미션 × 모든 변형을 스크립트 에이전트로 API만 써서 끝까지 푼 실행 기록으로 보는 검사
// (행동 종류, 행동 분포, 방문 장소 수, 수집 보상 조합)와 세계 변화가 다음 세션을 바꾸는지.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { LooplandClient } from '../../runner/src/client.ts';
import { runScripted } from '../../runner/src/providers/scripted/index.ts';
import { loadContent } from '../../server/src/content/loader.ts';
import { allClueRecipes } from '../../server/src/interaction/clueRecipes.ts';
import '../../server/src/interaction/actions.ts';
import { setupFor } from '../../server/src/mission/mechanics/index.ts';
import { m02Variant } from '../../server/src/mission/mechanics/m02.ts';
import { m03Variant } from '../../server/src/mission/mechanics/m03.ts';
import { m04Variant } from '../../server/src/mission/mechanics/m04.ts';
import { isComponent, m05Variant } from '../../server/src/mission/mechanics/m05.ts';
import '../../server/src/mission/mechanics/all.ts';
import type { Running } from '../../server/src/app.ts';
import { client, start } from '../helpers.ts';

const content = loadContent();

test('밀도: 지역 3, 미션 5, 미션별 단계 3 이상, 오브젝트 20 이상, 조합 가능한 자원·단서 유형 12 이상', () => {
  assert.equal(content.areas.size, 3);
  assert.equal(content.missions.size, 5);
  for (const m of content.missions.values()) assert.ok(m.stages.length >= 3, `${m.id} 단계 ${m.stages.length}`);
  assert.ok(content.objects.size >= 20, `오브젝트 ${content.objects.size}`);
  const combinable = new Set<string>();
  for (const r of content.recipes) for (const i of [...r.inputs, r.output]) combinable.add(`item:${i.item}`);
  for (const r of allClueRecipes()) for (const t of [...r.inputs, r.output]) combinable.add(`clue:${t}`);
  for (const i of content.items.values()) if (isComponent(i.props)) combinable.add(`item:${i.id}`);
  assert.ok(combinable.size >= 12, `조합 가능한 유형 ${combinable.size}`);
  // 미션 구조가 서로 다르다
  assert.equal(new Set([...content.missions.values()].map((m) => m.structure)).size, 5);
});

test('오브젝트끼리 겹치지 않는다: 역할·요약이 서로 다르고, 결과 문장이 있는 오브젝트는 저만의 문장이 하나 이상 있다', () => {
  const objs = [...content.objects.values()];
  assert.equal(new Set(objs.map((o) => o.id)).size, objs.length);
  assert.equal(new Set(objs.map((o) => o.role)).size, objs.length, '같은 역할 설명');
  assert.equal(new Set(objs.map((o) => o.summary)).size, objs.length, '같은 요약');
  const owners = new Map<string, Set<string>>();
  for (const o of objs) for (const t of Object.values(o.texts ?? {})) (owners.get(t) ?? owners.set(t, new Set()).get(t)!).add(o.id);
  for (const o of objs) {
    const texts = Object.values(o.texts ?? {});
    if (!texts.length) continue;
    assert.ok(texts.some((t) => owners.get(t)!.size === 1), `${o.id}: 모든 결과 문장이 다른 오브젝트와 같다`);
  }
  const sig = (o: (typeof objs)[number]) => JSON.stringify([o.actions, Object.values(o.texts ?? {}).sort()]);
  assert.equal(new Set(objs.map(sig)).size, objs.length, '행동과 결과 문장이 똑같은 오브젝트가 있다');
});

// ---------- 모든 미션 × 모든 변형 완주 ----------

interface Run { mission: string; variant: string; seed: number; agents: number; actions: Record<string, number>; places: Set<string>; collects: Map<string, Set<string>> }

/** 변형 종류마다 첫 시드 */
function classes(): { mission: string; variant: string; seed: number; agents: number }[] {
  const out: { mission: string; variant: string; seed: number; agents: number }[] = [];
  const firstSeeds = (mission: string, key: (seed: number) => string, agents = 1) => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 500; seed++) {
      const k = key(seed);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ mission, variant: k, seed, agents });
    }
  };
  firstSeeds('m01', (s) => String(setupFor(content.missions.get('m01')!, s, []).variant.cause));
  firstSeeds('m02', (s) => m02Variant(s).order.join('>'));
  firstSeeds('m03', (s) => m03Variant(s).shape);
  firstSeeds('m04', (s) => m04Variant(s).cause, 2);
  firstSeeds('m04', (s) => m04Variant(s).cause, 3);
  firstSeeds('m05', (s) => m05Variant(s).problem);
  return out;
}

describe('모든 미션 × 모든 변형을 스크립트 에이전트가 API만으로 완주한다', () => {
  let srv: Running;
  const runs: Run[] = [];
  before(async () => { srv = await start(); });
  after(async () => { await srv.close(); });

  const all = classes();
  test('변형 종류 수', () => {
    const per = (m: string) => all.filter((c) => c.mission === m).length;
    assert.deepEqual([per('m01'), per('m02'), per('m03'), per('m04'), per('m05')], [3, 6, 6, 6, 3]);
  });

  for (const cl of all) {
    test(`${cl.mission} ${cl.variant} (${cl.agents}명, 시드 ${cl.seed})`, async () => {
      const c = client(srv);
      const agents = [];
      for (let i = 0; i < cl.agents; i++) agents.push(await c.register(`q-${cl.mission}-${cl.seed}-${cl.agents}-${i}`));
      const sid = await c.session(cl.mission, agents.map((a) => ({ id: a.id })), cl.seed);
      const results = await Promise.all(agents.map((a) => runScripted(new LooplandClient({ baseUrl: srv.url, token: a.token }), () => {}, { pollMs: 20, maxPolls: 1000 })));
      assert.ok(results.every((r) => r.passed), JSON.stringify(results.map((r) => [r.state, r.evaluation])));
      // 실행 기록: 적용된 행동만
      const rows = srv.game.store.all<{ action: string; target: string | null; payload: string }>(
        `SELECT action, target, payload FROM event_logs WHERE session_id = ? AND type = 'action' AND ok = 1 ORDER BY event_id`, sid);
      const run: Run = { ...cl, actions: {}, places: new Set(), collects: new Map() };
      const slots = srv.game.missions.slots(srv.game.missions.def(cl.mission), cl.agents, []);
      for (const p of srv.game.sessions.participants(sid)) run.places.add(slots[p.slot - 1].start_location);
      for (const r of rows) {
        run.actions[r.action] = (run.actions[r.action] ?? 0) + 1;
        if (r.action === 'MOVE' && r.target) run.places.add(r.target);
        if (r.action === 'COLLECT' && r.target) {
          const got = (JSON.parse(r.payload).inventory_changes as { item: string; delta: number }[]).filter((x) => x.delta > 0).map((x) => x.item);
          for (const it of got) (run.collects.get(r.target) ?? run.collects.set(r.target, new Set()).get(r.target)!).add(it);
        }
      }
      runs.push(run);
    });
  }

  test('미션마다 행동 종류 3가지 이상, 장소 3곳 이상 방문', (t) => {
    for (const m of ['m01', 'm02', 'm03', 'm04', 'm05']) {
      const rs = runs.filter((r) => r.mission === m);
      t.diagnostic(`${m}: 행동 종류 ${Math.min(...rs.map((r) => Object.keys(r.actions).length))}~${Math.max(...rs.map((r) => Object.keys(r.actions).length))}, 방문 장소 ${Math.min(...rs.map((r) => r.places.size))}~${Math.max(...rs.map((r) => r.places.size))}`);
    }
    for (const r of runs) {
      assert.ok(Object.keys(r.actions).length >= 3, `${r.mission} ${r.variant}: 행동 종류 ${JSON.stringify(r.actions)}`);
      assert.ok(r.places.size >= 3, `${r.mission} ${r.variant}: 방문 장소 ${[...r.places]}`);
    }
  });

  test('미션끼리 행동 분포가 다르다(행동 비율의 차이 합 0.3 이상)', (t) => {
    const dist = new Map<string, Record<string, number>>();
    for (const r of runs) {
      const d = dist.get(r.mission) ?? {};
      for (const [k, n] of Object.entries(r.actions)) d[k] = (d[k] ?? 0) + n;
      dist.set(r.mission, d);
    }
    const norm = (d: Record<string, number>) => {
      const total = Object.values(d).reduce((a, b) => a + b, 0);
      return Object.fromEntries(Object.entries(d).map(([k, n]) => [k, n / total]));
    };
    const ms = [...dist.keys()].sort();
    for (const m of ms) t.diagnostic(`${m}: ${Object.entries(norm(dist.get(m)!)).map(([k, v]) => `${k} ${(v * 100).toFixed(0)}%`).join(', ')}`);
    for (let i = 0; i < ms.length; i++) {
      for (let j = i + 1; j < ms.length; j++) {
        const a = norm(dist.get(ms[i])!);
        const b = norm(dist.get(ms[j])!);
        const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
        const l1 = [...keys].reduce((s, k) => s + Math.abs((a[k] ?? 0) - (b[k] ?? 0)), 0);
        t.diagnostic(`${ms[i]}-${ms[j]} ${l1.toFixed(2)}`);
        assert.ok(l1 >= 0.3, `${ms[i]}와 ${ms[j]}의 행동 분포가 거의 같다 (${l1.toFixed(2)})`);
      }
    }
  });

  test('수집 오브젝트끼리 주는 자원 조합이 겹치지 않는다', () => {
    const merged = new Map<string, Set<string>>();
    for (const r of runs) for (const [obj, items] of r.collects) for (const it of items) (merged.get(obj) ?? merged.set(obj, new Set()).get(obj)!).add(it);
    const sigs = [...merged.entries()].map(([obj, items]) => [obj, [...items].sort().join('+')] as const);
    assert.ok(sigs.length >= 5, `수집한 오브젝트 ${sigs.length}`);
    assert.equal(new Set(sigs.map(([, s]) => s)).size, sigs.length, JSON.stringify(sigs));
  });
});

// ---------- 세계 변화 ----------

test('세계 변화가 다음 세션 결과를 바꾼다: 미션마다 통과 전후로 같은 조사·준비 결과가 달라진다', async () => {
  const srv = await start();
  try {
    const c = client(srv);
    let n = 0;
    const solve = async (mission: string, seed: number, agents = 1) => {
      const list = [];
      for (let i = 0; i < agents; i++) list.push(await c.register(`w-${n++}`));
      await c.session(mission, list.map((a) => ({ id: a.id })), seed);
      const rs = await Promise.all(list.map((a) => runScripted(new LooplandClient({ baseUrl: srv.url, token: a.token }), () => {}, { pollMs: 20, maxPolls: 1000 })));
      assert.ok(rs.every((r) => r.passed), `${mission} 통과 실패`);
    };
    /** 새 세션을 열고 이동 경로를 따라간 뒤 대상을 조사(또는 보이는 오브젝트·인벤토리를 본다) */
    const observe = async (mission: string, seed: number, path: string[], target: string | null) => {
      const a = await c.register(`w-${n++}`);
      const extra = mission === 'm04' ? [await c.register(`w-${n++}`)] : [];
      const sid = await c.session(mission, [{ id: a.id }, ...extra.map((b) => ({ id: b.id }))], seed);
      const act = (action: string, t: string) => c.agent(a.token).post('/action', { action, target: t }, { 'idempotency-key': randomUUID() });
      for (const p of path) await act('MOVE', p);
      const world = (await c.agent(a.token).get('/world')).body.data;
      const summary = target ? (await act('INSPECT', target)).body.data.result.summary as string : '';
      await c.op('POST', `/sessions/${sid}/abort`, { reason: '관찰 끝' });
      return { summary, world };
    };

    // M01 → 다음 M05 세션 키트에 물빛 유리
    const kit = async () => (await observe('m05', 3, [], null)).world.inventory.map((i: { item: string }) => i.item) as string[];
    assert.ok(!(await kit()).includes('river_glass'));
    await solve('m01', 1);
    assert.ok((await kit()).includes('river_glass'));
    // M02 → 케이블 리프트 표시등
    const lift = async () => (await observe('m02', 3, ['harbor.warehouse', 'harbor.lighthouse'], 'cable_lift')).summary;
    const liftBefore = await lift();
    await solve('m02', 1);
    assert.notEqual(await lift(), liftBefore);
    // M03 → 별자리 명판에 되찾은 별자리
    const plaque = async () => (await observe('m03', 5, ['observatory.gallery'], 'constellation_plaque')).summary;
    const plaqueBefore = await plaque();
    await solve('m03', 1);
    assert.notEqual(await plaque(), plaqueBefore);
    // M04 → 유리숲 착륙장에 기념 명판
    const memorial = async () => ((await observe('m04', 22, [], null)).world.objects as { id: string }[]).some((o) => o.id === 'bridge_memorial');
    assert.equal(await memorial(), false);
    await solve('m04', 21, 2);
    assert.equal(await memorial(), true);
    // M05 → 현장에 장치 이름표(M02 세션에서 연락선 윈치 조사)
    const winch = async () => (await observe('m02', 4, [], 'ferry_winch')).summary;
    const winchBefore = await winch();
    await solve('m05', [...Array(50).keys()].map((i) => i + 1).find((s) => m05Variant(s).problem === 'winch')!);
    assert.notEqual(await winch(), winchBefore);
  } finally {
    await srv.close();
  }
});
