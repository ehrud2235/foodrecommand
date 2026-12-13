// 최소한의 데이터만 저장한다: 익명 게스트 토큰(해시), 차단, 신고, 하루 통계.
// 이름·연락처·취업 이력·IP는 저장하지 않는다.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

const sha = (s) => createHash('sha256').update(s).digest('hex');

export function openDb(file = process.env.DB_PATH || 'data/stop.db') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS guests (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      last_seen INTEGER NOT NULL,
      restricted_until INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS blocks (
      blocker TEXT NOT NULL,
      blocked TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (blocker, blocked)
    );
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reporter TEXT NOT NULL,
      reported TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS reports_by_target ON reports (reported, created_at);
    CREATE TABLE IF NOT EXISTS daily_stats (
      day TEXT PRIMARY KEY,
      visitors INTEGER NOT NULL DEFAULT 0,
      lanterns INTEGER NOT NULL DEFAULT 0
    );
  `);

  const q = {
    insertGuest: db.prepare('INSERT INTO guests (id, token_hash, created_at, last_seen) VALUES (?, ?, ?, ?)'),
    guestByHash: db.prepare('SELECT id, restricted_until FROM guests WHERE token_hash = ?'),
    touch: db.prepare('UPDATE guests SET last_seen = ? WHERE id = ?'),
    restrict: db.prepare('UPDATE guests SET restricted_until = ? WHERE id = ?'),
    restrictedUntil: db.prepare('SELECT restricted_until FROM guests WHERE id = ?'),
    addBlock: db.prepare('INSERT OR IGNORE INTO blocks (blocker, blocked, created_at) VALUES (?, ?, ?)'),
    clearBlocks: db.prepare('DELETE FROM blocks WHERE blocker = ?'),
    blocksOf: db.prepare('SELECT blocked FROM blocks WHERE blocker = ?'),
    recentPair: db.prepare('SELECT 1 FROM reports WHERE reporter = ? AND reported = ? AND created_at > ? LIMIT 1'),
    addReport: db.prepare('INSERT INTO reports (reporter, reported, reason, created_at) VALUES (?, ?, ?, ?)'),
    reporters: db.prepare('SELECT COUNT(DISTINCT reporter) AS n FROM reports WHERE reported = ? AND created_at > ?'),
    getDay: db.prepare('SELECT visitors, lanterns FROM daily_stats WHERE day = ?'),
    upDay: db.prepare(`INSERT INTO daily_stats (day, visitors, lanterns) VALUES (?, ?, ?)
      ON CONFLICT(day) DO UPDATE SET visitors = excluded.visitors, lanterns = excluded.lanterns`),
  };

  return {
    raw: db,
    // 토큰이 맞으면 그 게스트, 아니면 새 게스트
    session(token, now = Date.now()) {
      if (typeof token === 'string' && token.length >= 20 && token.length <= 100) {
        const g = q.guestByHash.get(sha(token));
        if (g) { q.touch.run(now, g.id); return { id: g.id, token, created: false }; }
      }
      const id = randomUUID();
      const fresh = randomBytes(24).toString('base64url');
      q.insertGuest.run(id, sha(fresh), now, now);
      return { id, token: fresh, created: true };
    },
    guestByToken(token) {
      if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
      const g = q.guestByHash.get(sha(token));
      return g ? { id: g.id, restrictedUntil: g.restricted_until } : null;
    },
    restrictedUntil: (id) => q.restrictedUntil.get(id)?.restricted_until || 0,
    restrict: (id, until) => q.restrict.run(until, id),
    blocksOf: (id) => new Set(q.blocksOf.all(id).map((r) => r.blocked)),
    addBlock: (a, b, now = Date.now()) => q.addBlock.run(a, b, now),
    clearBlocks: (a) => q.clearBlocks.run(a),
    // 같은 사람이 같은 대상을 창 안에서 여러 번 신고해도 한 번으로 친다
    addReport(reporter, reported, reason, windowMs, now = Date.now()) {
      if (!q.recentPair.get(reporter, reported, now - windowMs)) q.addReport.run(reporter, reported, reason, now);
      return q.reporters.get(reported, now - windowMs).n;
    },
    getDay: (day) => q.getDay.get(day) || { visitors: 0, lanterns: 0 },
    saveDay: (day, visitors, lanterns) => q.upDay.run(day, visitors, lanterns),
    close: () => db.close(),
  };
}
