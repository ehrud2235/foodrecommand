// 모델이 한 차례에 내는 것: JSON 객체 하나. 글에서 꺼내고 모양을 검사한다(실행기 쪽 검사, EX-13).
// 행동 자체의 규칙 검사는 서버가 한다(실행기는 모양만 본다).
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Ajv2020 } = require('ajv/dist/2020.js') as typeof import('ajv/dist/2020.js');

export type Step =
  | { do: 'action'; action: string; target?: string; params?: Record<string, unknown>; note?: string }
  | { do: 'message'; to: string; type: 'text' | 'discovery'; text?: string; clues?: string[]; note?: string }
  | { do: 'submit'; answer: Record<string, unknown>; note?: string }
  | { do: 'wait'; note?: string }
  | { do: 'finish'; note?: string };

const note = { type: 'string', maxLength: 500 };
export const STEP_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: ['do'],
  properties: { do: { enum: ['action', 'message', 'submit', 'wait', 'finish'] } },
  oneOf: [
    { properties: { do: { const: 'action' }, action: { type: 'string', pattern: '^[A-Z_]{2,20}$' }, target: { type: 'string', maxLength: 80 }, params: { type: 'object' }, note },
      required: ['do', 'action'], additionalProperties: false },
    { properties: { do: { const: 'message' }, to: { type: 'string', maxLength: 64 }, type: { enum: ['text', 'discovery'] }, text: { type: 'string', maxLength: 1000 },
      clues: { type: 'array', items: { type: 'string', maxLength: 64 }, maxItems: 20 }, note },
      required: ['do', 'to', 'type'], additionalProperties: false },
    { properties: { do: { const: 'submit' }, answer: { type: 'object' }, note }, required: ['do', 'answer'], additionalProperties: false },
    { properties: { do: { const: 'wait' }, note }, required: ['do'], additionalProperties: false },
    { properties: { do: { const: 'finish' }, note }, required: ['do'], additionalProperties: false },
  ],
} as const;

const ajv = new Ajv2020({ allErrors: true, strict: false });
const check = ajv.compile(STEP_SCHEMA);

export type Parsed = { ok: true; step: Step } | { ok: false; problem: string };

/** 글에서 JSON 객체 하나를 꺼낸다. 코드 울타리(```json)나 앞뒤 설명이 붙어 있어도 첫 { 부터 마지막 } 까지를 본다. */
export function parseStep(text: string): Parsed {
  const t = text.trim();
  if (!t) return { ok: false, problem: '빈 응답이다.' };
  let value: unknown;
  try {
    value = JSON.parse(t);
  } catch {
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a < 0 || b <= a) return { ok: false, problem: 'JSON 객체가 없다.' };
    try {
      value = JSON.parse(t.slice(a, b + 1));
    } catch (e) {
      return { ok: false, problem: `JSON을 읽을 수 없다: ${(e as Error).message.slice(0, 120)}` };
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, problem: 'JSON 객체(중괄호) 하나여야 한다.' };
  if (!check(value)) {
    const kind = (value as { do?: unknown }).do;
    const errs = (check.errors ?? [])
      .filter((e) => e.keyword !== 'oneOf' && e.keyword !== 'const')
      .slice(0, 4)
      .map((e) => `${e.instancePath || '/'} ${e.message}${e.params && 'additionalProperty' in e.params ? ` (${(e.params as { additionalProperty: string }).additionalProperty})` : ''}`);
    return { ok: false, problem: `모양이 틀렸다 (do=${JSON.stringify(kind)}): ${errs.join('; ') || '필드를 확인하라'}` };
  }
  return { ok: true, step: value as Step };
}
