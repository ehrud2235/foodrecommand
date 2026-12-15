// 실시간 채널(/ops): 운영자 키 인증, 커밋된 이벤트 전달, 세션 방 고르기.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { io, type Socket } from 'socket.io-client';
import type { Running } from '../../server/src/app.ts';
import { client, OPERATOR_KEY, start } from '../helpers.ts';

describe('실시간 채널 /ops', () => {
  let srv: Running;
  let c: ReturnType<typeof client>;
  const sockets: Socket[] = [];
  before(async () => { srv = await start(); c = client(srv); });
  after(async () => {
    for (const s of sockets) s.disconnect();
    await srv.close();
  });

  const connect = (token?: string) => new Promise<Socket>((ok, fail) => {
    const s = io(`${srv.url}/ops`, { auth: token ? { token } : {}, transports: ['websocket'], reconnection: false });
    sockets.push(s);
    s.once('connect', () => ok(s));
    s.once('connect_error', (e) => fail(e));
  });
  /** 다음 n개 이벤트를 모은다(조건에 맞는 것만). */
  const collect = <T>(s: Socket, name: string, n: number, pred: (x: T) => boolean = () => true, ms = 2000) => new Promise<T[]>((ok, fail) => {
    const got: T[] = [];
    const t = setTimeout(() => { s.off(name, on); fail(new Error(`${name} ${n}개를 기다렸지만 ${got.length}개`)); }, ms);
    const on = (x: T) => {
      if (!pred(x)) return;
      got.push(x);
      if (got.length === n) { clearTimeout(t); s.off(name, on); ok(got); }
    };
    s.on(name, on);
  });
  const quiet = <T>(s: Socket, name: string, pred: (x: T) => boolean, ms = 300) => new Promise<void>((ok, fail) => {
    const on = (x: T) => { if (pred(x)) { s.off(name, on); fail(new Error(`받으면 안 되는 ${name}: ${JSON.stringify(x)}`)); } };
    s.on(name, on);
    setTimeout(() => { s.off(name, on); ok(); }, ms);
  });

  test('운영자 키 없이·틀린 키로는 연결 거부', async () => {
    await assert.rejects(connect(), /UNAUTHORIZED/);
    await assert.rejects(connect('wrong-key-0123456789'), /UNAUTHORIZED/);
    const a = await c.register('rt-agent-0');
    // 에이전트 토큰도 안 된다
    await assert.rejects(connect(a.token), /UNAUTHORIZED/);
  });

  test('행동이 커밋되면 event·agent_status·session_update가 온다. 거부된 행동도 event로', async () => {
    const s = await connect(OPERATOR_KEY);
    const a = await c.register('rt-agent-1');
    const sid = await c.session('m01', [{ id: a.id }], 6);
    const events = collect<{ type: string; agent_id: string; action: string; ok: boolean; code: string | null }>(s, 'event', 2, (e) => e.agent_id === a.id && (e.type === 'action' || e.type === 'agent'));
    const update = collect<{ session_id: string; tick: number; state: string }>(s, 'session_update', 1, (u) => u.session_id === sid && u.tick === 1);
    const status = collect<{ agent_id: string; status: string }>(s, 'agent_status', 1, (x) => x.agent_id === a.id && x.status === 'EXPLORING');
    const r = await c.agent(a.token).post('/action', { action: 'MOVE', target: 'forest.grove' }, { 'idempotency-key': randomUUID() });
    assert.equal(r.status, 200);
    const evs = await events;
    assert.ok(evs.some((e) => e.type === 'action' && e.action === 'MOVE' && e.ok));
    assert.equal((await update)[0].state, 'IN_PROGRESS');
    await status;
    const rej = collect<{ ok: boolean; code: string }>(s, 'event', 1, (e) => e.ok === false && e.code === 'NOT_ADJACENT');
    await c.agent(a.token).post('/action', { action: 'MOVE', target: 'forest.sluice' }, { 'idempotency-key': randomUUID() });
    await rej;
  });

  test('세션 방: watch하면 그 세션 이벤트만, unwatch하면 다시 전체', async () => {
    const s = await connect(OPERATOR_KEY);
    const [a, b] = [await c.register('rt-agent-2'), await c.register('rt-agent-3')];
    const s1 = await c.session('m01', [{ id: a.id }], 3);
    const s2 = await c.session('m01', [{ id: b.id }], 4);
    const bad = await s.emitWithAck('watch', { session_id: 'ses_nothere0' });
    assert.equal(bad.ok, false);
    const ok = await s.emitWithAck('watch', { session_id: s1 });
    assert.deepEqual(ok, { ok: true, room: `session:${s1}` });
    const mine = collect<{ session_id: string }>(s, 'event', 1, (e) => e.session_id === s1);
    const other = quiet<{ session_id: string }>(s, 'event', (e) => e.session_id === s2);
    await c.agent(b.token).post('/action', { action: 'INSPECT', target: 'here' }, { 'idempotency-key': randomUUID() });
    await c.agent(a.token).post('/action', { action: 'INSPECT', target: 'here' }, { 'idempotency-key': randomUUID() });
    await mine;
    await other;
    await s.emitWithAck('unwatch', {});
    const back = collect<{ session_id: string }>(s, 'event', 1, (e) => e.session_id === s2);
    await c.agent(b.token).post('/action', { action: 'INSPECT', target: 'here' }, { 'idempotency-key': randomUUID() });
    await back;
  });

  test('메시지와 세계 변화도 실시간으로', async () => {
    const s = await connect(OPERATOR_KEY);
    const [a, b] = [await c.register('rt-agent-4'), await c.register('rt-agent-5')];
    const sid = await c.session('m04', [{ id: a.id }, { id: b.id }], 2);
    const m = collect<{ type: string; session_id: string; target: string }>(s, 'event', 1, (e) => e.type === 'message' && e.session_id === sid);
    await c.agent(a.token).post('/message', { to: b.id, type: 'text', text: '관측소 기록 보내 줘' }, { 'idempotency-key': randomUUID() });
    assert.equal((await m)[0].target, b.id);
    const wc = collect<{ key: string; scope: string }>(s, 'world_change', 1, (w) => w.key === 'forest.flow');
    // M01 파편 변형(시드 3): 파편 3개를 걷어내면 세션 세계 변화(물길)가 생긴다
    const x = await c.register('rt-agent-6');
    await c.session('m01', [{ id: x.id }], 3);
    const act = (action: string, target: string, params?: Record<string, unknown>) =>
      c.agent(x.token).post('/action', { action, target, ...(params ? { params } : {}) }, { 'idempotency-key': randomUUID() });
    await act('MOVE', 'forest.channel');
    await act('COLLECT', 'shard_pile', { quantity: 3 });
    assert.equal((await wc)[0].scope, 'session');
  });
});
