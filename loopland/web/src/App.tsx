// 대시보드 틀: 위쪽 서버 상태, 왼쪽 메뉴, 가운데 화면(A~F). 운영자 키가 없으면 로그인 화면.
import { useCallback, useEffect, useState } from 'react';
import { ops, getKey, setKey, onUnauthorized, ApiError } from './api.ts';
import { connectLive, disconnectLive } from './live.ts';
import { AppCtx, type AppState } from './ctx.ts';
import { useRoute } from './route.ts';
import { Icon, PixelText, ErrorBox } from './ui/kit.tsx';
import { Login } from './pages/Login.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { Observer } from './pages/Observer.tsx';
import { Agents } from './pages/Agents.tsx';
import { Archive } from './pages/Archive.tsx';
import { Gallery } from './pages/Gallery.tsx';
import { ContentPage } from './pages/Content.tsx';
import type { ContentData } from './types.ts';

const MENU = [
  { path: '', label: '대시보드', icon: 'lighthouse_lamp' },
  { path: 'observer', label: '세계 관찰', icon: 'great_telescope' },
  { path: 'agents', label: '에이전트', icon: 'role_explorer' },
  { path: 'archive', label: '미션 기록', icon: 'record_cabinet' },
  { path: 'gallery', label: '발견 갤러리', icon: 'constellation_plaque' },
  { path: 'content', label: '콘텐츠', icon: 'workbench' },
];

export function App() {
  const [key, setKeyState] = useState<string | null>(getKey());
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<unknown>(null);
  const route = useRoute();

  const logout = useCallback(() => {
    setKey(null);
    disconnectLive();
    setState(null);
    setKeyState(null);
  }, []);

  useEffect(() => onUnauthorized(logout), [logout]);

  useEffect(() => {
    if (!key) return;
    let alive = true;
    ops<ContentData>('GET', '/content')
      .then((content) => {
        if (!alive) return;
        const socket = connectLive(key);
        setState({ content, socket, connected: socket.connected });
        const up = () => setState((s) => (s ? { ...s, connected: socket.connected } : s));
        socket.on('connect', up);
        socket.on('disconnect', up);
        socket.on('connect_error', up);
      })
      .catch((e) => { if (alive) setError(e); });
    return () => { alive = false; };
  }, [key]);

  if (!key) return <Login onKey={(k) => { setKey(k); setKeyState(k); setError(null); }} />;
  if (error) {
    return (
      <div className="login"><div className="panel"><h2>서버에 연결하지 못했다</h2><ErrorBox error={error} />
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn" onClick={() => { setError(null); setKeyState(getKey()); window.location.reload(); }}>다시 시도</button>
          <button className="btn ghost" onClick={logout}>다른 키로 들어가기</button>
        </div></div></div>
    );
  }
  if (!state) return <div className="login"><div className="panel">불러오는 중…</div></div>;

  const page = route.path[0] ?? '';
  return (
    <AppCtx.Provider value={state}>
      <div className="shell">
        <header className="topbar">
          <div className="brand"><Icon name="star_globe" scale={2} /><PixelText text="LOOPLAND" size={3} color="#ffe48a" /><span className="muted small">운영자 관찰실</span></div>
          <div className="spacer" />
          <span className="row small" data-testid="live-status">
            <span className="badge"><PixelText text={state.connected ? 'LIVE' : 'OFFLINE'} size={1.5} color={state.connected ? '#7fd47a' : '#e05a4f'} /></span>
            <span className="muted">콘텐츠 {state.content.hash.slice(0, 8)}</span>
          </span>
          <button className="btn ghost small" onClick={logout}>나가기</button>
        </header>
        <nav className="sidebar">
          {MENU.map((m) => (
            <a key={m.path} className={`nav ${page === m.path ? 'on' : ''}`} href={`#/${m.path}`}>
              <Icon name={m.icon} scale={2} />{m.label}
            </a>
          ))}
        </nav>
        <main className={`main ${page === 'observer' ? 'full' : ''}`}>
          {page === '' && <Dashboard />}
          {page === 'observer' && <Observer sessionId={route.query.get('session')} />}
          {page === 'agents' && <Agents />}
          {page === 'archive' && <Archive sessionId={route.path[1] ?? null} />}
          {page === 'gallery' && <Gallery />}
          {page === 'content' && <ContentPage />}
        </main>
      </div>
    </AppCtx.Provider>
  );
}

export { ApiError };
