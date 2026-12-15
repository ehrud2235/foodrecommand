import { test } from 'node:test';
import assert from 'node:assert/strict';
import { josa } from '../../shared/korean.ts';
import { loadContent } from '../../server/src/content/loader.ts';
import { allHandlers } from '../../server/src/interaction/objects/index.ts';
import '../../server/src/interaction/actions.ts';

const content = loadContent();

test('오브젝트 처리기가 쓰는 문장 키가 콘텐츠에 모두 있고, 안 쓰는 문장도 없다', () => {
  for (const [id, h] of allHandlers()) {
    const obj = content.objects.get(id);
    assert.ok(obj, `처리기만 있고 오브젝트가 없다: ${id}`);
    const keys = Object.keys(obj.texts ?? {});
    for (const k of h.texts) assert.ok(keys.includes(k), `${id}.${k} 문장이 없다`);
    for (const k of keys) assert.ok(h.texts.includes(k), `${id}.${k}는 쓰이지 않는다`);
    if (obj.actions.includes('USE')) assert.ok(h.use, `${id}: USE가 있는데 처리기가 없다`);
    if (obj.actions.includes('COLLECT')) assert.ok(h.collect, `${id}: COLLECT가 있는데 처리기가 없다`);
    if (obj.actions.includes('PROPOSE')) assert.ok(h.propose, `${id}: PROPOSE 대상인데 처리기가 없다`);
  }
  // 세 섬 오브젝트는 모두 처리기가 있다 (M05 설치 현장은 Phase 4 다음 단계)
  const later = new Set(['ferry_winch', 'bilge_pump', 'lighthouse_lamp']);
  for (const o of content.objects.values()) {
    if (!later.has(o.id)) {
      assert.ok(allHandlers().has(o.id), `오브젝트 ${o.id} 처리기 없음`);
    }
  }
});

test('문장 틀: 값 바꾸기와 조사 고르기', () => {
  assert.equal(content.text('sun_prism', 'rotate', { from: '정오', to: '황혼' }), '손잡이를 돌리자 프리즘이 기울며 숲의 빛이 정오에서 황혼으로 바뀌었다.');
  assert.equal(content.text('sun_prism', 'rotate', { from: '황혼', to: '밤' }), '손잡이를 돌리자 프리즘이 기울며 숲의 빛이 황혼에서 밤으로 바뀌었다.');
  assert.equal(content.text('sun_prism', 'rotate', { from: '밤', to: '새벽' }), '손잡이를 돌리자 프리즘이 기울며 숲의 빛이 밤에서 새벽으로 바뀌었다.');
  assert.throws(() => content.text('sun_prism', 'nope'), /콘텐츠 문장 없음/);
});

test('조사: 받침에 따라 고른다', () => {
  assert.equal(josa('수문', '으로'), '수문으로');
  assert.equal(josa('거울 덤불', '으로'), '거울 덤불로');
  assert.equal(josa('마른 수로', '으로'), '마른 수로로');
  assert.equal(josa('정오', '으로'), '정오로');
  assert.equal(josa('태양 프리즘', '은'), '태양 프리즘은');
  assert.equal(josa('수문', '은'), '수문은');
  assert.equal(josa('호박 수지', '을'), '호박 수지를');
  assert.equal(josa('새벽 이슬', '이'), '새벽 이슬이');
});

test('조합법: 재료와 결과물이 모두 자원 목록에 있고, 시설은 항구에 있다', () => {
  for (const r of content.recipes) {
    for (const i of r.inputs) assert.ok(content.items.has(i.item));
    assert.ok(content.items.has(r.output.item));
    if (r.station) assert.equal(content.objects.get(r.station)!.location, 'harbor.workshop');
  }
  assert.ok(content.recipes.some((r) => r.output.item === 'softening_tonic' && r.station === null), 'M01 연화제는 숲에서 만들 수 있다');
});

test('단서 조합: 입력·결과 단서 유형이 콘텐츠에 있고, 결과 단서에는 문장 틀이 있다', async () => {
  const { allClueRecipes } = await import('../../server/src/interaction/clueRecipes.ts');
  await import('../../server/src/mission/mechanics/all.ts');
  assert.ok(allClueRecipes().length >= 1);
  for (const r of allClueRecipes()) {
    for (const t of [...r.inputs, r.output]) assert.ok(content.clues.has(t), `없는 단서 유형: ${t}`);
    assert.ok(content.clues.get(r.output)!.text, `${r.output} 문장 틀 없음`);
  }
  assert.equal(content.clueText('corrected_departure', { ledger: '23:16', drift: 12, time: '23:04' }),
    '항구 장부의 23:16에서 시계 오차 12분을 빼면, 배가 다리 아래를 지난 실제 시각은 23:04이다.');
});
