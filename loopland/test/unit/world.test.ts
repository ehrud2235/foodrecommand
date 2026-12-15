import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../../server/src/content/loader.ts';
import { Store } from '../../server/src/data/store.ts';
import { WorldEngine, type GlobalState } from '../../server/src/world/world.ts';

const content = loadContent();
const store = new Store(':memory:');
const world = new WorldEngine(store, content, () => new Date('2026-12-15T00:00:00Z'));
const g = (flags: string[] = []): GlobalState => ({ flags, chronicle: [] });
const ALL = ['forest', 'harbor', 'observatory'];

test('장소 그래프: 같은 섬 이웃은 서로 이어져 있고 모든 장소에 갈 수 있다', () => {
  for (const l of content.locations.values()) {
    for (const n of l.neighbors) {
      const other = content.locations.get(n)!;
      assert.equal(other.area, l.area, `${l.id} → ${n}은 같은 섬이어야 한다`);
      assert.ok(other.neighbors.includes(l.id), `${n} → ${l.id} 역방향이 없다`);
    }
  }
  // 모든 통로가 열린 세계에서 착륙장부터 13곳 모두 도달
  const seen = new Set(['forest.landing']);
  const queue = ['forest.landing'];
  const open = g(['harbor.power_restored', 'observatory.constellation_restored']);
  while (queue.length) {
    const cur = queue.shift()!;
    for (const e of world.exits(cur, ALL, open)) {
      if (e.open && !seen.has(e.to)) { seen.add(e.to); queue.push(e.to); }
    }
  }
  assert.equal(seen.size, content.locations.size);
  assert.equal(content.locations.size, 13);
});

test('출구: 통로는 양방향이고, 플래그가 없으면 닫혀 이유와 힌트를 준다', () => {
  const fromLighthouse = world.exits('harbor.lighthouse', ALL, g()).find((e) => e.via === 'cable_lift')!;
  assert.equal(fromLighthouse.to, 'observatory.lift');
  assert.equal(fromLighthouse.open, false);
  assert.equal(fromLighthouse.reason, '케이블 리프트에 전력이 없다.');
  assert.ok(fromLighthouse.hint);
  const back = world.exits('observatory.lift', ALL, g()).find((e) => e.via === 'cable_lift')!;
  assert.equal(back.to, 'harbor.lighthouse');
  assert.equal(world.exits('harbor.lighthouse', ALL, g(['harbor.power_restored'])).find((e) => e.via === 'cable_lift')!.open, true);
  // 구름다리는 처음부터 열려 있지만, 미션이 항구를 허용하지 않으면 닫힘
  assert.equal(world.exits('forest.landing', ALL, g()).find((e) => e.via === 'cloud_bridge')!.open, true);
  const bridge = world.exits('forest.landing', ['forest'], g()).find((e) => e.via === 'cloud_bridge')!;
  assert.equal(bridge.open, false);
  assert.match(bridge.reason!, /기계항구/);
});

test('이동 검사: 이웃 아님, 허용 안 된 섬, 닫힌 통로를 구분한다', () => {
  assert.equal(world.checkMove('forest.landing', 'forest.grove', ['forest'], g()).id, 'forest.grove');
  assert.throws(() => world.checkMove('forest.landing', 'forest.sluice', ['forest'], g()), { code: 'NOT_ADJACENT' });
  assert.throws(() => world.checkMove('forest.landing', 'forest.landing', ['forest'], g()), { code: 'NOT_ADJACENT' });
  assert.throws(() => world.checkMove('forest.landing', 'nowhere', ['forest'], g()), { code: 'NOT_ADJACENT' });
  assert.throws(() => world.checkMove('forest.landing', 'harbor.pier', ['forest'], g()), { code: 'AREA_NOT_ALLOWED' });
  assert.equal(world.checkMove('forest.landing', 'harbor.pier', ['forest', 'harbor'], g()).id, 'harbor.pier');
  assert.throws(() => world.checkMove('harbor.lighthouse', 'observatory.lift', ALL, g()), (e: any) => e.code === 'PATH_BLOCKED' && e.details.via === 'cable_lift');
  assert.equal(world.checkMove('harbor.lighthouse', 'observatory.lift', ALL, g(['harbor.power_restored'])).id, 'observatory.lift');
});

test('보이는 오브젝트는 조건(빛의 위상)을 따른다', () => {
  const ctx = (phase: string) => ({ session: { light_phase: phase as any, flags: [] }, global: g(), missionId: 'm01' });
  const knotLoc = content.objects.get('root_knot')!.location;
  const ids = (phase: string) => world.visibleObjects(knotLoc, ctx(phase)).map((o) => o.id);
  assert.ok(ids('dusk').includes('root_knot'));
  assert.ok(!ids('noon').includes('root_knot'));
});

test('빛의 위상은 새벽 → 정오 → 황혼 → 밤 → 새벽 순서', () => {
  assert.equal(WorldEngine.nextPhase('dawn'), 'noon');
  assert.equal(WorldEngine.nextPhase('noon'), 'dusk');
  assert.equal(WorldEngine.nextPhase('dusk'), 'night');
  assert.equal(WorldEngine.nextPhase('night'), 'dawn');
});
