// JSON Schema 검사. shared/schemas 아래 모든 스키마를 한 번에 읽어 둔다.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import type { ErrorObject, ValidateFunction } from 'ajv';
import { GameError } from './errors.ts';

// ajv와 ajv-formats는 CommonJS 패키지라 require로 불러온다(ESM default 가져오기의 타입 차이를 피함).
const require = createRequire(import.meta.url);
const { Ajv2020 } = require('ajv/dist/2020.js') as typeof import('ajv/dist/2020.js');
const addFormats = require('ajv-formats') as typeof import('ajv-formats').default;

export const SCHEMA_DIR = join(dirname(fileURLToPath(import.meta.url)), 'schemas');

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

for (const sub of ['content', 'api']) {
  for (const file of readdirSync(join(SCHEMA_DIR, sub)).filter((f) => f.endsWith('.json'))) {
    ajv.addSchema(JSON.parse(readFileSync(join(SCHEMA_DIR, sub, file), 'utf8')));
  }
}

const compiled = new Map<string, ValidateFunction>();

function fn(id: string): ValidateFunction {
  let v = compiled.get(id);
  if (!v) {
    const got = ajv.getSchema(`loopland/${id}`);
    if (!got) throw new Error(`스키마 없음: ${id}`);
    v = got;
    compiled.set(id, v);
  }
  return v;
}

export interface SchemaProblem {
  path: string;
  problem: string;
}

function describe(errors: ErrorObject[] | null | undefined): SchemaProblem[] {
  return (errors ?? []).slice(0, 10).map((e) => {
    let problem = e.message ?? '형식이 맞지 않음';
    if (e.keyword === 'additionalProperties') problem = `알 수 없는 필드 '${(e.params as { additionalProperty: string }).additionalProperty}'`;
    if (e.keyword === 'enum') problem = `허용 값: ${((e.params as { allowedValues: unknown[] }).allowedValues).join(', ')}`;
    if (e.keyword === 'required') problem = `필수 필드 '${(e.params as { missingProperty: string }).missingProperty}' 없음`;
    return { path: e.instancePath || '/', problem };
  });
}

/** 스키마 id(예: 'api/action.request')로 검사. 틀리면 INVALID_REQUEST. */
export function check<T>(id: string, data: unknown, what = '요청 본문'): T {
  const v = fn(id);
  if (!v(data)) {
    const problems = describe(v.errors);
    throw new GameError('INVALID_REQUEST', `${what}이 스키마와 맞지 않는다: ${problems.map((p) => `${p.path} ${p.problem}`).join('; ')}`,
      'GET /api/agent/mission의 submission_schema와 docs/API_CONTRACT.md의 요청 형식을 확인하라.', { errors: problems });
  }
  return data as T;
}

/** 스키마 객체를 바로 검사(미션별 제출 스키마). */
export function checkWith<T>(schema: Record<string, unknown>, data: unknown, what = '제출 답'): T {
  const key = JSON.stringify(schema);
  let v = compiled.get(key);
  if (!v) {
    v = ajv.compile(schema);
    compiled.set(key, v);
  }
  if (!v(data)) {
    const problems = describe(v.errors);
    throw new GameError('INVALID_REQUEST', `${what}이 형식과 맞지 않는다: ${problems.map((p) => `${p.path} ${p.problem}`).join('; ')}`,
      'GET /api/agent/mission의 mission.submission_schema를 따르라.', { errors: problems });
  }
  return data as T;
}

/** 검사 결과만(테스트용). */
export function isValid(id: string, data: unknown): { ok: boolean; problems: SchemaProblem[] } {
  const v = fn(id);
  const ok = v(data) as boolean;
  return { ok, problems: ok ? [] : describe(v.errors) };
}
