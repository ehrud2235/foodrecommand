// 데이터 불러오기와 실시간 갱신 도우미.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from './ctx.ts';

/** 불러오기 + 다시 불러오기. 에러는 화면에 보여 준다. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]): { data: T | null; error: unknown; reload: () => void; setData: (t: T) => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const seq = useRef(0);
  const reload = useCallback(() => {
    const n = ++seq.current;
    load().then((d) => { if (n === seq.current) { setData(d); setError(null); } }).catch((e) => { if (n === seq.current) setError(e); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload, setData };
}

/** 실시간 채널에 무엇이든 오면(이벤트·상태·세계 변화) 잠깐 모았다가 fn을 부른다. */
export function useLiveRefresh(fn: () => void, delayMs = 400): void {
  const { socket } = useApp();
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!socket) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const kick = () => {
      if (t) return;
      t = setTimeout(() => { t = null; ref.current(); }, delayMs);
    };
    const names = ['event', 'agent_status', 'session_update', 'world_change'];
    for (const n of names) socket.on(n, kick);
    socket.on('connect', kick);
    return () => {
      for (const n of names) socket.off(n, kick);
      socket.off('connect', kick);
      if (t) clearTimeout(t);
    };
  }, [socket, delayMs]);
}
