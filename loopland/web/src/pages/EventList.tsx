// 행동 로그 줄 목록(관찰 화면 아래, 미션 기록 상세). 성공·거부 표시, 에이전트별 색. 본문은 글자로만 넣는다.
import { ACTION_LABEL, time } from '../format.ts';
import type { LiveEvent } from '../live.ts';

export type Ev = LiveEvent & { agent_name?: string | null };

export function EventList({ events, colorOf, nameOf, selected, onPick }: {
  events: Ev[]; colorOf: (agentId: string | null) => string; nameOf: (agentId: string | null, fallback?: string | null) => string;
  selected?: number | null; onPick?: (e: Ev) => void;
}) {
  return (
    <>
      {events.map((e) => {
        const kind = e.type === 'action' || e.type === 'message' || e.type === 'submit' ? (ACTION_LABEL[e.action ?? ''] ?? e.action ?? e.type) : e.type === 'world_change' ? '세계 변화' : e.type === 'stage' ? '단계' : e.type === 'session' ? '세션' : e.type === 'agent' ? '상태' : e.type;
        return (
          <div key={e.event_id} className={`log-line ${e.ok ? '' : 'bad'} ${e.type === 'agent' || e.type === 'session' ? 'sys' : ''} ${selected === e.event_id ? 'sel' : ''}`} onClick={() => onPick?.(e)}
            data-event={e.event_id} data-type={e.type} data-agent={e.agent_id ?? ''} title={e.code ? `${e.code}` : undefined}>
            <span className="muted mono">{time(e.at)}</span>
            <span className="who" style={{ color: colorOf(e.agent_id) }}>{nameOf(e.agent_id, e.agent_name)}</span>
            <span>{e.ok ? '✓' : '✗'} {kind}</span>
            <span className="what">{e.target ? <b>{e.target} </b> : null}{e.summary}{!e.ok && e.code ? <span className="muted"> ({e.code})</span> : null}</span>
          </div>
        );
      })}
    </>
  );
}
