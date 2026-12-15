// OpenAI 호환 공급자: Chat Completions 형식(POST <base>/chat/completions).
// 키는 환경변수 OPENAI_API_KEY, 주소는 OPENAI_BASE_URL(기본 https://api.openai.com/v1). 호환 서버(로컬 모델 등)에도 쓴다.
import type { ModelFactory, ModelReply, ModelSession } from './types.ts';

export interface OpenAIOptions {
  model: string;
  baseURL?: string;
  apiKey?: string;
  maxTokens?: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export function openaiAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.OPENAI_API_KEY);
}

export function openaiFactory(o: OpenAIOptions): ModelFactory {
  const base = (o.baseURL ?? process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/+$/, '');
  const key = o.apiKey ?? process.env.OPENAI_API_KEY;
  if (!key) throw new Error('OPENAI_API_KEY 환경변수가 없다.');
  const doFetch = o.fetchImpl ?? fetch;
  return (system: string): ModelSession => {
    const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [{ role: 'system', content: system }];
    return {
      provider: 'openai',
      model: o.model,
      async send(userText: string): Promise<ModelReply> {
        messages.push({ role: 'user', content: userText });
        let last: unknown;
        for (let attempt = 0; attempt < 3; attempt++) {
          if (attempt) await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
          try {
            const r = await doFetch(`${base}/chat/completions`, {
              method: 'POST',
              headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
              body: JSON.stringify({ model: o.model, messages, max_tokens: o.maxTokens ?? 4000 }),
              signal: AbortSignal.timeout(o.timeoutMs ?? 120_000),
            });
            if (r.status === 429 || r.status >= 500) { last = new Error(`HTTP ${r.status}`); continue; }
            const j = (await r.json()) as any;
            if (!r.ok) { messages.pop(); throw new Error(`OpenAI 호환 API 오류 ${r.status}: ${String(j?.error?.message ?? '').slice(0, 200)}`); }
            const choice = j.choices?.[0];
            const text = String(choice?.message?.content ?? '');
            messages.push({ role: 'assistant', content: text });
            return {
              text,
              stop: String(choice?.finish_reason ?? 'unknown'),
              model: String(j.model ?? o.model),
              usage: { input: Number(j.usage?.prompt_tokens ?? 0), output: Number(j.usage?.completion_tokens ?? 0) },
            };
          } catch (e) {
            if ((e as Error).message.startsWith('OpenAI 호환 API 오류')) throw e;
            last = e;
          }
        }
        messages.pop();
        throw new Error(`OpenAI 호환 API에 닿지 못했다: ${String((last as Error)?.message ?? last)}`);
      },
    };
  };
}
