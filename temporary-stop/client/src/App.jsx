// 화면 흐름: 첫 화면 → 아바타·상황 고르기 → 마을 → 떠난 뒤 인사
import { useEffect, useMemo, useState } from 'react';
import { Session } from './session.js';
import Landing from './ui/Landing.jsx';
import Maker from './ui/Maker.jsx';
import World from './ui/World.jsx';
import { Farewell, Ended } from './ui/Screens.jsx';

export default function App() {
  const session = useMemo(() => new Session(), []);
  const [screen, setScreen] = useState('landing');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ended, setEnded] = useState(null);

  useEffect(() => {
    const off = session.on('ended', (why) => { setEnded(why); setScreen('ended'); });
    window.__stop = session; // 브라우저 테스트용 손잡이
    return () => { off(); session.close(); };
  }, [session]);

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try { await fn(); } catch (e) { setError(e.message || '잠시 문제가 생겼어요.'); } finally { setBusy(false); }
  };

  const toMaker = () => run(async () => { await session.open(); setScreen('maker'); });
  const join = (look) => run(async () => {
    if (!session.socket?.connected) await session.open();
    const r = await session.join(look);
    if (!r.ok) throw new Error(r.text);
    setScreen('world');
  });
  const leave = async () => { await session.leave(); setScreen('farewell'); };

  if (screen === 'landing') return <Landing onEnter={toMaker} busy={busy} error={error} />;
  if (screen === 'maker') return <Maker initial={session.look} onDone={join} busy={busy} error={error} />;
  if (screen === 'world') return <World session={session} onLeave={leave} />;
  if (screen === 'farewell') return <Farewell busy={busy} error={error} onAgain={() => join(session.look)} onChange={() => setScreen('maker')} />;
  return <Ended why={ended} busy={busy} error={error} onAgain={() => join(session.look)} />;
}
