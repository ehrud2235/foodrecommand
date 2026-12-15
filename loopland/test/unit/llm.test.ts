// LLM 실행기: 모델 답에서 행동 JSON 꺼내기(EX-13 실행기 쪽).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStep } from '../../runner/src/providers/llm/step.ts';

test('맞는 답: JSON 하나, 코드 울타리, 앞뒤 설명이 붙어도 읽는다', () => {
  const a = parseStep('{"do":"action","action":"MOVE","target":"forest.grove"}');
  assert.deepEqual(a, { ok: true, step: { do: 'action', action: 'MOVE', target: 'forest.grove' } });
  const b = parseStep('```json\n{"do":"action","action":"INSPECT","target":"here","note":"둘러본다"}\n```');
  assert.equal(b.ok && b.step.do, 'action');
  const c = parseStep('수문을 보러 간다.\n{"do":"message","to":"all","type":"discovery","clues":["clu_1"]}\n이상.');
  assert.ok(c.ok && c.step.do === 'message');
  assert.ok(parseStep('{"do":"submit","answer":{"cause":"root_knot","evidence":["clu_3"]}}').ok);
  assert.ok(parseStep('{"do":"wait"}').ok);
  assert.ok(parseStep('{"do":"finish","note":"할 것이 없다"}').ok);
});

test('틀린 답: 이유를 돌려준다', () => {
  const cases: [string, RegExp][] = [
    ['', /빈 응답/],
    ['북쪽으로 가자', /JSON 객체가 없다/],
    ['{"do":"action","action":"MOVE"', /JSON 객체가 없다|읽을 수 없다/],
    ['{"do": action}', /읽을 수 없다/],
    ['[{"do":"wait"}]', /JSON 객체|모양/],
    ['{"action":"MOVE"}', /모양이 틀렸다/],
    ['{"do":"fly"}', /모양이 틀렸다/],
    ['{"do":"action","action":"move","target":"x"}', /모양이 틀렸다/],
    ['{"do":"action","action":"MOVE","where":"x"}', /where/],
    ['{"do":"message","to":"all"}', /모양이 틀렸다/],
    ['{"do":"submit"}', /모양이 틀렸다/],
  ];
  for (const [text, re] of cases) {
    const r = parseStep(text);
    assert.equal(r.ok, false, text);
    assert.match((r as { problem: string }).problem, re, text);
  }
});
