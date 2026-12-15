// Phaser 지도를 React 화면에 붙인다. 지도 상태 요약은 data-* 속성으로도 내보낸다(브라우저 테스트가 읽음).
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import Phaser from 'phaser';
import { C } from '../art/palette.ts';
import { WorldScene, type MapAgent, type MapReport, type MapWorld } from './WorldScene.ts';
import type { ContentData } from '../types.ts';

export interface MapHandle {
  highlight(location: string | null, agentId?: string | null): void;
  bubble(agentId: string, text: string): void;
  follow(agentId: string | null): void;
  focusArea(area: string | null): void;
  moveAgent(agentId: string, location: string): void;
}

interface Props { content: ContentData; agents: MapAgent[]; world: MapWorld | null; onObject(id: string): void; onAgent(id: string): void }

export const ObserverMap = forwardRef<MapHandle, Props>(function ObserverMap({ content, agents, world, onObject, onAgent }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<WorldScene | null>(null);
  const cbs = useRef({ onObject, onAgent });
  cbs.current = { onObject, onAgent };
  const [report, setReport] = useState<MapReport | null>(null);

  useEffect(() => {
    const el = host.current!;
    const s = new WorldScene(content, {
      onObject: (id) => cbs.current.onObject(id),
      onAgent: (id) => cbs.current.onAgent(id),
      onReport: (r) => setReport(r),
    });
    scene.current = s;
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: el,
      backgroundColor: C.sky0,
      pixelArt: true,
      banner: false,
      audio: { noAudio: true },
      scale: { mode: Phaser.Scale.RESIZE, width: el.clientWidth || 800, height: el.clientHeight || 500 },
      scene: [s],
    });
    return () => {
      scene.current = null;
      game.destroy(true);
    };
  }, [content]);

  useEffect(() => { scene.current?.setAgents(agents); }, [agents]);
  useEffect(() => { if (world) scene.current?.setWorld(world); }, [world]);

  useImperativeHandle(ref, () => ({
    highlight: (l, a) => scene.current?.highlight(l, a),
    bubble: (a, t) => scene.current?.bubble(a, t),
    follow: (a) => scene.current?.follow(a),
    focusArea: (a) => scene.current?.focusArea(a),
    moveAgent: (a, l) => scene.current?.moveAgent(a, l),
  }), []);

  return (
    <div
      ref={host}
      className="map-host"
      data-testid="map"
      data-islands={report?.islands ?? 0}
      data-routes={report?.routes ?? 0}
      data-lit-routes={(report?.litRoutes ?? []).join(',')}
      data-minimap={report?.minimap ? 'on' : 'off'}
      data-objects={report?.objects ?? 0}
      data-hidden-objects={report?.hiddenObjects ?? 0}
      data-agents={JSON.stringify(report?.agents ?? {})}
      data-highlight={report?.highlight ?? ''}
      data-water={report?.water ?? 'off'}
      data-constellation={report?.constellation ? 'on' : 'off'}
      data-devices={(report?.devices ?? []).join(',')}
      data-zoom={report?.zoom ?? 0}
      style={{ position: 'absolute', inset: 0 }}
    >
      <div style={{ position: 'absolute', right: 10, bottom: 10, width: 220, height: 154, border: `3px solid ${C.light}`, pointerEvents: 'none', zIndex: 2, boxShadow: `0 0 0 3px ${C.ink}` }} aria-hidden />
    </div>
  );
});
