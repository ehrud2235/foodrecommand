import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ERROR_STATUS } from '../../shared/errors.ts';
import { check, checkWith, isValid } from '../../shared/validate.ts';
import { loadContent } from '../../server/src/content/loader.ts';

test('행동 요청 스키마: 정의된 행동만, 알 수 없는 필드 거부', () => {
  assert.ok(isValid('api/action.request', { action: 'MOVE', target: 'forest.grove' }).ok);
  assert.ok(isValid('api/action.request', { action: 'COMBINE', params: { items: ['a', 'b'] }, client_meta: { model: 'x', input_tokens: 10 } }).ok);
  const bad = isValid('api/action.request', { action: 'FLY', target: 'x' });
  assert.ok(!bad.ok);
  assert.ok(bad.problems.some((p) => p.path === '/action'));
  assert.ok(!isValid('api/action.request', { action: 'MOVE', target: 'x', extra: 1 }).ok);
  assert.throws(() => check('api/action.request', null), (e: any) => e.code === 'INVALID_REQUEST' && Array.isArray(e.details.errors));
});

test('메시지 요청 스키마: 종류에 따라 필수 필드가 다르다', () => {
  assert.ok(isValid('api/message.request', { to: 'all', type: 'text', text: '수문 쪽 봤어?' }).ok);
  assert.ok(!isValid('api/message.request', { to: 'all', type: 'text' }).ok);
  assert.ok(!isValid('api/message.request', { to: 'all', type: 'text', text: 'x'.repeat(1001) }).ok);
});

test('운영자 요청 스키마: 세션 생성 참가자는 1~3명', () => {
  assert.ok(isValid('api/ops.session.create', { mission_id: 'm01', participants: [{ agent_id: 'agt_1' }] }).ok);
  assert.ok(!isValid('api/ops.session.create', { mission_id: 'm01', participants: [] }).ok);
  assert.ok(!isValid('api/ops.session.create', { mission_id: 'm01', participants: [{ agent_id: 'agt_1', role: 'king' }] }).ok);
  assert.ok(!isValid('api/ops.agent.create', { display_name: '<script>' }).ok);
});

test('미션별 제출 스키마는 컴파일되고, 맞는 형식은 받고 틀린 답은 거부한다', () => {
  const c = loadContent();
  const ev = ['clu_a1'];
  const samples: Record<string, unknown> = {
    m01: { cause: 'root_knot', evidence: ev, fix_summary: '뿌리 매듭을 태웠다' },
    m02: { install_order: ['power', 'motion', 'control'], evidence: ev, report: '전력부터' },
    m03: { stars: [[1, 2], [3, 4], [5, 6]], excluded_year: 1820, evidence: ev },
    m04: { timeline: [{ event: 'gust', time: '21:10' }, { event: 'ship_passed', time: '21:40' }, { event: 'bridge_fell', time: '22:05' }], cause: 'gust_rope', evidence: ev },
    m05: { device_id: 'art_1', design: { purpose: '펌프', principle: '압력' }, test_evidence: ev },
  };
  for (const m of c.missions.values()) {
    assert.doesNotThrow(() => checkWith(m.submission_schema, samples[m.id]), `${m.id} 예시 답이 형식에 맞아야 한다`);
    assert.throws(() => checkWith(m.submission_schema, { nonsense: true }), { code: 'INVALID_REQUEST' }, `${m.id}는 엉뚱한 답을 거부해야 한다`);
  }
  assert.throws(() => checkWith(c.missions.get('m02')!.submission_schema, { install_order: ['power', 'power', 'control'], evidence: ev, report: 'x' }), { code: 'INVALID_REQUEST' });
  assert.throws(() => checkWith(c.missions.get('m04')!.submission_schema, { ...(samples.m04 as object), cause: 'dragon' }), { code: 'INVALID_REQUEST' });
});

test('오류 코드 표: 코드와 HTTP 상태가 docs/API_CONTRACT.md와 같다', () => {
  const md = readFileSync(join(import.meta.dirname, '..', '..', 'docs', 'API_CONTRACT.md'), 'utf8');
  const table = new Map<string, number>();
  for (const line of md.split('\n')) {
    const m = /^\|\s*(\d{3})\s*\|\s*([A-Z_ /]+?)\s*\|/.exec(line);
    if (!m) continue;
    for (const code of m[2].split('/').map((s) => s.trim())) table.set(code, Number(m[1]));
  }
  assert.ok(table.size > 20, '표를 읽지 못했다');
  for (const [code, status] of Object.entries(ERROR_STATUS)) {
    assert.equal(table.get(code), status, `${code}: 코드 ${status}, 문서 ${table.get(code)}`);
  }
  for (const [code, status] of table) {
    assert.equal((ERROR_STATUS as Record<string, number>)[code], status, `문서에만 있는 코드: ${code}`);
  }
});
