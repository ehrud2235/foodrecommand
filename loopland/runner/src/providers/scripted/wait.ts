// 다른 참가자가 미션을 끝낼 때까지 기다리기(스크립트 기준선에서 제출하지 않는 자리).
import type { ScriptedAgent } from './agent.ts';

export interface WaitOptions {
  /** 동료를 기다릴 때 조회 간격(ms)과 최대 횟수 */
  pollMs?: number;
  maxPolls?: number;
}

export async function waitForEnd(a: ScriptedAgent, opts: WaitOptions = {}): Promise<null> {
  const pollMs = opts.pollMs ?? 1000;
  const maxPolls = opts.maxPolls ?? 600;
  for (let i = 0; i < maxPolls; i++) {
    const state = (await a.api.mission()).body.data.state;
    if (state === 'COMPLETED' || state === 'ABORTED') return null;
    await new Promise((r) => setTimeout(r, pollMs));
  }
  throw new Error(`세션이 끝나기를 ${maxPolls}번 기다렸다`);
}
