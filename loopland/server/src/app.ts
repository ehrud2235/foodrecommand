// HTTP 서버 조립. 테스트는 createServer를 직접 띄운다(port 0, 메모리 DB 가능).
import express from 'express';
import { createServer as createHttp, type Server } from 'node:http';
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
import { attachRealtime, type Realtime } from './realtime/opsChannel.ts';

export interface ServerOptions {
  dbPath: string;
  operatorKey?: string;
  port?: number;
  host?: string;
  quiet?: boolean;
  now?: () => Date;
  contentDir?: string;
  rateLimit?: { limit: number; windowMs: number };
}

export interface Running {
  game: Game;
  store: Store;
  operator: OperatorKeyCheck;
  http: Server;
  realtime: Realtime;
  url: string;
  close(): Promise<void>;
}

export function buildApp(game: Game, operator: OperatorKeyCheck, opts: Pick<ServerOptions, 'quiet' | 'rateLimit'> = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(express.json({ limit: '16kb' }));
  app.use('/schemas', express.static(SCHEMA_DIR, { index: false, dotfiles: 'deny' }));

  const rl = opts.rateLimit ?? { limit: 120, windowMs: 60_000 };
  const limiter = new RateLimiter(rl.limit, rl.windowMs, () => game.now().getTime());
  app.use('/api/agent', agentRouter(game, limiter));
  app.use('/api/ops', opsRouter(game, operator));

  app.use('/api', () => {
    throw new GameError('NOT_FOUND', '없는 API 경로다.', 'docs/API_CONTRACT.md에서 경로를 확인하라.');
  });
  app.use(errorHandler(game.logger, !!opts.quiet));
  return app;
}

export async function createServer(opts: ServerOptions): Promise<Running> {
  const now = opts.now ?? (() => new Date());
  const content = loadContent(opts.contentDir);
  const store = new Store(opts.dbPath);
  const game = new Game(store, content, now);
  const operator = store.tx(() => setupOperatorKey(store, opts.operatorKey, now));
  const app = buildApp(game, operator, opts);
  const http = createHttp(app);
  const realtime = attachRealtime(http, game, operator);
  await new Promise<void>((ok, fail) => {
    http.once('error', fail);
    http.listen(opts.port ?? 0, opts.host ?? '127.0.0.1', () => ok());
  });
  const addr = http.address() as AddressInfo;
  const host = addr.family === 'IPv6' ? `[${addr.address}]` : addr.address;
  return {
    game, store, operator, http, realtime,
    url: `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${addr.port}`,
    close: () => new Promise<void>((ok) => {
      void realtime.close();
      http.closeAllConnections?.();
      http.close(() => { store.close(); ok(); });
    }),
  };
}
