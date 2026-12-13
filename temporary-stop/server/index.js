// HTTP(익명 세션 발급, 정적 파일) + Socket.IO(실시간 동기화) 진입점
import express from 'express';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Server } from 'socket.io';
import { openDb } from './db.js';
import { createWorld } from './world.js';

const here = dirname(fileURLToPath(import.meta.url));

export async function startServer({ port = Number(process.env.PORT) || 3000, host = process.env.HOST, dbPath, quiet = false, now, sessionLimit = 30 } = {}) {
  const log = quiet ? () => {} : (...a) => console.log(new Date().toISOString(), ...a);
  const db = openDb(dbPath);
  const world = createWorld({ db, log, ...(now ? { now } : {}) });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', process.env.TRUST_PROXY === '1');
  app.use(express.json({ limit: '2kb' }));
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });

  app.get('/api/health', (req, res) => res.json({ ok: true, ...world.stats() }));

  // 익명 게스트 세션: 토큰이 있으면 이어 쓰고, 없으면 새로 만든다. 가입·개인정보 없음.
  // IP는 메모리에서 잠깐 요청 수를 세는 데만 쓰고 저장하지 않는다.
  const hits = new Map();
  const sweepHits = setInterval(() => hits.clear(), 60_000);
  sweepHits.unref();
  app.post('/api/session', (req, res) => {
    const ip = req.ip || 'unknown';
    const n = (hits.get(ip) || 0) + 1;
    hits.set(ip, n);
    if (n > sessionLimit) return res.status(429).json({ ok: false, text: '잠시 뒤에 다시 시도해 주세요' });
    const s = db.session(req.body?.token);
    res.json({ ok: true, token: s.token, resumed: !s.created });
  });

  const dist = join(here, '..', 'dist');
  if (existsSync(dist)) {
    app.use(express.static(dist, { index: 'index.html', maxAge: '1h' }));
    app.get(/^\/(?!api\/|socket\.io\/).*/, (req, res) => res.sendFile(join(dist, 'index.html')));
  }

  const http = createServer(app);
  const io = new Server(http, {
    maxHttpBufferSize: 4096,
    pingInterval: 10_000,
    pingTimeout: 8_000,
    serveClient: false,
    cors: process.env.CORS_ORIGIN ? { origin: process.env.CORS_ORIGIN.split(',') } : undefined,
  });

  io.use((socket, next) => {
    const g = db.guestByToken(socket.handshake.auth?.token);
    if (!g) return next(new Error('NO_SESSION'));
    socket.data.guestId = g.id;
    next();
  });
  io.on('connection', (socket) => world.connect(socket));

  await new Promise((resolve) => http.listen(port, host, resolve));
  const actual = http.address().port;
  log(`잠깐정거장 서버가 http://localhost:${actual} 에서 열렸어요`);

  return {
    port: actual,
    io,
    world,
    db,
    async close() {
      world.close();
      clearInterval(sweepHits);
      await new Promise((resolve) => io.close(() => resolve()));
      db.close();
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const s = await startServer();
  const stop = async () => { await s.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
