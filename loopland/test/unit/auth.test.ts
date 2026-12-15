import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../../server/src/data/store.ts';
import { AgentRegistry, hashToken, newAgentToken } from '../../server/src/session/agents.ts';
import { setupOperatorKey } from '../../server/src/ops/operatorKey.ts';

const now = () => new Date('2026-12-15T00:00:00Z');

test('토큰 형식: lpa_ + 43자 base64url, 매번 다름', () => {
  const a = newAgentToken();
  const b = newAgentToken();
  assert.match(a, /^lpa_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, b);
  assert.equal(hashToken(a), hashToken(a));
  assert.match(hashToken(a), /^[0-9a-f]{64}$/);
});

test('DB에는 토큰 해시만 있고, 인증·재발급·비활성화가 맞게 동작', () => {
  const store = new Store(':memory:');
  const reg = new AgentRegistry(store, now);
  const { agent, token } = reg.register({ display_name: 'Scout' });
  const row = store.get<{ token_hash: string }>('SELECT token_hash FROM agents WHERE agent_id = ?', agent.agent_id)!;
  assert.equal(row.token_hash, hashToken(token));
  const dump = JSON.stringify(store.all('SELECT * FROM agents'));
  assert.ok(!dump.includes(token), '원래 토큰이 DB에 있으면 안 된다');

  assert.equal(reg.authenticate(token)?.agent_id, agent.agent_id);
  assert.equal(reg.authenticate(undefined), null);
  assert.equal(reg.authenticate('lpa_wrong'), null);
  assert.equal(reg.authenticate('Bearer ' + token), null);

  const rotated = reg.rotateToken(agent.agent_id);
  assert.equal(reg.authenticate(token), null, '예전 토큰은 폐기');
  assert.equal(reg.authenticate(rotated.token)?.agent_id, agent.agent_id);

  reg.setEnabled(agent.agent_id, false);
  assert.equal(reg.authenticate(rotated.token), null, '비활성 에이전트는 인증 실패');
  assert.throws(() => reg.register({ display_name: 'Scout' }), { code: 'NAME_TAKEN' });
  assert.throws(() => reg.get('agt_none'), { code: 'AGENT_NOT_FOUND' });
  store.close();
});

test('운영자 키: 환경변수 키만 받는다', () => {
  const store = new Store(':memory:');
  const k = setupOperatorKey(store, 'env-key-abcdefghijklmnop', now);
  assert.equal(k.source, 'env');
  assert.equal(k.generated, null);
  assert.ok(k.verify('env-key-abcdefghijklmnop'));
  assert.ok(!k.verify('env-key-abcdefghijklmnoq'));
  assert.ok(!k.verify(undefined));
  assert.throws(() => setupOperatorKey(store, 'short', now));
  store.close();
});

test('운영자 키: 처음 실행 때 한 번 만들고, 다음 실행은 저장된 해시로 확인', () => {
  const store = new Store(':memory:');
  const first = setupOperatorKey(store, undefined, now);
  assert.match(first.generated ?? '', /^lpo_[A-Za-z0-9_-]{32}$/);
  const rows = store.all<{ key_hash: string }>('SELECT key_hash FROM operator_keys');
  assert.equal(rows.length, 1);
  assert.ok(!JSON.stringify(rows).includes(first.generated!), '키 원문은 저장하지 않는다');
  const second = setupOperatorKey(store, undefined, now);
  assert.equal(second.generated, null, '두 번째 실행에서는 새 키를 만들지 않는다');
  assert.ok(second.verify(first.generated!));
  assert.ok(!second.verify('lpo_other'));
  store.close();
});
