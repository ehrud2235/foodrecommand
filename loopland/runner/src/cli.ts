// 실행기 명령줄: npm run runner -- --provider scripted|anthropic|openai
// 에이전트 토큰은 환경변수 LOOPLAND_AGENT_TOKEN에서만 읽는다(명령줄 기록에 남지 않게).
// 공급자 키도 환경변수에서만: anthropic = ANTHROPIC_API_KEY, openai = OPENAI_API_KEY(+ OPENAI_BASE_URL).
import { parseArgs } from 'node:util';
import { LooplandClient } from './client.ts';
import { runScripted } from './providers/scripted/index.ts';
import { runLlm } from './providers/llm/loop.ts';
import { anthropicAvailable, anthropicFactory, ANTHROPIC_DEFAULT_MODEL, type Effort } from './providers/llm/anthropic.ts';
import { openaiAvailable, openaiFactory } from './providers/llm/openai.ts';

const { values } = parseArgs({
  options: {
    server: { type: 'string', default: process.env.LOOPLAND_SERVER ?? 'http://127.0.0.1:4300' },
    provider: { type: 'string', default: process.env.LOOPLAND_PROVIDER ?? 'scripted' },
    model: { type: 'string', default: process.env.LOOPLAND_MODEL },
    effort: { type: 'string', default: process.env.LOOPLAND_EFFORT },
    'max-calls': { type: 'string', default: process.env.LOOPLAND_MAX_CALLS ?? '60' },
    'max-tokens': { type: 'string', default: process.env.LOOPLAND_MAX_TOKENS ?? '800000' },
    retries: { type: 'string', default: '10' },
    quiet: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
  },
});

const fail = (msg: string, code = 2): never => {
  console.error(msg);
  process.exit(code);
};

const token = process.env.LOOPLAND_AGENT_TOKEN;
if (!token) fail('LOOPLAND_AGENT_TOKEN 환경변수에 에이전트 토큰을 넣어라. 토큰은 운영자가 에이전트를 등록할 때 한 번 받는다.');
const num = (name: string, v: string | undefined, min: number, max: number): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(`--${name}는 ${min}~${max} 정수여야 한다.`);
  return n;
};
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
if (values.effort && !EFFORTS.includes(values.effort)) fail(`--effort는 ${EFFORTS.join('|')} 중 하나.`);

const api = new LooplandClient({ baseUrl: values.server!, token: token!, retries: num('retries', values.retries, 0, 30), backoffMs: 250, maxBackoffMs: 4000 });
const log = values.quiet ? () => {} : (s: string) => console.log(s);
const out = (r: unknown) => {
  const full = { ...(r as object), client: api.stats };
  console.log(values.json ? `RESULT ${JSON.stringify(full)}` : JSON.stringify(full, null, 2));
};

try {
  let r: { passed: boolean };
  switch (values.provider) {
    case 'scripted':
      r = await runScripted(api, log);
      break;
    case 'anthropic': {
      // 키 환경변수가 없어도 SDK는 `ant auth login` 프로필을 찾는다. 그것도 없으면 첫 호출이 실패하고 model_error로 끝난다.
      if (!anthropicAvailable()) console.error('ANTHROPIC_API_KEY 환경변수가 없다. SDK 기본 자격 증명(ant auth login 프로필)으로 시도한다. 키는 명령줄이나 파일에 적지 말고 환경변수로만 준다.');
      const factory = anthropicFactory({ model: values.model ?? ANTHROPIC_DEFAULT_MODEL, effort: values.effort as Effort | undefined });
      r = await runLlm(api, factory, { maxCalls: num('max-calls', values['max-calls'], 1, 1000), maxTokens: num('max-tokens', values['max-tokens'], 1000, 50_000_000), log });
      break;
    }
    case 'openai': {
      if (!openaiAvailable()) fail('OPENAI_API_KEY 환경변수가 없다.');
      if (!values.model) fail('openai 공급자는 --model(또는 LOOPLAND_MODEL)로 모델 이름을 정해야 한다.');
      const factory = openaiFactory({ model: values.model! });
      r = await runLlm(api, factory, { maxCalls: num('max-calls', values['max-calls'], 1, 1000), maxTokens: num('max-tokens', values['max-tokens'], 1000, 50_000_000), log });
      break;
    }
    default:
      fail(`모르는 공급자: ${values.provider}. scripted, anthropic, openai 중 하나.`);
      throw new Error('unreachable');
  }
  out(r);
  process.exit(r.passed ? 0 : 1);
} catch (e) {
  console.error(`실행 실패: ${(e as Error).message}`);
  process.exit(1);
}
