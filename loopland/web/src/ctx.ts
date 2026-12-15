// 화면들이 함께 쓰는 것: 콘텐츠 정의(지도 좌표 포함), 실시간 연결 상태.
import { createContext, useContext } from 'react';
import type { Socket } from 'socket.io-client';
import type { ContentData } from './types.ts';

export interface AppState {
  content: ContentData;
  socket: Socket | null;
  connected: boolean;
}

export const AppCtx = createContext<AppState | null>(null);
export const useApp = (): AppState => {
  const v = useContext(AppCtx);
  if (!v) throw new Error('AppCtx 없음');
  return v;
};
