import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../../server/src/data/store.ts';
import { AgentRegistry, DISCONNECT_AFTER_MS } from '../../server/src/session/agents.ts';

test('상태 계산 규칙 (DATA_MODEL 3절)', () => {
  const d = AgentRegistry.decide;
  assert.equal(d({ connected: false, rejects: 0, sessionState: 'IN_PROGRESS', collaborating: false }), 'DISCONNECTED');
  assert.equal(d({ connected: true, rejects: 0, sessionState: null, collaborating: false }), 'IDLE');
  assert.equal(d({ connected: true, rejects: 0, sessionState: 'ACCEPTED', collaborating: false }), 'IDLE');
  assert.equal(d({ connected: true, rejects: 0, sessionState: 'ABORTED', collaborating: false }), 'IDLE');
  assert.equal(d({ connected: true, rejects: 0, sessionState: 'IN_PROGRESS', collaborating: false }), 'EXPLORING');
  assert.equal(d({ connected: true, rejects: 0, sessionState: 'SUBMITTED', collaborating: false }), 'EXPLORING');
  assert.equal(d({ connected: true, rejects: 0, sessionState: 'IN_PROGRESS', collaborating: true }), 'COLLABORATING');
  assert.equal(d({ connected: true, rejects: 0, sessionState: 'COMPLETED', collaborating: false }), 'COMPLETED');
  assert.equal(d({ connected: true, rejects: 4, sessionState: 'IN_PROGRESS', collaborating: false }), 'EXPLORING');
  assert.equal(d({ connected: true, rejects: 5, sessionState: 'IN_PROGRESS', collaborating: true }), 'ERROR');
});

test('요청이 없으면 DISCONNECTED, 120초 지나면 다시 DISCONNECTED, 연속 거부 5회면 ERROR', () => {
  let t = Date.parse('2026-12-15T00:00:00Z');
  const now = () => new Date(t);
  const store = new Store(':memory:');
  const reg = new AgentRegistry(store, now);
  const { agent } = reg.register({ display_name: 'A' });
  assert.equal(reg.effectiveStatus(reg.get(agent.agent_id)), 'DISCONNECTED');

  const first = reg.touch(agent.agent_id, {});
  assert.deepEqual(first, { before: 'DISCONNECTED', after: 'IDLE' });

  t += DISCONNECT_AFTER_MS - 1;
  assert.equal(reg.effectiveStatus(reg.get(agent.agent_id)), 'IDLE');
  t += 2;
  assert.equal(reg.effectiveStatus(reg.get(agent.agent_id)), 'DISCONNECTED');

  for (let i = 0; i < 4; i++) reg.touch(agent.agent_id, { ok: false, sessionState: 'IN_PROGRESS' });
  assert.equal(reg.get(agent.agent_id).status, 'EXPLORING');
  reg.touch(agent.agent_id, {});
  assert.equal(reg.get(agent.agent_id).consecutive_rejects, 4, '조회 요청은 거부 수를 바꾸지 않는다');
  reg.touch(agent.agent_id, { ok: false, sessionState: 'IN_PROGRESS' });
  assert.equal(reg.get(agent.agent_id).status, 'ERROR');
  reg.touch(agent.agent_id, { ok: true, sessionState: 'IN_PROGRESS' });
  assert.equal(reg.get(agent.agent_id).status, 'EXPLORING', '성공하면 ERROR 해제');
  assert.equal(reg.get(agent.agent_id).consecutive_rejects, 0);
  store.close();
});
