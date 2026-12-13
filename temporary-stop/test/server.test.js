// 서버 통합 테스트: 설계 문서 07의 TC-01~TC-09와 예외 상황을 실제 소켓 연결로 확인한다.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { EV, LIMITS, DEFAULT_APPEARANCE } from '../shared/constants.js';
import { canStand, SPAWN } from '../shared/map.js';

let srv, base;
const clock = { offset: 0 };
const advance = (ms) => { clock.offset += ms; };
const sockets = new Set();

before(async () => {
  srv = await startServer({ port: 0, dbPath: ':memory:', quiet: true, now: () => Date.now() + clock.offset, sessionLimit: 10_000 });
  base = `http://localhost:${srv.port}`;
});
after(async () => {
  for (const s of sockets) s.disconnect();
  await srv.close();
});

// ---------------------------------------------------------------- 도우미
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LOOK = { appearance: { ...DEFAULT_APPEARANCE }, status: 'none' };

async function token(prev) {
  const r = await fetch(base + '/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(prev ? { token: prev } : {}) });
  return r.json();
}
function connect(tok) {
  const c = io(base, { auth: { token: tok }, transports: ['websocket'], reconnection: false, forceNew: true });
  sockets.add(c);
  return new Promise((resolve, reject) => {
    c.once('connect', () => resolve(c));
    c.once('connect_error', (e) => { c.close(); reject(e); });
  });
}
const ack = (c, ev, payload) => new Promise((r) => c.timeout(3000).emit(ev, payload, (err, res) => r(err ? { ok: false, code: 'TIMEOUT' } : res)));
function once(c, ev, ms = 2000, pred = () => true) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { c.off(ev, h); reject(new Error(`no ${ev} within ${ms}ms`)); }, ms);
    const h = (m) => { if (!pred(m)) return; clearTimeout(t); c.off(ev, h); resolve(m); };
    c.on(ev, h);
  });
}
function collect(c, ev) {
  const got = [];
  const h = (m) => got.push(m);
  c.on(ev, h);
  return { got, stop: () => c.off(ev, h) };
}
async function guest(look = LOOK) {
  const { token: tok } = await token();
  const c = await connect(tok);
  const r = await ack(c, EV.JOIN_ROOM, look);
  assert.equal(r.ok, true, JSON.stringify(r));
  return { c, tok, self: r.self, players: r.players, join: r, pos: { x: r.self.x, y: r.self.y } };
}
function leaveAll(...gs) { for (const g of gs) g.c.disconnect(); }

// 서버 속도 규칙을 지키며 걸어간다 (한 걸음 ≤ 10px, 걸음마다 시간을 250ms 흘린다)
async function walk(g, ...points) {
  for (const [tx, ty] of points) {
    for (let i = 0; i < 200; i++) {
      const dx = tx - g.pos.x, dy = ty - g.pos.y, d = Math.hypot(dx, dy);
      if (d < 0.5) break;
      const k = Math.min(1, 10 / d);
      const nx = g.pos.x + dx * k, ny = g.pos.y + dy * k;
      advance(250);
      const r = await ack(g.c, EV.PLAYER_MOVED, { x: nx, y: ny, dir: 'down', anim: 'walk' });
      assert.equal(r.ok, true);
      assert.ok(!r.corrected, `막힘: (${nx.toFixed(1)}, ${ny.toFixed(1)})`);
      g.pos = { x: nx, y: ny };
    }
  }
}

// ---------------------------------------------------------------- 핵심 기능
describe('핵심 기능 (TC-01 ~ TC-09)', () => {
  test('TC-01 사이트에 접속할 수 있다 (상태 확인, 세션 발급)', async () => {
    const h = await (await fetch(base + '/api/health')).json();
    assert.equal(h.ok, true);
    const s = await token();
    assert.equal(s.ok, true);
    assert.deepEqual(Object.keys(s).sort(), ['ok', 'resumed', 'token']); // 개인정보 없음
    assert.ok(s.token.length >= 20);
  });

  test('TC-02 익명 사용자가 입장할 수 있다', async () => {
    const { token: tok } = await token();
    const again = await token(tok);
    assert.equal(again.token, tok);
    assert.equal(again.resumed, true);

    await assert.rejects(connect('가짜-토큰-가짜-토큰-가짜-토큰'), /NO_SESSION/);
    await assert.rejects(connect(undefined), /NO_SESSION/);

    const c = await connect(tok);
    const r = await ack(c, EV.JOIN_ROOM, LOOK);
    assert.equal(r.ok, true);
    assert.match(r.self.alias, /^\S+ \S+$|^지나가는 여행자 \d+$/);
    assert.match(r.self.id, /^[0-9a-f]{10}$/);
    assert.ok(!('guestId' in r.self) && !('token' in r.self), '공개 정보에 내부 식별자가 없어야 한다');
    assert.ok(canStand(r.self.x, r.self.y));
    c.disconnect();
  });

  test('TC-03 아바타를 고르고 바꿀 수 있다', async () => {
    const { token: tok } = await token();
    const c = await connect(tok);
    for (const bad of [null, {}, { ...DEFAULT_APPEARANCE, hair: 99 }, { ...DEFAULT_APPEARANCE, top: -1 }, { ...DEFAULT_APPEARANCE, acc: 1.5 }, 'x']) {
      const r = await ack(c, EV.JOIN_ROOM, { appearance: bad });
      assert.equal(r.ok, false);
      assert.equal(r.code, 'BAD_INPUT');
    }
    const look = { hairStyle: 3, hair: 5, skin: 2, top: 7, acc: 4, evil: '<script>' };
    const r = await ack(c, EV.JOIN_ROOM, { appearance: look, status: 'waiting' });
    assert.equal(r.ok, true);
    assert.deepEqual(r.self.appearance, { hairStyle: 3, hair: 5, skin: 2, top: 7, acc: 4 });
    assert.equal(r.self.status, 'waiting');

    const other = await guest();
    const seen = once(other.c, EV.PLAYER_STATE_CHANGED);
    advance(LIMITS.stateCooldownMs);
    const ch = await ack(c, EV.PLAYER_STATE_CHANGED, { appearance: { ...DEFAULT_APPEARANCE, acc: 2 } });
    assert.equal(ch.ok, true);
    assert.equal((await seen).appearance.acc, 2);
    c.disconnect(); leaveAll(other);
  });

  test('TC-04 아바타가 움직인다 (서버가 위치를 받아들인다)', async () => {
    const a = await guest();
    const b = await guest();
    const target = [a.pos.x + 8, a.pos.y];
    const seen = once(b.c, EV.PLAYER_MOVED, 2000, (m) => m.id === a.self.id);
    advance(200);
    const r = await ack(a.c, EV.PLAYER_MOVED, { x: target[0], y: target[1], dir: 'right', anim: 'walk' });
    assert.ok(r.ok && !r.corrected);
    const m = await seen;
    assert.equal(m.x, Math.round(target[0] * 10) / 10);
    assert.equal(m.dir, 'right');
    assert.equal(m.anim, 'walk');
    leaveAll(a, b);
  });

  test('TC-05 충돌 영역을 지나갈 수 없다', async () => {
    assert.equal(canStand(SPAWN.x, SPAWN.y), true);
    assert.equal(canStand(29 * 16 + 8, 4 * 16 + 8), false, '연못');
    assert.equal(canStand(13 * 16 + 8, 3 * 16 + 12), false, '나무');
    assert.equal(canStand(-5, 100), false, '맵 밖');

    const a = await guest();
    // 정류장 지붕(막힌 칸)으로 바로 올라가기
    advance(1000);
    const into = await ack(a.c, EV.PLAYER_MOVED, { x: a.pos.x, y: 17 * 16 + 8, dir: 'up', anim: 'walk' });
    assert.equal(into.corrected, true);
    assert.equal(into.y, a.pos.y);
    // 막힌 칸을 한 번에 뛰어넘기 (도착점은 서 있을 수 있어도 지나가는 길이 막힘)
    const jump = await ack(a.c, EV.PLAYER_MOVED, { x: a.pos.x, y: 16 * 16 + 8, dir: 'up', anim: 'walk' });
    assert.equal(jump.corrected, true);
    leaveAll(a);
  });

  test('TC-06 두 명 이상이 같은 공간에 있을 수 있다', async () => {
    const a = await guest();
    const joined = collect(a.c, EV.PLAYER_JOINED);
    const b = await guest();
    const c = await guest();
    await wait(100);
    joined.stop();
    const ids = joined.got.map((p) => p.id);
    assert.ok(ids.includes(b.self.id) && ids.includes(c.self.id));
    assert.ok(c.players.some((p) => p.id === a.self.id) && c.players.some((p) => p.id === b.self.id));
    assert.equal(c.join.room, a.join.room);
    const aliases = new Set([a, b, c].map((g) => g.self.alias));
    assert.equal(aliases.size, 3, '같은 방 안에서 별명이 겹치지 않는다');
    leaveAll(a, b, c);
  });

  test('TC-07 다른 사용자의 이동이 실시간으로 반영된다', async () => {
    const a = await guest();
    const b = await guest();
    const got = collect(b.c, EV.PLAYER_MOVED);
    const t0 = Date.now();
    await walk(a, [a.pos.x - 40, a.pos.y]);
    await wait(80);
    got.stop();
    const mine = got.got.filter((m) => m.id === a.self.id);
    assert.ok(mine.length >= 4);
    assert.equal(mine.at(-1).x, Math.round(a.pos.x * 10) / 10);
    assert.ok(Date.now() - t0 < 2000);
    leaveAll(a, b);
  });

  test('TC-08 감정 표현이 다른 사용자에게 전달된다', async () => {
    const a = await guest();
    const b = await guest();
    const seen = once(b.c, EV.EMOTION_SENT);
    advance(5000);
    assert.equal((await ack(a.c, EV.EMOTION_SENT, { kind: 'emote', id: 'heart' })).ok, true);
    assert.deepEqual(await seen, { id: a.self.id, kind: 'emote', emote: 'heart' });

    advance(LIMITS.emoteCooldownMs);
    const cheer = once(b.c, EV.EMOTION_SENT);
    assert.equal((await ack(a.c, EV.EMOTION_SENT, { kind: 'cheer', id: 'c4' })).ok, true);
    assert.equal((await cheer).emote, 'c4');

    // 자유 문장·없는 표현은 보낼 수 없다
    advance(LIMITS.emoteCooldownMs);
    for (const bad of [{ kind: 'chat', id: '안녕' }, { kind: 'emote', id: 'c1' }, { kind: 'cheer', id: '오늘 힘들었어' }, null]) {
      assert.equal((await ack(a.c, EV.EMOTION_SENT, bad)).code, 'BAD_INPUT');
    }
    // 빈도 제한: 바로 다시 보내면 거절, 10초 안에 4번까지
    advance(LIMITS.emoteWindowMs + 1);
    assert.equal((await ack(a.c, EV.EMOTION_SENT, { kind: 'emote', id: 'wave' })).ok, true);
    assert.equal((await ack(a.c, EV.EMOTION_SENT, { kind: 'emote', id: 'wave' })).code, 'TOO_FAST');
    for (let i = 0; i < 3; i++) { advance(LIMITS.emoteCooldownMs); assert.equal((await ack(a.c, EV.EMOTION_SENT, { kind: 'emote', id: 'nod' })).ok, true); }
    advance(LIMITS.emoteCooldownMs);
    assert.equal((await ack(a.c, EV.EMOTION_SENT, { kind: 'emote', id: 'nod' })).code, 'TOO_FAST');
    leaveAll(a, b);
  });

  test('TC-09 퇴장한 사용자가 다른 화면에서 사라진다', async () => {
    const a = await guest();
    const b = await guest();
    const left = once(b.c, EV.LEAVE_ROOM);
    assert.equal((await ack(a.c, EV.LEAVE_ROOM)).ok, true);
    assert.deepEqual(await left, { id: a.self.id });
    // 나간 뒤에는 움직임·표현이 무시되고, 다시 들어올 수 있다
    assert.equal((await ack(a.c, EV.EMOTION_SENT, { kind: 'emote', id: 'wave' })).code, 'BAD_STATE');
    const back = once(b.c, EV.PLAYER_JOINED);
    const again = await ack(a.c, EV.JOIN_ROOM, LOOK);
    assert.equal(again.ok, true);
    assert.equal((await back).id, again.self.id);

    const gone = once(b.c, EV.USER_DISCONNECTED);
    a.c.disconnect();
    assert.deepEqual(await gone, { id: again.self.id });
    leaveAll(b);
  });
});

// ---------------------------------------------------------------- 상태·상호작용
describe('상태 표시와 상호작용', () => {
  test('상황 표시는 고를 수 있는 것만, 다른 사람에게 보인다', async () => {
    const a = await guest();
    const b = await guest();
    advance(LIMITS.stateCooldownMs);
    const seen = once(b.c, EV.PLAYER_STATE_CHANGED);
    assert.equal((await ack(a.c, EV.PLAYER_STATE_CHANGED, { status: 'rejected' })).ok, true);
    assert.deepEqual(await seen, { id: a.self.id, status: 'rejected' });
    advance(LIMITS.stateCooldownMs);
    assert.equal((await ack(a.c, EV.PLAYER_STATE_CHANGED, { status: '합격했어요' })).code, 'BAD_INPUT');
    assert.equal((await ack(a.c, EV.PLAYER_STATE_CHANGED, { status: 'none' })).ok, true);
    leaveAll(a, b);
  });

  test('앉고 일어나기, 앉은 동안 이동은 무시된다', async () => {
    const a = await guest();
    const b = await guest();
    await walk(a, [a.pos.x, 300]);
    advance(1000);
    const seen = once(b.c, EV.PLAYER_STATE_CHANGED, 2000, (m) => m.id === a.self.id);
    const sit = await ack(a.c, EV.INTERACT, { objectId: 'shelter', action: 'sit' });
    assert.equal(sit.ok, true, JSON.stringify(sit));
    assert.equal(sit.sit.objectId, 'shelter');
    assert.equal((await seen).sit.objectId, 'shelter');
    advance(500);
    const moveWhileSitting = await ack(a.c, EV.PLAYER_MOVED, { x: sit.x + 5, y: sit.y, dir: 'right' });
    assert.ok(moveWhileSitting.ok && !moveWhileSitting.corrected);
    const sitAgain = await ack(a.c, EV.INTERACT, { objectId: 'shelter', action: 'sit' });
    assert.equal(sitAgain.code, 'BAD_STATE');
    const stand = await ack(a.c, EV.INTERACT, { action: 'stand' });
    assert.equal(stand.ok, true);
    assert.ok(canStand(stand.x, stand.y));
    leaveAll(a, b);
  });

  test('가로등을 밝히면 같은 방 모두에게 보이고, 등불은 하루 통계에 쌓인다', async () => {
    const a = await guest();
    const b = await guest();
    await walk(a, [328, 312]);
    advance(1000);
    const lamp = once(b.c, EV.OBJECT_STATE);
    const mine = once(a.c, EV.OBJECT_STATE);
    const r = await ack(a.c, EV.INTERACT, { objectId: 'lamp-11', action: 'use' });
    assert.equal(r.ok, true, JSON.stringify(r));
    const st = await lamp;
    assert.equal(st.id, 'lamp-11');
    assert.ok(st.bright > st.now);
    await mine;
    advance(LIMITS.interactCooldownMs);
    assert.equal((await ack(a.c, EV.INTERACT, { objectId: 'lamp-11', action: 'use' })).code, 'TOO_FAST');

    // 멀리 있는 물건은 쓸 수 없다
    advance(LIMITS.interactCooldownMs);
    assert.equal((await ack(a.c, EV.INTERACT, { objectId: 'vending', action: 'use' })).code, 'TOO_FAR');

    await walk(a, [372, 312], [372, 186]);
    advance(1000);
    const before = srv.world.stats().lanterns;
    const statsB = once(b.c, EV.STATS, 3000, (s) => s.lanterns === before + 1);
    const lan = await ack(a.c, EV.INTERACT, { objectId: 'lantern-tree', action: 'use' });
    assert.equal(lan.ok, true, JSON.stringify(lan));
    assert.equal(lan.stats.lanterns, before + 1);
    await statsB;
    advance(1000);
    assert.equal((await ack(a.c, EV.INTERACT, { objectId: 'lantern-tree', action: 'use' })).code, 'TOO_FAST');
    advance(LIMITS.lanternCooldownMs);
    assert.equal((await ack(a.c, EV.INTERACT, { objectId: 'lantern-tree', action: 'use' })).ok, true);
    leaveAll(a, b);
  });
});

// ---------------------------------------------------------------- 안전
describe('차단과 신고', () => {
  test('차단하면 내 화면에서만 사라지고, 다시 들어와도 유지된다', async () => {
    const a = await guest();
    const b = await guest();
    const blk = await ack(a.c, EV.BLOCK_USER, { targetId: b.self.id });
    assert.equal(blk.ok, true);
    assert.equal(blk.hidden, b.self.id);

    const aGot = collect(a.c, EV.EMOTION_SENT);
    const bGot = collect(b.c, EV.EMOTION_SENT);
    advance(5000);
    await ack(b.c, EV.EMOTION_SENT, { kind: 'emote', id: 'wave' });
    await ack(a.c, EV.EMOTION_SENT, { kind: 'emote', id: 'heart' });
    await wait(100);
    assert.equal(aGot.got.length, 0, '차단한 사람의 표현은 오지 않는다');
    assert.equal(bGot.got.length, 1, '차단당한 사람은 그대로 본다 (알리지 않음)');

    // 다시 들어와도 차단 유지
    a.c.disconnect();
    await wait(50);
    const c2 = await connect(a.tok);
    const re = await ack(c2, EV.JOIN_ROOM, LOOK);
    assert.ok(!re.players.some((p) => p.id === b.self.id));
    const cleared = await ack(c2, EV.BLOCK_USER, { clearAll: true });
    assert.ok(cleared.restored.some((p) => p.id === b.self.id));
    c2.disconnect(); leaveAll(b);
  });

  test('신고: 같은 사람이 여러 번 해도 한 번, 세 사람이 신고하면 표현이 잠시 멈춘다', async () => {
    const target = await guest();
    const rs = [await guest(), await guest(), await guest()];
    const notice = once(target.c, EV.NOTICE, 3000);
    assert.equal((await ack(rs[0].c, EV.REPORT_USER, { targetId: target.self.id, reason: 'spam' })).ok, true);
    advance(3000);
    assert.equal((await ack(rs[0].c, EV.REPORT_USER, { targetId: target.self.id, reason: 'other' })).ok, true);
    advance(5000);
    assert.equal((await ack(target.c, EV.EMOTION_SENT, { kind: 'emote', id: 'wave' })).ok, true, '두 번 신고는 한 명으로 센다');
    assert.equal((await ack(rs[1].c, EV.REPORT_USER, { targetId: target.self.id, reason: 'follow', alsoBlock: true })).hidden, target.self.id);
    assert.equal((await ack(rs[2].c, EV.REPORT_USER, { targetId: target.self.id, reason: 'bad-reason' })).code, 'BAD_INPUT');
    assert.equal((await ack(rs[2].c, EV.REPORT_USER, { targetId: target.self.id, reason: 'other' })).ok, true);
    await notice;
    advance(LIMITS.emoteWindowMs);
    assert.equal((await ack(target.c, EV.EMOTION_SENT, { kind: 'emote', id: 'wave' })).code, 'RESTRICTED');
    advance(LIMITS.restrictMs + 1);
    assert.equal((await ack(target.c, EV.EMOTION_SENT, { kind: 'emote', id: 'wave' })).ok, true);
    assert.equal((await ack(rs[2].c, EV.REPORT_USER, { targetId: 'nobody12345', reason: 'spam' })).code, 'NOT_FOUND');
    leaveAll(target, ...rs);
  });
});

// ---------------------------------------------------------------- 예외 상황
describe('예외 상황', () => {
  test('서버 연결이 끊기면 다른 사람에게 알리고, 곧 돌아오면 자리와 별명을 돌려준다', async () => {
    const a = await guest();
    const b = await guest();
    await walk(a, [a.pos.x - 30, a.pos.y]);
    const gone = once(b.c, EV.USER_DISCONNECTED);
    a.c.disconnect();
    await gone;
    const back = once(b.c, EV.PLAYER_JOINED);
    const c2 = await connect(a.tok);
    const re = await ack(c2, EV.JOIN_ROOM, LOOK);
    assert.equal(re.self.alias, a.self.alias);
    assert.equal(re.self.x, Math.round(a.pos.x * 10) / 10);
    assert.equal(re.room, a.join.room);
    assert.equal((await back).alias, a.self.alias);
    // 유예 시간이 지나면 처음 자리에서 시작
    c2.disconnect();
    await wait(50);
    advance(LIMITS.reconnectGraceMs + 1);
    const c3 = await connect(a.tok);
    const fresh = await ack(c3, EV.JOIN_ROOM, LOOK);
    assert.ok(Math.abs(fresh.self.y - SPAWN.y) <= 4);
    c3.disconnect(); leaveAll(b);
  });

  test('이동 키를 빠르게 반복해도 속도 제한을 넘지 못한다', async () => {
    const a = await guest();
    const b = await guest();
    const got = collect(b.c, EV.PLAYER_MOVED);
    const corr = collect(a.c, EV.POSITION_CORRECTED);
    const start = { ...a.pos };
    // 시간을 흘리지 않고 4px씩 25번 보낸다 (100px) → 허용량을 넘는 부분은 거절
    for (let i = 1; i <= 25; i++) a.c.emit(EV.PLAYER_MOVED, { x: start.x - i * 4, y: start.y, dir: 'left', anim: 'walk' });
    await ack(a.c, EV.PLAYER_MOVED, { x: start.x - 104, y: start.y, dir: 'left', anim: 'walk' });
    await wait(100);
    got.stop(); corr.stop();
    const last = got.got.filter((m) => m.id === a.self.id).at(-1);
    const moved = start.x - last.x;
    const cap = 64 * LIMITS.moveBudgetSec * LIMITS.moveTolerance + 8;
    assert.ok(moved <= cap + 1, `이동 ${moved}px이 허용량 ${cap}px 이하`);
    assert.ok(corr.got.length >= 1, '허용량을 넘으면 위치가 되돌려진다');
    leaveAll(a, b);
  });

  test('같은 사람이 두 번 들어오면 먼저 들어온 창을 정리한다', async () => {
    const watcher = await guest();
    const a = await guest();
    const replaced = once(a.c, EV.SESSION_REPLACED);
    const dropped = new Promise((r) => a.c.once('disconnect', r));
    const gone = once(watcher.c, EV.USER_DISCONNECTED, 2000, (m) => m.id === a.self.id);
    const c2 = await connect(a.tok);
    await replaced;
    assert.equal(await dropped, 'io server disconnect');
    await gone;
    const re = await ack(c2, EV.JOIN_ROOM, LOOK);
    assert.equal(re.ok, true);
    assert.equal(re.self.alias, a.self.alias, '자리를 이어받는다');
    // 같은 연결에서 두 번 입장은 거절
    assert.equal((await ack(c2, EV.JOIN_ROOM, LOOK)).code, 'BAD_STATE');
    const everyone = [...srv.world.rooms.values()].flatMap((r) => [...r.players.values()]);
    assert.equal(everyone.filter((p) => p.alias === a.self.alias).length, 1, '방 안에는 한 명만 남는다');
    c2.disconnect(); leaveAll(watcher);
  });

  test('여러 사람이 같은 자리에 동시에 앉으려 하면 한 사람만 앉는다', async () => {
    const gs = [await guest(), await guest(), await guest(), await guest()];
    for (const g of gs) await walk(g, [g.pos.x, 300]);
    advance(1000);
    const rs = await Promise.all(gs.map((g) => ack(g.c, EV.INTERACT, { objectId: 'shelter', action: 'sit' })));
    const ok = rs.filter((r) => r.ok);
    assert.equal(ok.length, 3, '정류장 의자는 세 자리');
    assert.equal(new Set(ok.map((r) => r.sit.idx)).size, 3, '서로 다른 자리');
    assert.equal(rs.find((r) => !r.ok).code, 'FULL');
    // 한 명이 일어나면 그 자리가 빈다
    const sitter = gs[rs.findIndex((r) => r.ok)];
    const waiter = gs[rs.findIndex((r) => !r.ok)];
    await ack(sitter.c, EV.INTERACT, { action: 'stand' });
    advance(1000);
    assert.equal((await ack(waiter.c, EV.INTERACT, { objectId: 'shelter', action: 'sit' })).ok, true);
    // 끊기면 자리도 비워진다
    advance(1000);
    const sitters = gs.filter((g, i) => g !== sitter && rs[i].ok);
    sitters[0].c.disconnect();
    await wait(80);
    advance(1000);
    assert.equal((await ack(sitter.c, EV.INTERACT, { objectId: 'shelter', action: 'sit' })).ok, true);
    leaveAll(...gs);
  });

  test('잘못된 위치 정보는 받아들이지 않는다', async () => {
    const a = await guest();
    const b = await guest();
    const got = collect(b.c, EV.PLAYER_MOVED);
    advance(1000);
    for (const bad of [{ x: NaN, y: 1 }, { x: '100', y: 100 }, { x: null, y: null }, { x: 1e9, y: 1e9 }, { x: -50, y: 300 }, {}, null, { x: a.pos.x, y: Infinity }]) {
      const r = await ack(a.c, EV.PLAYER_MOVED, bad);
      assert.equal(r.corrected, true, JSON.stringify(bad));
      assert.equal(r.x, a.pos.x);
    }
    await wait(50);
    got.stop();
    assert.equal(got.got.length, 0, '잘못된 위치는 다른 사람에게 전달되지 않는다');
    leaveAll(a, b);
  });

  test('비정상 이벤트를 계속 보내면 연결을 끊는다 (서버는 멀쩡하다)', async () => {
    const a = await guest();
    const b = await guest();
    const notice = once(a.c, EV.NOTICE, 3000);
    const dropped = new Promise((r) => a.c.once('disconnect', r));
    for (let i = 0; i < LIMITS.badEventsPerMinute + 5; i++) a.c.emit('HACK_' + i, { x: 1 });
    assert.equal((await notice).level, 'error');
    assert.equal(await dropped, 'io server disconnect');
    // 다른 사람은 계속 쓸 수 있다
    advance(5000);
    assert.equal((await ack(b.c, EV.EMOTION_SENT, { kind: 'emote', id: 'wave' })).ok, true);
    const h = await (await fetch(base + '/api/health')).json();
    assert.equal(h.ok, true);
    leaveAll(b);
  });

  test('너무 큰 메시지는 서버가 받지 않는다', async () => {
    const a = await guest();
    const dropped = new Promise((r) => a.c.once('disconnect', r));
    a.c.emit(EV.EMOTION_SENT, { kind: 'emote', id: 'x'.repeat(10_000) });
    assert.match(String(await dropped), /transport/);
  });
});

// ---------------------------------------------------------------- 규모
describe('규모', () => {
  test('20명이 함께 있어도 움직임이 모두에게 전달된다', async () => {
    const gs = [];
    for (let i = 0; i < 20; i++) gs.push(await guest());
    const room = gs[0].join.room;
    assert.ok(gs.every((g) => g.join.room === room));
    const waits = gs.slice(1).map((g) => once(g.c, EV.PLAYER_MOVED, 2000, (m) => m.id === gs[0].self.id));
    advance(500);
    await ack(gs[0].c, EV.PLAYER_MOVED, { x: gs[0].pos.x + 6, y: gs[0].pos.y, dir: 'right', anim: 'walk' });
    const t0 = Date.now();
    await Promise.all(waits);
    assert.ok(Date.now() - t0 < 1000);
    leaveAll(...gs);
  });

  test('한 방이 30명으로 차면 새 정거장이 열린다', async () => {
    await wait(100);
    const gs = [];
    for (let i = 0; i < LIMITS.roomCap + 1; i++) gs.push(await guest());
    const rooms = new Set(gs.map((g) => g.join.room));
    assert.equal(rooms.size, 2);
    const counts = [...srv.world.rooms.values()].map((r) => r.players.size).sort((x, y) => y - x);
    assert.ok(counts[0] <= LIMITS.roomCap);
    leaveAll(...gs);
  });

  test('세션 발급은 IP당 빈도 제한이 있다', async () => {
    const s2 = await startServer({ port: 0, dbPath: ':memory:', quiet: true, sessionLimit: 3 });
    const url = `http://localhost:${s2.port}/api/session`;
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await fetch(url, { method: 'POST' })).status);
    assert.deepEqual(codes, [200, 200, 200, 429, 429]);
    await s2.close();
  });
});
