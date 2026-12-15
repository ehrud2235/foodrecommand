// 화면 공통 부품. 에이전트가 쓴 텍스트는 React가 글자로만 넣는다(dangerouslySetInnerHTML을 쓰지 않는다, D-35).
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { spriteCanvas } from '../art/draw.ts';
import { pixelPath } from './pixelfont.ts';

export function PixelText({ text, size = 2, color = 'currentColor', title }: { text: string; size?: number; color?: string; title?: string }) {
  const { d, width } = pixelPath(text);
  return (
    <svg className="pixel" width={Math.max(1, width) * size} height={7 * size} viewBox={`0 0 ${Math.max(1, width)} 7`} role="img" aria-label={title ?? text} shapeRendering="crispEdges">
      <path d={d} fill={color} />
    </svg>
  );
}

/** 픽셀 스프라이트 아이콘(오브젝트 id, 'device', 'role_<역할>'). */
export function Icon({ name, scale = 2, color, title }: { name: string; scale?: number; color?: string; title?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const src = spriteCanvas(name, scale, color);
    el.width = src.width;
    el.height = src.height;
    const ctx = el.getContext('2d')!;
    ctx.clearRect(0, 0, el.width, el.height);
    ctx.drawImage(src, 0, 0);
  }, [name, scale, color]);
  return <canvas ref={ref} className="pixel" title={title} aria-label={title ?? name} role="img" />;
}

const BADGE: Record<string, string> = {
  DISCONNECTED: '#5d6475', CONNECTING: '#a7b4f0', IDLE: '#c3cbe0', EXPLORING: '#4cc2a6', COLLABORATING: '#b88cff', COMPLETED: '#7fd47a', ERROR: '#e05a4f',
  AVAILABLE: '#c3cbe0', ACCEPTED: '#a7b4f0', IN_PROGRESS: '#4cc2a6', SUBMITTED: '#d9a441', ABORTED: '#e05a4f',
  OK: '#7fd47a', NO: '#e05a4f', DONE: '#7fd47a', NOW: '#ffe48a', LOCKED: '#5d6475', PASS: '#7fd47a', FAIL: '#e05a4f', INFO: '#a7b4f0', 'N/A': '#5d6475', ON: '#7fd47a', OFF: '#5d6475',
  RUNNING: '#ffe48a', FINISHED: '#7fd47a', FAILED: '#e05a4f', STOPPED: '#5d6475', INTERRUPTED: '#d9a441',
};

/** 상태 배지(픽셀 글꼴). */
export function Badge({ value, title }: { value: string; title?: string }) {
  const color = BADGE[value] ?? '#c3cbe0';
  return (
    <span className="badge" title={title ?? value} style={{ borderColor: '#120e24', boxShadow: `inset 0 -3px 0 ${color}55` }}>
      <PixelText text={value.replace(/_/g, ' ')} size={1.5} color={color} />
    </span>
  );
}

export function Panel({ title, tone, children, right, className = '' }: { title?: ReactNode; tone?: 'forest' | 'harbor' | 'observatory'; children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <section className={`panel ${tone ?? ''} ${className}`}>
      {title !== undefined && <h2>{title}{right && <span style={{ marginLeft: 'auto' }}>{right}</span>}</h2>}
      {children}
    </section>
  );
}

export function Stat({ label, value, icon }: { label: string; value: number | string; icon: string }) {
  return (
    <div className="panel stat">
      <Icon name={icon} scale={3} />
      <div>
        <div className="value"><PixelText text={String(value)} size={4} color="#ffe48a" /></div>
        <div className="label">{label}</div>
      </div>
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  // body에 붙인다: .panel의 clip-path 안에서 열리면 대화상자가 그 패널 크기로 잘린다.
  return createPortal(
    <div className="backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="panel modal" role="dialog" aria-label={title}>
        <h2>{title}<button className="btn ghost small" style={{ marginLeft: 'auto' }} onClick={onClose}>닫기</button></h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const e = error as { message?: string; hint?: string; code?: string };
  return (
    <div className="error-box" role="alert">
      <b>{e.code ? `${e.code}: ` : ''}</b>{e.message ?? String(error)}
      {e.hint && <div className="small muted">{e.hint}</div>}
    </div>
  );
}

export function StageList({ stages }: { stages: { id: string; title: string; status: string }[] }) {
  return (
    <div className="stages" data-testid="stages">
      {stages.map((s, i) => (
        <div key={s.id} className={`stage ${s.status}`} data-stage={s.id} data-status={s.status}>
          <span className="dot" />
          <span>{i + 1}. {s.title}</span>
          <Badge value={s.status === 'done' ? 'DONE' : s.status === 'active' ? 'NOW' : 'LOCKED'} title={s.status} />
        </div>
      ))}
    </div>
  );
}

export function Progress({ done, total }: { done: number; total: number }) {
  return (
    <div className="row" style={{ gap: 6 }}>
      <div className="bar" style={{ width: 80 }}><i style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
      <span className="small">{done}/{total}</span>
    </div>
  );
}
