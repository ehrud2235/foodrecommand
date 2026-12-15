// Anthropic 공급자: 공식 SDK(@anthropic-ai/sdk)의 Messages API.
// 키는 SDK가 환경변수(ANTHROPIC_API_KEY 등)에서 읽는다. 코드와 명령줄에 키를 두지 않는다.
import Anthropic from '@anthropic-ai/sdk';
import type { ModelFactory, ModelReply, ModelSession } from './types.ts';

export const ANTHROPIC_DEFAULT_MODEL = 'claude-opus-5-5';

/** 서버 쪽 대체(refusal fallback)를 받는 모델. 다른 모델에는 그 매개변수를 보내지 않는다. */
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface AnthropicOptions {
  model?: string;
  effort?: Effort;
  maxTokens?: number;
  /** 테스트용: 가짜 서버 주소. 보통은 비워 두면 SDK 기본값(또는 ANTHROPIC_BASE_URL). */
  baseURL?: string;
  /** 테스트용 키. 실제 실행에서는 넣지 않는다(환경변수). */
  apiKey?: string;
}

export function anthropicAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN);
}

export function anthropicFactory(o: AnthropicOptions = {}): ModelFactory {
  const model = o.model ?? ANTHROPIC_DEFAULT_MODEL;
  const client = new Anthropic({
    ...(o.apiKey ? { apiKey: o.apiKey } : {}),
    ...(o.baseURL ? { baseURL: o.baseURL } : {}),
  });
  return (system: string): ModelSession => {
    // 대화는 덧붙이기만 한다. 모델이 낸 내용(생각 블록 포함)을 그대로 돌려보낸다.
    const messages: Anthropic.Beta.BetaMessageParam[] = [];
    return {
      provider: 'anthropic',
      model,
      async send(userText: string): Promise<ModelReply> {
        messages.push({ role: 'user', content: userText });
        const fallback = FALLBACK_MODELS.has(model);
        let res: Anthropic.Beta.BetaMessage;
        try {
          res = await client.beta.messages.create({
          model,
          max_tokens: o.maxTokens ?? 16000,
          system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
          cache_control: { type: 'ephemeral' },
          output_config: { effort: o.effort ?? 'medium' },
          messages,
          ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
          });
        } catch (e) {
          messages.pop(); // 실패한 차례는 기록에 남기지 않는다(다시 보낼 때 같은 글이 두 번 쌓이지 않게)
          throw e;
        }
        // 빈 답(거절 등)은 기록에 넣지 않는다. 빈 assistant 차례는 다음 요청에서 거부된다.
        if (res.content.length) messages.push({ role: 'assistant', content: res.content as Anthropic.Beta.BetaContentBlockParam[] });
        const text = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join('\n');
        return {
          text,
          stop: String(res.stop_reason ?? 'unknown'),
          model: String(res.model ?? model),
          usage: {
            input: res.usage.input_tokens ?? 0,
            output: res.usage.output_tokens ?? 0,
            cache_read: res.usage.cache_read_input_tokens ?? 0,
            cache_write: res.usage.cache_creation_input_tokens ?? 0,
          },
        };
      },
    };
  };
}
