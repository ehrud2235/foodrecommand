import { useEffect, useRef } from 'react';
import { startGame } from '../game/startGame.js';
import Hud from './Hud.jsx';

export default function World({ session, onLeave }) {
  const gameRef = useRef(null);
  const overlayRef = useRef(null);
  useEffect(() => startGame(gameRef.current, overlayRef.current, session), [session]);
  return (
    <main className="world">
      <div className="game" ref={gameRef} />
      <div className="overlay" ref={overlayRef} aria-hidden="true" />
      <Hud session={session} onLeave={onLeave} />
    </main>
  );
}
