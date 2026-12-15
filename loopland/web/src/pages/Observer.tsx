// 화면 B. World Observer: 가운데 지도, 왼쪽 에이전트 목록, 오른쪽 세션·목표·단계·빛의 위상·오브젝트, 아래 실시간 행동 로그.
// 세션을 고르면 실시간 채널 watch로 그 세션 것만 받는다. 로그 한 줄을 누르면 지도에서 그 장소와 에이전트를 강조한다.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ops } from '../api.ts';
import { useApp } from '../ctx.ts';
import { go } from '../route.ts';
import { ACTION_LABEL, LIGHT_LABEL, STATE_LABEL, time } from '../format.ts';
import { AGENT_COLORS, ROLE_LABEL } from '../art/palette.ts';
import { Badge, Empty, ErrorBox, Icon, Panel, StageList } from '../ui/kit.tsx';
import { ObserverMap, type MapHandle } from '../observer/ObserverMap.tsx';
import type { MapAgent, MapWorld } from '../observer/WorldScene.ts';
import { EventList, type Ev } from './EventList.tsx';
import { RunPanel } from './Runs.tsx';
import type { GlobalWorld, SessionDetail, SessionRow } from '../types.ts';

const OPEN = ['AVAILABLE', 'ACCEPTED', 'IN_PROGRESS', 'SUBMITTED'];
const REFRESH_TYPES = new Set(['action', 'submit', 'stage', 'world_change', 'message', 'session']);

export function Observer({ sessionId }: { sessionId: string | null }) {
  const { content, socket } = useApp();
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [global, setGlobal] = useState<GlobalWorld | null>(null);
  const [events, setEvents] = useState<Ev[]>([]);
  const [older, setOlder] = useState(false);
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [selEvent, setSelEvent] = useState<number | null>(null);
  const [selAgent, setSelAgent] = useState<string | null>(null);
  const [selObject, setSelObject] = useState<string | null>(null);
  const [objEvents, setObjEvents] = useState<Ev[]>([]);
  const [error, setError] = useState<unknown>(null);
  const map = useRef<MapHandle>(null);
  const logBox = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const autoScroll = useRef(false);

  // 세션 목록과 고를 세션: 주소의 것, 없으면 진행 중인 것 중 최근, 없으면 가장 최근
  useEffect(() => {
    ops<{ sessions: SessionRow[] }>('GET', '/sessions').then((r) => {
      setSessions(r.sessions);
      if (!sessionId && r.sessions.length) {
        const pick = r.sessions.find((s) => OPEN.includes(s.state)) ?? r.sessions[0];
        go(`/observer?session=${pick.session_id}`);
      }
    }).catch(setError);
    ops<{ global: GlobalWorld }>('GET', '/world').then((r) => setGlobal(r.global)).catch(setError);
  }, [sessionId]);

  const loadDetail = useCallback(() => {
    if (!sessionId) return;
    ops<SessionDetail>('GET', `/sessions/${sessionId}`).then((d) => { setDetail(d); setError(null); }).catch(setError);
  }, [sessionId]);

  // 세션이 바뀌면 상세, 최근 로그 200줄, 실시간 방
  useEffect(() => {
    setDetail(null); setEvents([]); setSelEvent(null); setSelObject(null); setSelAgent(null); setStatuses({});
    if (!sessionId) return;
    loadDetail();
    ops<{ events: Ev[]; more: boolean }>('GET', `/sessions/${sessionId}/events?limit=200`).then((r) => { setEvents(r.events); setOlder(r.more); }).catch(setError);
  }, [sessionId, loadDetail]);

  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) return;
    refreshTimer.current = setTimeout(() => { refreshTimer.current = null; loadDetail(); }, 250);
  }, [loadDetail]);
  useEffect(() => () => { if (refreshTimer.current) clearTimeout(refreshTimer.current); }, []);

  useEffect(() => {
    if (!socket || !sessionId) return;
    const watch = () => socket.emit('watch', { session_id: sessionId });
    watch();
    const onEvent = (e: Ev) => {
      if (e.session_id !== sessionId) return;
      setEvents((list) => (list.some((x) => x.event_id === e.event_id) ? list : [...list, e]));
      if (e.type === 'action' && e.ok && e.agent_id && typeof e.payload?.location === 'string') map.current?.moveAgent(e.agent_id, e.payload.location);
      if (e.type === 'message' && e.ok && e.agent_id) map.current?.bubble(e.agent_id, String(e.payload?.text || e.summary));
      if (REFRESH_TYPES.has(e.type)) scheduleRefresh();
    };
    const onSession = (u: { session_id: string; state: string; tick: number; stages: SessionDetail['session']['stages']; submissions_used: number }) => {
      if (u.session_id !== sessionId) return;
      setSessions((list) => list.map((x) => (x.session_id === u.session_id ? { ...x, state: u.state } : x)));
      setDetail((d) => (d ? { ...d, session: { ...d.session, state: u.state, tick: u.tick, stages: u.stages, submissions_used: u.submissions_used } } : d));
    };
    const onStatus = (s: { agent_id: string; status: string }) => setStatuses((m) => ({ ...m, [s.agent_id]: s.status }));
    const onWorld = () => { ops<{ global: GlobalWorld }>('GET', '/world').then((r) => setGlobal(r.global)).catch(() => {}); scheduleRefresh(); };
    socket.on('connect', watch);
    socket.on('event', onEvent);
    socket.on('session_update', onSession);
    socket.on('agent_status', onStatus);
    socket.on('world_change', onWorld);
    return () => {
      socket.off('connect', watch);
      socket.off('event', onEvent);
      socket.off('session_update', onSession);
      socket.off('agent_status', onStatus);
      socket.off('world_change', onWorld);
      socket.emit('unwatch');
    };
  }, [socket, sessionId, scheduleRefresh]);

  // 로그는 맨 아래를 보고 있으면 따라 내려간다
  useEffect(() => {
    const el = logBox.current;
    if (el && stick.current && el.scrollTop + el.clientHeight < el.scrollHeight) {
      autoScroll.current = true;
      el.scrollTop = el.scrollHeight;
    }
  }, [events]);

  const loadOlder = async () => {
    if (!sessionId || !events.length) return;
    const r = await ops<{ events: Ev[]; more: boolean }>('GET', `/sessions/${sessionId}/events?limit=200&before=${events[0].event_id}`);
    stick.current = false;
    setEvents((list) => [...r.events, ...list]);
    setOlder(r.more);
  };

  // 오브젝트를 고르면 그 오브젝트와의 상호작용 기록을 불러온다
  useEffect(() => {
    if (!sessionId || !selObject) { setObjEvents([]); return; }
    ops<{ events: Ev[] }>('GET', `/sessions/${sessionId}/events?target=${encodeURIComponent(selObject)}&limit=50`).then((r) => setObjEvents(r.events)).catch(() => setObjEvents([]));
  }, [sessionId, selObject, events.length]);

  const parts = detail?.participants ?? [];
  const colorOf = useCallback((id: string | null) => {
    const i = parts.findIndex((p) => p.agent_id === id);
    return i >= 0 ? AGENT_COLORS[i % AGENT_COLORS.length] : '#a9a3cf';
  }, [parts]);
  const nameOf = useCallback((id: string | null, fb?: string | null) => parts.find((p) => p.agent_id === id)?.agent.name ?? fb ?? (id ?? '서버'), [parts]);

  const mapAgents: MapAgent[] = useMemo(() => parts.map((p, i) => ({
    id: p.agent_id, name: p.agent.name, role: p.role, color: AGENT_COLORS[i % AGENT_COLORS.length], location: p.location_id,
  })), [parts]);
  const mapWorld: MapWorld | null = useMemo(() => (global ? {
    global, objects: detail?.objects ?? {}, session: (detail?.world as Record<string, unknown>) ?? {}, flags: (detail?.world.flags as string[]) ?? [], light: (detail?.world.light_phase as string) ?? null, missionId: detail?.mission.id ?? null,
  } : null), [global, detail]);

  const lastOf = (agentId: string) => [...events].reverse().find((e) => e.agent_id === agentId && (e.type === 'action' || e.type === 'message' || e.type === 'submit'));
  const locName = (id: string) => content.locations.find((l) => l.id === id)?.name ?? id;

  /** 로그 한 줄이 가리키는 장소: 행동 뒤 위치 → 대상이 장소면 그곳 → 대상 오브젝트의 장소 → 에이전트의 지금 위치 */
  const placeOf = (e: Ev): string | null => {
    if (typeof e.payload?.location === 'string') return e.payload.location;
    if (e.target && content.locations.some((l) => l.id === e.target)) return e.target;
    const obj = e.target ? content.objects.find((o) => o.id === e.target) : null;
    if (obj) return obj.location;
    return parts.find((p) => p.agent_id === e.agent_id)?.location_id ?? null;
  };
  const pick = (e: Ev) => {
    setSelEvent(e.event_id);
    map.current?.highlight(placeOf(e), e.agent_id);
    const obj = e.target ? content.objects.find((o) => o.id === e.target) : null;
    if (obj) setSelObject(obj.id);
  };

  const obj = selObject ? content.objects.find((o) => o.id === selObject) : null;
  const objState = selObject ? detail?.objects?.[selObject] : undefined;
  const s = detail?.session;
  const lastEval = detail?.world.last_evaluation;

  return (
    <div className="observer" data-testid="observer">
      <aside className="left">
        <h3 className="small muted" style={{ margin: '4px 0 8px' }}>에이전트 {parts.length}</h3>
        <div data-testid="agent-list">
          {parts.length === 0 && <Empty>세션을 고르면 참가 에이전트가 보인다.</Empty>}
          {parts.map((p, i) => {
            const last = lastOf(p.agent_id);
            return (
              <div key={p.agent_id} className={`agent-card ${selAgent === p.agent_id ? 'on' : ''}`} data-agent={p.agent_id}
                onClick={() => { const next = selAgent === p.agent_id ? null : p.agent_id; setSelAgent(next); map.current?.follow(next); }}>
                <Icon name={`role_${p.role}`} scale={3} color={AGENT_COLORS[i % AGENT_COLORS.length]} />
                <div style={{ minWidth: 0 }}>
                  <div className="name" style={{ color: AGENT_COLORS[i % AGENT_COLORS.length] }}>{p.agent.name}</div>
                  <div className="row small"><Badge value={statuses[p.agent_id] ?? p.agent.status} /><span className="muted">{ROLE_LABEL[p.role] ?? p.role}</span></div>
                  <div className="small" data-testid="agent-location">📍 {locName(p.location_id)}</div>
                  <div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {last ? `${last.ok ? '' : '✗ '}${ACTION_LABEL[last.action ?? ''] ?? last.action}: ${last.summary}` : '아직 행동 없음'}
                  </div>
                  <div className="small muted">행동 {p.actions_used} · 단서 {p.clues.length} · 소지품 {p.inventory.reduce((n, x) => n + x.quantity, 0)}</div>
                </div>
              </div>
            );
          })}
        </div>
        <p className="small muted">카드를 누르면 지도가 그 에이전트를 따라간다. 다시 누르면 멈춘다.</p>
      </aside>

      <div className="map">
        <ObserverMap ref={map} content={content} agents={mapAgents} world={mapWorld} onObject={(id) => setSelObject(id)}
          onAgent={(id) => { setSelAgent(id); map.current?.follow(id); }} />
        <div className="map-tools">
          <button className="btn ghost" onClick={() => map.current?.focusArea(null)}>전체</button>
          {content.areas.map((a) => <button key={a.id} className="btn ghost" onClick={() => map.current?.focusArea(a.id)} data-area={a.id}>{a.name}</button>)}
        </div>
        <div className="map-hint">휠: 확대·축소 · 끌기: 이동 · 미니맵 클릭: 그곳으로</div>
      </div>

      <aside className="right">
        <Panel title="세션">
          <select className="in" style={{ width: '100%' }} value={sessionId ?? ''} onChange={(e) => go(`/observer?session=${e.target.value}`)} data-testid="session-select">
            {!sessionId && <option value="">세션 고르기</option>}
            {sessions.map((x) => <option key={x.session_id} value={x.session_id}>{x.mission_id.toUpperCase()} · {STATE_LABEL[x.state] ?? x.state} · 시드 {x.seed} · {time(x.created_at)}</option>)}
          </select>
          {sessions.length === 0 && <p className="small muted">세션이 없다. 대시보드에서 탐험을 만들어라.</p>}
        </Panel>
        <ErrorBox error={error} />
        {detail && s && (
          <>
            <Panel title={<>{detail.mission.id.toUpperCase()} {detail.mission.title}</>}>
              <div className="row" style={{ marginBottom: 6 }}><Badge value={s.state} /><span className="small muted">제출 {s.submissions_used} · 틱 {s.tick}</span></div>
              <p className="small" style={{ margin: 0 }}>{detail.mission.objective}</p>
              {lastEval && <p className="small" style={{ marginBottom: 0 }}>마지막 제출: {lastEval.passed ? '통과' : '반려'} ({lastEval.criteria.filter((c) => c.result === 'pass').length}/{lastEval.criteria.filter((c) => c.result === 'pass' || c.result === 'fail').length} 항목)</p>}
            </Panel>
            <Panel title="단계"><StageList stages={s.stages} /></Panel>
            <RunPanel sessionId={s.session_id} state={s.state} />
            <Panel title={<><Icon name="sun_prism" />유리숲 빛</>}>
              <div className="row"><b data-testid="light-phase">{LIGHT_LABEL[String(detail.world.light_phase)] ?? String(detail.world.light_phase)}</b><span className="small muted">태양 프리즘을 쓰면 바뀐다</span></div>
            </Panel>
          </>
        )}
        <Panel title={obj ? <><Icon name={obj.id} />{obj.name}</> : '오브젝트'}>
          {!obj ? <p className="small muted" style={{ margin: 0 }}>지도에서 오브젝트를 누르면 상태와 상호작용 기록이 보인다.</p> : (
            <div data-testid="object-panel" data-object={obj.id}>
              <div className="small muted">{locName(obj.location)} · {obj.actions.join(', ')}</div>
              <p className="small">{obj.summary}</p>
              <div className="small"><b>상태</b></div>
              <pre className="mono small pre" style={{ margin: '4px 0' }}>{objState ? JSON.stringify(objState, null, 1) : '(이 세션에 없는 섬)'}</pre>
              <div className="small"><b>상호작용 {objEvents.length}</b></div>
              <div className="feed">
                {objEvents.slice(-12).map((e) => (
                  <div key={e.event_id} className="small" style={{ color: e.ok ? undefined : '#ffb3aa' }}>
                    <span style={{ color: colorOf(e.agent_id) }}>{nameOf(e.agent_id, e.agent_name)}</span> {ACTION_LABEL[e.action ?? ''] ?? e.action}: {e.summary}
                  </div>
                ))}
              </div>
            </div>
          )}
        </Panel>
      </aside>

      <section className="log">
        <div className="log-head">
          <b>실시간 행동 로그</b><span className="small muted">{events.length}줄 · 줄을 누르면 지도에서 강조</span>
          <span style={{ marginLeft: 'auto' }} className="row">
            {older && <button className="btn small ghost" onClick={() => void loadOlder()}>이전 기록 불러오기</button>}
            {sessionId && <a className="btn small ghost" href={`#/archive/${sessionId}`}>전체 기록</a>}
          </span>
        </div>
        <div className="log-body" ref={logBox} data-testid="live-log" onScroll={(e) => {
          // 코드가 내린 스크롤은 무시하고, 사람이 올려 보면 따라 내려가기를 멈춘다
          if (autoScroll.current) { autoScroll.current = false; return; }
          const el = e.currentTarget;
          stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
        }}>
          {events.length === 0 ? <div className="small muted" style={{ padding: 10 }}>아직 기록이 없다. 실행기를 켜면 여기에 행동이 흐른다.</div>
            : <EventList events={events} colorOf={colorOf} nameOf={nameOf} selected={selEvent} onPick={pick} />}
        </div>
      </section>
    </div>
  );
}
