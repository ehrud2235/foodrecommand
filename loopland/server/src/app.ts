// HTTP 서버 조립. 테스트는 createServer를 직접 띄운다(port 0, 메모리 DB 가능).
import express from 'express';
import { existsSync } from 'node:fs';
import { createServer as createHttp, type Server } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { GameError } from '../../shared/errors.ts';
import { SCHEMA_DIR } from '../../shared/validate.ts';
import { loadContent } from './content/loader.ts';
import { Store } from './data/store.ts';
import { Game } from './game.ts';
import { agentRouter } from './gateway/agentRouter.ts';
import { RateLimiter } from './gateway/rateLimit.ts';
import { errorHandler } from './gateway/respond.ts';
import { setupOperatorKey, type OperatorKeyCheck } from './ops/operatorKey.ts';
import { opsRouter } from './ops/router.ts';
import { RunManager } from './ops/runs.ts';
import { attachRealtime, type Realtime } from './realtime/opsChannel.ts';

/** 대시보드 빌드 결과(npm run build:web). 없으면 첫 화면에서 빌드 방법을 알려 준다. */
export const WEB_DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist');

/** 대시보드 페이지 보안 헤더. 스크립트는 같은 출처 파일만, 연결은 같은 출처(HTTP·WebSocket)만. */
const PAGE_HEADERS: Record<string, string> = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

export interface ServerOptions {
  dbPath: string;
  operatorKey?: string;
  port?: number;
  host?: string;
  quiet?: boolean;
  now?: () => Date;
  contentDir?: string;
  rateLimit?: { limit: number; windowMs: number };
  /** 대시보드 정적 파일 폴더(테스트용). 기본 WEB_DIST */
  webDir?: string;
  /** 실행기 프로세스에 넘길 환경(공급자 키를 찾는 곳). 기본 process.env. 테스트용 */
  runnerEnv?: NodeJS.ProcessEnv;
}

export interface Running {
  game: Game;
  store: Store;
  operator: OperatorKeyCheck;
  http: Server;
  realtime: Realtime;
  runs: RunManager;
  url: string;
  close(): Promise<void>;
}

export function buildApp(game: Game, operator: OperatorKeyCheck, opts: Pick<ServerOptions, 'quiet' | 'rateLimit' | 'webDir'> & { runs?: RunManager } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(express.json({ limit: '16kb' }));
  app.use('/schemas', express.static(SCHEMA_DIR, { index: false, dotfiles: 'deny' }));

  const rl = opts.rateLimit ?? { limit: 120, windowMs: 60_000 };
  const limiter = new RateLimiter(rl.limit, rl.windowMs, () => game.now().getTime());
  app.use('/api/agent', agentRouter(game, limiter));
  app.use('/api/ops', opsRouter(game, operator, opts.runs));

  app.use('/api', () => {
    throw new GameError('NOT_FOUND', '없는 API 경로다.', 'docs/API_CONTRACT.md에서 경로를 확인하라.');
  });

  // 대시보드(화면 A~F). 화면 이동은 주소의 # 뒤로 하므로 index.html 하나면 된다.
  const webDir = opts.webDir ?? WEB_DIST;
  app.use((_req, res, next) => {
    for (const [k, v] of Object.entries(PAGE_HEADERS)) res.setHeader(k, v);
    next();
  });
  if (existsSync(join(webDir, 'index.html'))) {
    app.use(express.static(webDir, { index: 'index.html', dotfiles: 'deny', fallthrough: true }));
  } else {
    app.get('/', (_req, res) => {
      res.type('text/plain; charset=utf-8').send('LOOPLAND 서버는 켜져 있지만 대시보드가 아직 빌드되지 않았다.\n프로젝트 폴더에서 npm run build:web 을 한 번 실행한 뒤 이 주소를 새로 고쳐라.\n');
    });
  }
  app.use(errorHandler(game.logger, !!opts.quiet));
  return app;
}

export async function createServer(opts: ServerOptions): Promise<Running> {
  const now = opts.now ?? (() => new Date());
  const content = loadContent(opts.contentDir);
  const store = new Store(opts.dbPath);
  const game = new Game(store, content, now);
  const operator = store.tx(() => setupOperatorKey(store, opts.operatorKey, now));
  let url = '';
  const runs = new RunManager(game, { serverUrl: () => url, env: opts.runnerEnv });
  const app = buildApp(game, operator, { ...opts, runs });
  const http = createHttp(app);
  const realtime = attachRealtime(http, game, operator);
  await new Promise<void>((ok, fail) => {
    http.once('error', fail);
    http.listen(opts.port ?? 0, opts.host ?? '127.0.0.1', () => ok());
  });
  const addr = http.address() as AddressInfo;
  const host = addr.family === 'IPv6' ? `[${addr.address}]` : addr.address;
  url = `http://${host === '0.0.0.0' || host === '[::]' ? '127.0.0.1' : host}:${addr.port}`;
  return {
    game, store, operator, http, realtime, runs, url,
    close: () => runs.stopAll().then(() => new Promise<void>((ok) => {
      void realtime.close();
      http.closeAllConnections?.();
      http.close(() => { store.close(); ok(); });
    })),
  };
}
