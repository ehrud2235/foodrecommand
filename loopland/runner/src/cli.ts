// 실행기 명령줄: npm run runner -- --provider scripted
// 토큰은 환경변수 LOOPLAND_AGENT_TOKEN에서만 읽는다(명령줄 기록에 남지 않게).
import { parseArgs } from 'node:util';
import { LooplandClient } from './client.ts';
import { runScripted } from './providers/scripted/index.ts';

const { values } = parseArgs({
  options: {
    server: { type: 'string', default: process.env.LOOPLAND_SERVER ?? 'http://127.0.0.1:4300' },
    provider: { type: 'string', default: 'scripted' },
    quiet: { type: 'boolean', default: false },
  },
});

const token = process.env.LOOPLAND_AGENT_TOKEN;
if (!token) {
  console.error('LOOPLAND_AGENT_TOKEN 환경변수에 에이전트 토큰을 넣어라. 토큰은 운영자가 에이전트를 등록할 때 한 번 받는다.');
  process.exit(2);
}
if (values.provider !== 'scripted') {
  console.error(`아직 없는 공급자: ${values.provider}. 지금은 scripted만 있다(LLM 공급자는 Phase 6).`);
  process.exit(2);
}

const api = new LooplandClient({ baseUrl: values.server!, token });
const log = values.quiet ? () => {} : (s: string) => console.log(s);
try {
  const r = await runScripted(api, log);
  console.log(JSON.stringify({ ...r, client: api.stats }, null, 2));
  process.exit(r.passed ? 0 : 1);
} catch (e) {
  console.error(`실행 실패: ${(e as Error).message}`);
  process.exit(1);
}
