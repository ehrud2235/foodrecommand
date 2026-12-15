// 실시간 채널(Socket.IO /ops). 커밋된 변경만 온다. 세션을 고르면 watch로 그 세션 방만 받는다.
import { io, type Socket } from 'socket.io-client';

export interface LiveEvent {
  event_id: number; at: string; session_id: string | null; agent_id: string | null; type: string; action: string | null;
  target: string | null; ok: boolean; code: string | null; summary: string; payload: Record<string, any>; tick: number | null;
}

let socket: Socket | null = null;

export function connectLive(key: string): Socket {
  if (socket) socket.disconnect();
  socket = io('/ops', { auth: { token: key }, transports: ['websocket', 'polling'], reconnectionDelayMax: 5000 });
  return socket;
}

export const live = (): Socket | null => socket;

export function disconnectLive(): void {
  socket?.disconnect();
  socket = null;
}
