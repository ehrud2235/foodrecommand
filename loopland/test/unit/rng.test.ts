import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../../shared/rng.ts';

test('같은 시드와 이름이면 같은 수열', () => {
  const a = createRng(42, 'm01');
  const b = createRng(42, 'm01');
  const xs = Array.from({ length: 50 }, () => a.next());
  const ys = Array.from({ length: 50 }, () => b.next());
  assert.deepEqual(xs, ys);
  for (const x of xs) assert.ok(x >= 0 && x < 1);
});

test('시드나 이름이 다르면 다른 수열', () => {
  const base = Array.from({ length: 10 }, ((r) => () => r.next())(createRng(42, 'm01')));
  const otherSeed = Array.from({ length: 10 }, ((r) => () => r.next())(createRng(43, 'm01')));
  const otherStream = Array.from({ length: 10 }, ((r) => () => r.next())(createRng(42, 'm02')));
  assert.notDeepEqual(base, otherSeed);
  assert.notDeepEqual(base, otherStream);
});

test('int는 양끝을 포함하고 범위를 벗어나지 않는다', () => {
  const r = createRng(7);
  const seen = new Set<number>();
  for (let i = 0; i < 2000; i++) {
    const n = r.int(1, 4);
    assert.ok(n >= 1 && n <= 4);
    seen.add(n);
  }
  assert.deepEqual([...seen].sort(), [1, 2, 3, 4]);
});

test('shuffle은 원본을 바꾸지 않고 같은 원소를 돌려준다', () => {
  const src = ['a', 'b', 'c', 'd', 'e'];
  const out = createRng(9).shuffle(src);
  assert.deepEqual(src, ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual([...out].sort(), src);
  assert.deepEqual(createRng(9).shuffle(src), out);
});
