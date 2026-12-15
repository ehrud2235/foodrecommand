// LLM 실행기(Phase 6): 키 없이 가짜 모델과 가짜 공급자 서버로 차례 규칙, JSON 복구(EX-13), 상한, 공급자 요청 모양을 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer as httpServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { LooplandClient } from '../../runner/src/client.ts';
import { runScripted } from '../../runner/src/providers/scripted/index.ts';
import { runLlm } from '../../runner/src/providers/llm/loop.ts';
import { anthropicFactory } from '../../runner/src/providers/llm/anthropic.ts';
import { openaiFactory } from '../../runner/src/providers/llm/openai.ts';
import type { ModelFactory, ModelSession } from '../../runner/src/providers/llm/types.ts';
import { client, start } from '../helpers.ts';

/** 답을 차례대로 내는 가짜 모델. 함수면 받은 글을 보고 만든다. */
function fakeModel(answers: (string | ((prompt: string) => string))[], seen: string[] = []): ModelFactory {
  return (): ModelSession => ({
    provider: 'fake',
    model: 'fake-model-1',
    async send(prompt: string) {
      seen.push(prompt);
      const a = answers.length ? answers.shift()! : '{"do":"finish","note":"더 없음"}';
      return { text: typeof a === 'function' ? a(prompt) : a, usage: { input: 100, output: 10 }, stop: 'end_turn', model: 'fake-model-1' };
    },
  });
}

/** 스크립트 실행기가 한 행동과 제출을 기록한다. */
class Recorder extends LooplandClient {
  steps: Record<string, unknown>[] = [];
  answer: Record<string, any> | null = null;
  override act(action: string, target?: string, params?: Record<string, unknown>, meta?: Record<string, unknown>) {
    this.steps.push({ do: 'action', action, ...(target ? { target } : {}), ...(params ? { params } : {}) });
    return super.act(action, target, params, meta);
  }
  override submit(answer: Record<string, unknown>) {
    this.answer = answer;
    return super.submit(answer);
  }
}

test('가짜 모델이 JSON 행동으로 M01을 끝까지 푼다: 잘못된 답은 다시 물어 고치고, 행동마다 모델 정보가 기록된다', async () => {
  // 1) 같은 미션·시드를 스크립트 실행기로 한 번 풀어 행동 순서와 답의 단서 종류를 얻는다
  const rec = await start();
  let plan: Record<string, unknown>[];
  let answer: Record<string, any>;
  let evidenceTypes: string[];
  try {
    const c = client(rec);
    const a = await c.register('recorder');
    const sid = await c.session('m01', [{ id: a.id }], 6);
    const r = new Recorder({ baseUrl: rec.url, token: a.token });
    assert.equal((await runScripted(r, () => {})).passed, true);
    plan = r.steps;
    answer = r.answer!;
    const clues = (await c.op('GET', `/sessions/${sid}`)).body.data.participants[0].clues as { id: string; type: string }[];
    evidenceTypes = answer.evidence.map((id: string) => clues.find((x) => x.id === id)!.type);
  } finally {
    await rec.close();
  }

  // 2) 새 서버에서 가짜 모델이 같은 행동을 JSON으로 낸다. 처음 두 번은 틀린 답.
  const srv = await start();
  try {
    const c = client(srv);
    const a = await c.register('llm-fake');
    const sid = await c.session('m01', [{ id: a.id }], 6);
    const seen: string[] = [];
    const submit = (prompt: string) => {
      const line = prompt.split('\n').find((l) => l.startsWith('세계: '))!;
      const clues = JSON.parse(line.slice('세계: '.length)).clues as { id: string; type: string }[];
      const evidence = evidenceTypes.map((t) => clues.find((x) => x.type === t)!.id);
      return JSON.stringify({ do: 'submit', answer: { ...answer, evidence: [...new Set(evidence)] } });
    };
    const answers = [
      '먼저 둘러보겠다.',                      // JSON 없음 → 다시 묻기
      '{"do":"action","action":"MOVE"',          // 깨진 JSON → 다시 묻기
      ...plan.map((s, i) => (i === 0 ? '```json\n' + JSON.stringify({ ...s, note: '첫 행동' }) + '\n```' : JSON.stringify(s))),
      submit,
    ];
    const api = new LooplandClient({ baseUrl: srv.url, token: a.token });
    const r = await runLlm(api, fakeModel(answers, seen), { maxCalls: 100 });
    assert.equal(r.passed, true, JSON.stringify(r.evaluation));
    assert.equal(r.state, 'COMPLETED');
    assert.equal(r.stop_reason, 'session_ended');
    assert.equal(r.llm.invalid_replies, 2);
    assert.equal(r.llm.repaired, 1);
    assert.equal(r.llm.skipped_turns, 0);
    assert.equal(r.llm.calls, plan.length + 3);
    assert.equal(r.llm.input_tokens, 100 * r.llm.calls);
    assert.equal(r.submissions, 1);
    // 모델에게 간 글: 첫 관찰에 미션과 제출 스키마, 다시 묻기에 이유
    assert.match(seen[0], /submission_schema/);
    assert.match(seen[1], /JSON 객체가 없다/);
    assert.match(seen[2], /읽을 수 없다|JSON 객체가 없다/);
    // 서버 기록: 행동마다 client_meta(모델, 토큰, 메모)
    const ev = (await c.op('GET', `/sessions/${sid}/events?type=action&limit=1000`)).body.data.events as { payload: Record<string, any> }[];
    assert.equal(ev.length, plan.length);
    const meta = ev[0].payload.client_meta;
    assert.equal(meta.model, 'fake-model-1');
    assert.equal(meta.input_tokens, 300, '첫 행동은 세 번 물어 얻었다');
    assert.equal(meta.note, '첫 행동');
  } finally {
    await srv.close();
  }
});

test('EX-13 모델이 계속 엉뚱한 글만 내도 실행기는 차례를 건너뛰고 호출 상한에서 멈춘다(예외 없음, 행동 0)', async () => {
  const srv = await start();
  try {
    const c = client(srv);
    const a = await c.register('llm-garbage');
    const sid = await c.session('m01', [{ id: a.id }], 2);
    const api = new LooplandClient({ baseUrl: srv.url, token: a.token });
    const r = await runLlm(api, fakeModel(Array(50).fill('북쪽으로 가 보자. 무엇이 있을까?')), { maxCalls: 7 });
    assert.equal(r.stop_reason, 'budget_calls');
    assert.equal(r.llm.calls, 7);
    assert.equal(r.llm.invalid_replies, 7);
    assert.equal(r.llm.skipped_turns, 2);
    assert.equal(r.actions, 0);
    assert.equal(r.passed, false);
    const ev = (await c.op('GET', `/sessions/${sid}/events?type=action`)).body.data.events;
    assert.equal(ev.length, 0);
  } finally {
    await srv.close();
  }
});

test('토큰 상한, 모델 API 오류 연속, 거부된 행동과 그만두기', async () => {
  const srv = await start();
  try {
    const c = client(srv);
    const agents = [await c.register('llm-tokens'), await c.register('llm-errors'), await c.register('llm-reject')];
    for (const [i, a] of agents.entries()) await c.session('m01', [{ id: a.id }], 10 + i);
    // 토큰 상한: 호출마다 110 토큰, 상한 250이면 세 번째 호출 전에 멈춘다
    const t = await runLlm(new LooplandClient({ baseUrl: srv.url, token: agents[0].token }), fakeModel(Array(10).fill('{"do":"action","action":"INSPECT","target":"here"}')), { maxTokens: 250 });
    assert.equal(t.stop_reason, 'budget_tokens');
    assert.equal(t.llm.calls, 3);
    // 모델 API 오류가 세 번 이어지면 멈춘다
    const broken: ModelFactory = () => ({ provider: 'fake', model: 'down', async send() { throw new Error('503 overloaded'); } });
    const e = await runLlm(new LooplandClient({ baseUrl: srv.url, token: agents[1].token }), broken, { apiErrorDelayMs: 1 });
    assert.equal(e.stop_reason, 'model_error');
    assert.equal(e.llm.api_errors, 3);
    assert.equal(e.llm.calls, 0);
    // 서버가 거부한 행동은 이유와 함께 모델에게 돌아가고, 모델이 그만두면 끝난다
    const seen: string[] = [];
    const g = await runLlm(new LooplandClient({ baseUrl: srv.url, token: agents[2].token }),
      fakeModel(['{"do":"action","action":"MOVE","target":"observatory.dome"}', '{"do":"finish"}'], seen));
    assert.equal(g.stop_reason, 'finish');
    assert.equal(g.llm.rejected, 1);
    assert.match(seen[1], /"ok":false/);
    assert.match(seen[1], /"code":"[A-Z_]+"/);
  } finally {
    await srv.close();
  }
});

/** 공급자 API 흉내 서버: 요청을 모아 두고 정해진 답을 준다. */
async function fakeProvider(reply: (body: any, req: IncomingMessage) => unknown) {
  const requests: { path: string; headers: IncomingMessage['headers']; body: any }[] = [];
  const s = httpServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      requests.push({ path: req.url ?? '', headers: req.headers, body });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply(body, req)));
    });
  });
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', () => ok()));
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, requests, close: () => new Promise<void>((ok) => s.close(() => ok())) };
}

test('Anthropic 공급자: 공식 SDK 요청 모양(모델, 노력, 캐시, 대체 모델)과 생각 블록을 그대로 돌려보내는 대화', async () => {
  let n = 0;
  const fake = await fakeProvider(() => ({
    id: `msg_${++n}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5',
    content: [{ type: 'thinking', thinking: '', signature: `sig${n}` }, { type: 'text', text: n === 1 ? '{"do":"wait"}' : '{"do":"finish"}' }],
    stop_reason: 'end_turn', stop_sequence: null,
    usage: { input_tokens: 1200, output_tokens: 40, cache_read_input_tokens: 800, cache_creation_input_tokens: 0 },
  }));
  try {
    const session = anthropicFactory({ baseURL: fake.url, apiKey: 'test-key-not-real', effort: 'low' })('규칙');
    const r1 = await session.send('관찰 1');
    const r2 = await session.send('관찰 2');
    assert.equal(r1.text, '{"do":"wait"}');
    assert.deepEqual(r1.usage, { input: 1200, output: 40, cache_read: 800, cache_write: 0 });
    assert.equal(fake.requests.length, 2);
    const [q1, q2] = fake.requests;
    assert.match(q1.path, /\/v1\/messages/);
    // SDK 1.x는 키를 Authorization: Bearer로 보낸다(이전 판은 x-api-key)
    assert.ok(q1.headers.authorization === 'Bearer test-key-not-real' || q1.headers['x-api-key'] === 'test-key-not-real', JSON.stringify(q1.headers));
    assert.match(String(q1.headers['anthropic-beta']), /server-side-fallback-2026-07-01/);
    assert.equal(q1.body.model, 'claude-opus-5-5');
    assert.equal(q1.body.fallbacks, 'default');
    assert.deepEqual(q1.body.output_config, { effort: 'low' });
    assert.equal(q1.body.system[0].text, '규칙');
    assert.deepEqual(q1.body.system[0].cache_control, { type: 'ephemeral' });
    assert.equal(q1.body.thinking, undefined, 'thinking은 보내지 않는다(Opus 5.5는 늘 켜짐)');
    assert.equal(q1.body.temperature, undefined);
    // 두 번째 요청: 앞 대화(생각 블록 포함)를 고치지 않고 덧붙인다
    assert.equal(q2.body.messages.length, 3);
    assert.equal(q2.body.messages[1].role, 'assistant');
    assert.equal(q2.body.messages[1].content[0].type, 'thinking');
    assert.equal(q2.body.messages[1].content[0].signature, 'sig1');
    assert.equal(q2.body.messages[2].content, '관찰 2');
    assert.equal(r2.text, '{"do":"finish"}');
  } finally {
    await fake.close();
  }
});

test('OpenAI 호환 공급자: chat/completions 요청 모양과 키 헤더', async () => {
  const fake = await fakeProvider((body) => ({
    id: 'cmpl_1', model: body.model, choices: [{ index: 0, message: { role: 'assistant', content: '{"do":"wait"}' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 50, completion_tokens: 6 },
  }));
  try {
    const session = openaiFactory({ model: 'local-model', baseURL: fake.url, apiKey: 'test-openai-key' })('규칙');
    const r = await session.send('관찰');
    await session.send('관찰 2');
    assert.deepEqual(r, { text: '{"do":"wait"}', stop: 'stop', model: 'local-model', usage: { input: 50, output: 6 } });
    const [q1, q2] = fake.requests;
    assert.equal(q1.path, '/chat/completions');
    assert.equal(q1.headers.authorization, 'Bearer test-openai-key');
    assert.deepEqual(q1.body.messages, [{ role: 'system', content: '규칙' }, { role: 'user', content: '관찰' }]);
    assert.equal(q2.body.messages.length, 4);
    assert.equal(q2.body.messages[2].role, 'assistant');
  } finally {
    await fake.close();
  }
});
