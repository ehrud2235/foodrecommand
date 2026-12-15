// 실시간 채널: Socket.IO 네임스페이스 /ops (대시보드 전용, 운영자 키 인증). API_CONTRACT.md 4절.
// 커밋된 이벤트만 보낸다(Event Logger가 커밋 뒤에 bus로 알림). 에이전트는 이 채널을 쓰지 않는다.
// 처음 연결하면 전체 방(all)에 있고, watch로 세션을 고르면 그 세션 방(session:<id>)으로 옮겨 그 세션 것만 받는다.
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { Game } from '../game.ts';
import type { LogEvent } from '../log/events.ts';
import type { OperatorKeyCheck } from '../ops/operatorKey.ts';

const ALL = 'all';
const room = (sessionId: string) => `session:${sessionId}`;
const SESSION_TYPES = new Set(['action', 'stage', 'submit', 'session', 'message']);

export interface Realtime {
  io: Server;
  close(): Promise<void>;
}

export function attachRealtime(http: HttpServer, game: Game, operator: OperatorKeyCheck): Realtime {
  const io = new Server(http, { serveClient: false, cors: { origin: false } });
  const ops = io.of('/ops');

  ops.use((socket, next) => {
    const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : undefined;
    if (!operator.verify(token)) return next(Object.assign(new Error('UNAUTHORIZED'), { data: { code: 'UNAUTHORIZED', message: '운영자 키가 필요하다.' } }));
    next();
  });

  ops.on('connection', (socket) => {
    socket.join(ALL);
    socket.on('watch', (arg: unknown, ack?: (r: unknown) => void) => {
      const sessionId = typeof arg === 'object' && arg && typeof (arg as { session_id?: unknown }).session_id === 'string' ? (arg as { session_id: string }).session_id : null;
      const exists = sessionId ? !!game.store.get('SELECT 1 AS x FROM sessions WHERE session_id = ?', sessionId) : false;
      if (!sessionId || !exists) {
        ack?.({ ok: false, error: { code: 'SESSION_NOT_FOUND', message: '없는 세션이다.' } });
        return;
      }
      for (const r of socket.rooms) if (r !== socket.id) socket.leave(r);
      socket.join(room(sessionId));
      ack?.({ ok: true, room: room(sessionId) });
    });
    socket.on('unwatch', (_arg: unknown, ack?: (r: unknown) => void) => {
      for (const r of socket.rooms) if (r !== socket.id) socket.leave(r);
      socket.join(ALL);
      ack?.({ ok: true, room: ALL });
    });
  });

  /** 전체 방과(세션이 있으면) 그 세션 방에 보낸다. */
  const send = (name: string, sessionId: string | null | undefined, data: unknown) => {
    const target = sessionId ? ops.to(ALL).to(room(sessionId)) : ops.to(ALL);
    target.emit(name, data);
  };

  // 같은 요청에서 나온 여러 이벤트를 세션 상태 하나로 묶어 보낸다.
  const pending = new Set<string>();
  const sessionUpdate = (sessionId: string) => {
    if (pending.has(sessionId)) return;
    pending.add(sessionId);
    setImmediate(() => {
      pending.delete(sessionId);
      const s = game.store.get<{ state: string; tick: number; stages: string; submissions_used: number }>('SELECT state, tick, stages, submissions_used FROM sessions WHERE session_id = ?', sessionId);
      if (!s) return;
      send('session_update', sessionId, { session_id: sessionId, state: s.state, tick: s.tick, stages: JSON.parse(s.stages), submissions_used: s.submissions_used });
    });
  };

  const onEvent = (ev: LogEvent) => {
    send('event', ev.session_id, ev);
    if (ev.type === 'world_change') send('world_change', ev.session_id, { scope: ev.action, key: ev.target, description: ev.summary, session_id: ev.session_id, at: ev.at });
    if (ev.session_id && SESSION_TYPES.has(ev.type)) sessionUpdate(ev.session_id);
  };
  const onStatus = (s: { agent_id: string; status: string; session_id: string | null }) => send('agent_status', s.session_id, s);
  game.logger.bus.on('event', onEvent);
  game.logger.bus.on('agent_status', onStatus);

  return {
    io,
    /** 연결만 끊는다. HTTP 서버는 부른 쪽이 닫는다(io.close는 HTTP 서버까지 닫으므로 쓰지 않는다). */
    close: async () => {
      game.logger.bus.off('event', onEvent);
      game.logger.bus.off('agent_status', onStatus);
      io.disconnectSockets(true);
      io.engine.close();
    },
  };
}
