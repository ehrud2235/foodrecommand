// 실행 설정. 모두 환경변수에서 읽고, 비밀값은 코드에 두지 않는다.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export interface Config {
  port: number;
  host: string;
  dbPath: string;
  operatorKey: string | undefined;
  rateLimitPerMinute: number;
}

function int(v: string | undefined, def: number, min: number, max: number, name: string): number {
  if (v === undefined || v === '') return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name}는 ${min}~${max} 정수여야 한다: ${v}`);
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: int(env.LOOPLAND_PORT ?? env.PORT, 4300, 0, 65535, 'LOOPLAND_PORT'),
    // 기본은 이 컴퓨터에서만 접속. 같은 네트워크의 다른 기기에서 에이전트를 붙이려면 0.0.0.0.
    host: env.LOOPLAND_HOST || '127.0.0.1',
    dbPath: env.LOOPLAND_DB ? resolve(env.LOOPLAND_DB) : join(ROOT_DIR, 'data', 'loopland.db'),
    operatorKey: env.LOOPLAND_OPERATOR_KEY || undefined,
    rateLimitPerMinute: int(env.LOOPLAND_RATE_LIMIT, 120, 1, 100000, 'LOOPLAND_RATE_LIMIT'),
  };
}
