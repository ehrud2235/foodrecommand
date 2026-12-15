// Phase 6 안정성: 서버 재시작 뒤 이어 가기(EX-10), 응답을 잃은 요청의 재전송(EX-09·EX-10), 에이전트 10개 동시 실행(부하).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Running } from '../../server/src/app.ts';
import { LooplandClient } from '../../runner/src/client.ts';
import { runScripted } from '../../runner/src/providers/scripted/index.ts';
import { client, start } from '../helpers.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 세션의 받아들여진 행동들이 tick을 하나씩 따로 가졌는지(같은 행동이 두 번 적용되지 않았는지). */
async function assertTicksUnique(c: ReturnType<typeof client>, sid: string) {
  const ev = (await c.op('GET', `/sessions/${sid}/events?type=action&ok=true&limit=1000`)).body.data.events as { tick: number | null }[];
  const ticks = ev.map((e) => e.tick).filter((t): t is number => t !== null);
  assert.equal(new Set(ticks).size, ticks.length, `tick이 겹친다: ${ticks.join(',')}`);
  const s = (await c.op('GET', `/sessions/${sid}`)).body.data.session;
  assert.equal(Math.max(0, ...ticks), s.tick, '마지막 tick = 세션 tick');
  return { session: s, accepted: ev.length };
}

test('EX-10 실행 중에 서버가 꺼졌다 같은 DB로 다시 켜져도 실행기가 이어 가서 미션을 끝낸다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'loopland-ex10-'));
  const dbPath = join(dir, 'ex10.db');
  let srv: Running = await start({ dbPath });
  const port = Number(new URL(srv.url).port);
  try {
    const c = client(srv);
    const a = await c.register('ex10-runner');
    const sid = await c.session('m02', [{ id: a.id }], 39);
    let posts = 0;
    let restart: Promise<void> | null = null;
    let downAt = 0;
    let upAt = 0;
    const fetchImpl: typeof fetch = async (url, init) => {
      if (init?.method === 'POST' && ++posts === 8 && !restart) {
        // 여덟 번째 행동을 보내기 직전에 서버를 끈다. 0.8초 뒤 같은 포트·DB로 다시 켠다.
        downAt = Date.now();
        restart = (async () => {
          await srv.close();
          await sleep(800);
          srv = await start({ dbPath, port });
          upAt = Date.now();
        })();
        await sleep(20);
      }
      return fetch(url, init);
    };
    const api = new LooplandClient({ baseUrl: srv.url, token: a.token, retries: 10, backoffMs: 100, maxBackoffMs: 1000, fetchImpl });
    const r = await runScripted(api, () => {});
    await restart;
    assert.ok(restart, '서버를 실제로 껐다 켰다');
    assert.ok(upAt - downAt >= 800);
    assert.equal(r.passed, true, JSON.stringify(r.evaluation));
    assert.ok(api.stats.retries >= 1, `재시도 ${api.stats.retries}`);
    const c2 = client(srv);
    const { session, accepted } = await assertTicksUnique(c2, sid);
    assert.equal(session.state, 'COMPLETED');
    assert.equal(accepted, r.actions, '실행기가 센 행동 수 = 서버에 적용된 행동 수');
    console.log(`# EX-10 재시작 ${upAt - downAt}ms, 실행기 재시도 ${api.stats.retries}, 행동 ${r.actions}`);
  } finally {
    await srv.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('EX-10 적용된 뒤 응답을 잃은 행동은 같은 키로 다시 보내 한 번만 적용된다', async () => {
  const srv = await start();
  try {
    const c = client(srv);
    const a = await c.register('lost-reply');
    const sid = await c.session('m01', [{ id: a.id }], 6);
    let posts = 0;
    const lost: string[] = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      const res = await fetch(url, init);
      if (init?.method === 'POST' && [3, 7].includes(++posts)) {
        // 서버는 처리하고 커밋했지만 응답이 오는 길에 연결이 끊긴 것처럼
        lost.push((init.headers as Record<string, string>)['idempotency-key']);
        await res.arrayBuffer();
        throw new TypeError('fetch failed (응답 유실 흉내)');
      }
      return res;
    };
    const api = new LooplandClient({ baseUrl: srv.url, token: a.token, backoffMs: 20, fetchImpl });
    const r = await runScripted(api, () => {});
    assert.equal(r.passed, true);
    assert.equal(lost.length, 2);
    assert.equal(api.stats.retries, 2);
    const { accepted } = await assertTicksUnique(c, sid);
    assert.equal(accepted, r.actions, '잃은 응답 두 번에도 행동은 한 번씩만 적용');
  } finally {
    await srv.close();
  }
});

test('부하: 에이전트 10개가 세션 5개에서 동시에 움직여도 모두 끝나고 상태가 어긋나지 않는다', async () => {
  const srv = await start();
  try {
    const c = client(srv);
    const plan: { mission: string; seed: number; n: number }[] = [
      { mission: 'm04', seed: 61, n: 3 }, { mission: 'm03', seed: 62, n: 3 }, { mission: 'm05', seed: 63, n: 2 },
      { mission: 'm01', seed: 64, n: 1 }, { mission: 'm02', seed: 65, n: 1 },
    ];
    const runs: { sid: string; token: string }[] = [];
    for (const p of plan) {
      const team = [];
      for (let i = 0; i < p.n; i++) team.push(await c.register(`load-${p.mission}-${i}`));
      const sid = await c.session(p.mission, team.map((t) => ({ id: t.id })), p.seed);
      for (const t of team) runs.push({ sid, token: t.token });
    }
    assert.equal(runs.length, 10);
    const times: number[] = [];
    const statuses = new Map<number, number>();
    const fetchImpl: typeof fetch = async (url, init) => {
      const t0 = performance.now();
      const res = await fetch(url, init);
      times.push(performance.now() - t0);
      statuses.set(res.status, (statuses.get(res.status) ?? 0) + 1);
      return res;
    };
    const t0 = Date.now();
    const clients = runs.map((x) => new LooplandClient({ baseUrl: srv.url, token: x.token, fetchImpl }));
    const results = await Promise.all(clients.map((api) => runScripted(api, () => {}, { pollMs: 150, maxPolls: 400 })));
    const wall = Date.now() - t0;
    assert.ok(results.every((r) => r.passed), JSON.stringify(results.map((r) => [r.mission_id, r.state])));
    const five = [...statuses.keys()].filter((s) => s >= 500);
    assert.deepEqual(five, [], `5xx 응답: ${five.join(',')}`);
    for (const sid of new Set(runs.map((x) => x.sid))) {
      const { session } = await assertTicksUnique(c, sid);
      assert.equal(session.state, 'COMPLETED');
    }
    times.sort((x, y) => x - y);
    const pct = (q: number) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * q))]);
    const st = Object.fromEntries([...statuses.entries()].sort(([x], [y]) => x - y));
    console.log(`# 부하: 요청 ${times.length}, 응답 코드 ${JSON.stringify(st)}, 지연 p50 ${pct(0.5)}ms p95 ${pct(0.95)}ms 최대 ${pct(1)}ms, 전체 ${wall}ms`);
    assert.ok(pct(0.95) < 500, `p95 ${pct(0.95)}ms`);
  } finally {
    await srv.close();
  }
});
