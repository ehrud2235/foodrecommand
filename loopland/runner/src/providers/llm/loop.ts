// LLM 실행기: 관찰 → 모델 → JSON 하나 → Agent API → 결과를 다시 모델에게. 공급자와 상관없이 같은 차례 규칙.
// 상한: 모델 호출 수, 토큰 수. 모델이 잘못된 JSON을 내면 이유를 알려 주고 다시 묻는다(최대 maxRepairs번),
// 그래도 틀리면 그 차례를 건너뛰고 센다. 모델 API 오류가 이어지면 멈춘다. 어느 경우에도 예외로 끝나지 않는다(EX-13).
import type { LooplandClient, Reply } from '../../client.ts';
import type { RunResult } from '../scripted/index.ts';
import type { ModelFactory, ModelReply } from './types.ts';
import { parseStep, type Step } from './step.ts';
import { SYSTEM_PROMPT, afterText, repairText, skippedText, startText } from './prompt.ts';

export interface LlmOptions {
  /** 한 실행의 최대 모델 호출 수(다시 묻기 포함). 기본 60 */
  maxCalls?: number;
  /** 한 실행의 최대 토큰(입력 + 출력). 기본 800000 */
  maxTokens?: number;
  /** 한 차례에 잘못된 답을 다시 묻는 횟수. 기본 2 */
  maxRepairs?: number;
  /** 모델 API 오류가 이만큼 이어지면 멈춘다. 기본 3 */
  maxApiErrors?: number;
  /** wait: 미션 상태를 다시 보는 간격과 횟수. 기본 2000ms × 30 */
  waitPollMs?: number;
  waitPolls?: number;
  /** 모델 API 오류 뒤 기다리는 시간(ms) × 연속 횟수. 기본 1000 */
  apiErrorDelayMs?: number;
  log?: (s: string) => void;
}

export type StopReason = 'session_ended' | 'finish' | 'budget_calls' | 'budget_tokens' | 'model_error';

export interface LlmStats {
  calls: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  invalid_replies: number;
  repaired: number;
  skipped_turns: number;
  refusals: number;
  api_errors: number;
  steps: Record<string, number>;
  rejected: number;
}

export interface LlmResult extends RunResult {
  provider: string;
  model: string;
  stop_reason: StopReason;
  llm: LlmStats;
}

const ENDED = ['COMPLETED', 'ABORTED'];

export async function runLlm(api: LooplandClient, factory: ModelFactory, o: LlmOptions = {}): Promise<LlmResult> {
  const log = o.log ?? (() => {});
  const maxCalls = o.maxCalls ?? 60;
  const maxTokens = o.maxTokens ?? 800_000;
  const maxRepairs = o.maxRepairs ?? 2;
  const maxApiErrors = o.maxApiErrors ?? 3;
  const st: LlmStats = { calls: 0, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, invalid_replies: 0, repaired: 0, skipped_turns: 0, refusals: 0, api_errors: 0, steps: {}, rejected: 0 };

  const first = await api.mission();
  if (!first.body.ok) throw new Error(`미션 조회 실패: ${first.body.error.code} ${first.body.error.message}`);
  let mission = first.body.data;
  let world = (await api.world()).body.data;
  const missionId: string = mission.mission.id;
  const model = factory(SYSTEM_PROMPT);
  log(`미션 ${missionId} "${mission.mission.title}" 시작 (시드 ${mission.seed}) · ${model.provider}/${model.model}`);

  let lastArea: string | null = world.location?.area ?? null;
  let prompt = startText(mission, world);
  let actions = 0;
  let submissions = 0;
  let apiErrorsInRow = 0;
  let stop: StopReason = 'session_ended';
  const tokens = () => st.input_tokens + st.output_tokens;

  const refresh = async () => {
    mission = (await api.mission()).body.data;
    world = (await api.world()).body.data;
    const area = world.location?.area ?? null;
    const withMap = area !== lastArea;
    lastArea = area;
    return withMap;
  };

  turns: while (!ENDED.includes(mission.state)) {
    // 한 차례: 맞는 JSON이 나올 때까지 최대 1 + maxRepairs번 묻는다
    let step: Step | null = null;
    let ask = prompt;
    let used = { input: 0, output: 0 };
    let lastModel = model.model;
    for (let attempt = 0; attempt <= maxRepairs; attempt++) {
      if (st.calls >= maxCalls) { stop = 'budget_calls'; break turns; }
      if (tokens() >= maxTokens) { stop = 'budget_tokens'; break turns; }
      let reply: ModelReply;
      try {
        reply = await model.send(ask);
      } catch (e) {
        st.api_errors++;
        apiErrorsInRow++;
        log(`모델 API 오류 ${apiErrorsInRow}/${maxApiErrors}: ${(e as Error).message.slice(0, 200)}`);
        if (apiErrorsInRow >= maxApiErrors) { stop = 'model_error'; break turns; }
        attempt--; // 같은 글을 다시 보낸다(호출 수는 실제로 간 것만 센다)
        await new Promise((r) => setTimeout(r, (o.apiErrorDelayMs ?? 1000) * apiErrorsInRow));
        continue;
      }
      apiErrorsInRow = 0;
      st.calls++;
      st.input_tokens += reply.usage.input;
      st.output_tokens += reply.usage.output;
      st.cache_read_tokens += reply.usage.cache_read ?? 0;
      used = { input: used.input + reply.usage.input, output: used.output + reply.usage.output };
      lastModel = reply.model;
      if (reply.stop === 'refusal') st.refusals++;
      const parsed = parseStep(reply.text);
      if (parsed.ok) {
        step = parsed.step;
        if (attempt > 0) st.repaired++;
        break;
      }
      st.invalid_replies++;
      log(`잘못된 답 (${attempt + 1}/${maxRepairs + 1}): ${parsed.problem}`);
      ask = reply.stop === 'refusal' ? repairText('모델이 답을 거절했다. 이 세계 안의 행동 하나를 고르라.') : repairText(parsed.problem);
    }

    if (!step) {
      st.skipped_turns++;
      await refresh();
      prompt = skippedText(mission, world);
      continue;
    }

    st.steps[step.do] = (st.steps[step.do] ?? 0) + 1;
    const meta = { model: lastModel.slice(0, 80), input_tokens: used.input, output_tokens: used.output, ...(step.note ? { note: step.note.slice(0, 200) } : {}) };
    let res: Reply | null = null;
    let kind = '';
    switch (step.do) {
      case 'finish':
        log(`모델이 그만두기를 골랐다${step.note ? `: ${step.note}` : ''}`);
        stop = 'finish';
        break turns;
      case 'wait': {
        kind = '기다리기';
        const before = JSON.stringify(mission.stages);
        for (let i = 0; i < (o.waitPolls ?? 30); i++) {
          await new Promise((r) => setTimeout(r, o.waitPollMs ?? 2000));
          const m = (await api.mission()).body.data;
          mission = m;
          if (ENDED.includes(m.state) || (m.inbox ?? []).some((x: { unread?: boolean }) => x.unread === true) || JSON.stringify(m.stages) !== before) break;
        }
        res = { status: 200, body: { ok: true, data: { waited: true, state: mission.state }, error: { code: '', message: '' }, meta: {} } };
        log('기다렸다');
        break;
      }
      case 'action':
        kind = `행동 ${step.action}`;
        res = await api.act(step.action, step.target, step.params, meta);
        if (res.body.ok) actions++;
        log(`${step.action}${step.target ? ` ${step.target}` : ''} → ${res.body.ok ? res.body.data.result?.summary ?? 'ok' : `거부 ${res.body.error.code}`}`);
        break;
      case 'message':
        kind = '메시지';
        res = await api.message(step.to, step.type, step.text, step.clues);
        log(`메시지 → ${step.to}: ${res.body.ok ? 'ok' : `거부 ${res.body.error.code}`}`);
        break;
      case 'submit':
        kind = '제출';
        res = await api.submit(step.answer);
        submissions++;
        log(`제출 → ${res.status} ${res.body.ok ? res.body.data.state : res.body.error.code}`);
        break;
    }
    if (res && !res.body.ok) st.rejected++;
    // wait는 위에서 mission을 이미 새로 읽었지만 inbox는 읽는 순간 읽음 처리되므로 world만 더 읽는다
    let withMap: boolean;
    if (step.do === 'wait') {
      world = (await api.world()).body.data;
      const area = world.location?.area ?? null;
      withMap = area !== lastArea;
      lastArea = area;
    } else {
      withMap = await refresh();
    }
    prompt = afterText(kind, res!, mission, world, withMap);
  }

  const passed = mission.state === 'COMPLETED';
  log(`끝: ${mission.state} · 멈춘 이유 ${stop} · 모델 호출 ${st.calls}, 토큰 ${tokens()}, 잘못된 답 ${st.invalid_replies}(고침 ${st.repaired}, 건너뜀 ${st.skipped_turns})`);
  return {
    mission_id: missionId, passed, state: mission.state, actions, submissions, evaluation: mission.last_evaluation ?? null,
    provider: model.provider, model: model.model, stop_reason: ENDED.includes(mission.state) ? 'session_ended' : stop, llm: st,
  };
}
