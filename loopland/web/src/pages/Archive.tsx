// 화면 D. Mission Archive: 끝난 세션 목록 → 상세(참가자, 주요 발견, 평가 항목, 결과물, 9-5 지표, 행동 로그와 필터).
import { useEffect, useState } from 'react';
import { ops } from '../api.ts';
import { useLoad } from '../hooks.ts';
import { go } from '../route.ts';
import { ACTION_LABEL, dateTime, pct, STATE_LABEL } from '../format.ts';
import { AGENT_COLORS, ROLE_LABEL } from '../art/palette.ts';
import { Badge, Empty, ErrorBox, Icon, Panel, Progress, StageList } from '../ui/kit.tsx';
import { ArtifactCard } from './ArtifactCard.tsx';
import { EventList, type Ev } from './EventList.tsx';
import type { Participant, SessionDetail } from '../types.ts';

interface ArchiveRow { session_id: string; mission_id: string; mission_title: string; seed: number; state: string; abort_reason: string | null; started_at: string | null; ended_at: string | null; participants: Participant[]; stages: { done: number; total: number }; submissions_used: number; passed: boolean | null; actions: number; rejected: number; artifacts: number }

export function Archive({ sessionId }: { sessionId: string | null }) {
  if (sessionId) return <ArchiveDetail sessionId={sessionId} />;
  return <ArchiveList />;
}

function ArchiveList() {
  const a = useLoad(() => ops<{ sessions: ArchiveRow[] }>('GET', '/archive'), []);
  const rows = a.data?.sessions ?? [];
  return (
    <div>
      <h1 className="page-title">미션 기록 <small>끝난 탐험(완료·중단)</small></h1>
      <ErrorBox error={a.error} />
      <Panel title={<><Icon name="record_cabinet" />기록 {rows.length}건</>}>
        {a.data && rows.length === 0 ? <Empty>끝난 탐험이 아직 없다.</Empty> : (
          <table className="t" data-testid="archive-table">
            <thead><tr><th>미션</th><th>시드</th><th>참가자</th><th>결과</th><th>단계</th><th>행동</th><th>거부</th><th>결과물</th><th>끝난 시각</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.session_id} className="click" onClick={() => go(`/archive/${r.session_id}`)}>
                  <td><b>{r.mission_id.toUpperCase()}</b> {r.mission_title}</td>
                  <td className="mono">{r.seed}</td>
                  <td className="small">{r.participants.map((p) => p.name).join(', ')}</td>
                  <td><Badge value={r.state} />{r.abort_reason && <div className="small muted">{r.abort_reason}</div>}</td>
                  <td><Progress done={r.stages.done} total={r.stages.total} /></td>
                  <td>{r.actions}</td>
                  <td>{r.rejected}</td>
                  <td>{r.artifacts}</td>
                  <td className="small">{dateTime(r.ended_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}

interface Metrics {
  completed: boolean; participants: number;
  requests: { total: number; rejected: number; reject_rate: number | null };
  actions: { accepted: number; kinds_used: number; kinds_available: number; distribution: Record<string, number> };
  exploration: { locations: number; visited: number; unvisited_ratio: number | null; unvisited: string[] };
  sharing: { messages: number; clues_shared: number; per_agent: number | null };
  collaboration: { multi_agent: boolean; completed: boolean };
  artifacts: { total: number; passed: number; validity: number | null };
  agents: { agent_id: string; name: string; provider: string; role: string; accepted_actions: number; kinds_used: number; rejected: number; reject_rate: number | null; messages: number; locations_visited: number }[];
}

const PAGE = 300;

function ArchiveDetail({ sessionId }: { sessionId: string }) {
  const d = useLoad(() => ops<SessionDetail>('GET', `/sessions/${sessionId}`), [sessionId]);
  const m = useLoad(() => ops<{ sessions: Metrics[] }>('GET', `/metrics?session=${sessionId}`), [sessionId]);
  const [filter, setFilter] = useState({ agent: '', action: '', ok: '' });
  const [events, setEvents] = useState<Ev[]>([]);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  const q = (extra: string) => {
    const p = new URLSearchParams();
    if (filter.agent) p.set('agent', filter.agent);
    if (filter.action) p.set('action', filter.action);
    if (filter.ok) p.set('ok', filter.ok);
    p.set('limit', String(PAGE));
    return `/sessions/${sessionId}/events?${p.toString()}${extra}`;
  };
  useEffect(() => {
    setErr(null);
    ops<{ events: Ev[]; more: boolean }>('GET', q('&after=0')).then((r) => { setEvents(r.events); setMore(r.more); }).catch(setErr);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, filter.agent, filter.action, filter.ok]);
  const loadMore = async () => {
    const last = events[events.length - 1]?.event_id ?? 0;
    try {
      const r = await ops<{ events: Ev[]; more: boolean }>('GET', q(`&after=${last}`));
      setEvents([...events, ...r.events]);
      setMore(r.more);
    } catch (e) { setErr(e); }
  };

  const s = d.data;
  const met = m.data?.sessions[0];
  const color = (id: string | null) => {
    const i = s?.participants.findIndex((p) => p.agent_id === id) ?? -1;
    return i >= 0 ? AGENT_COLORS[i % AGENT_COLORS.length] : '#a9a3cf';
  };
  const name = (id: string | null, fb?: string | null) => s?.participants.find((p) => p.agent_id === id)?.agent.name ?? fb ?? (id ? id : '서버');
  const evalCrit = s?.world.last_evaluation?.criteria ?? [];

  return (
    <div>
      <h1 className="page-title"><a href="#/archive">미션 기록</a> / {s ? `${s.mission.id.toUpperCase()} ${s.mission.title}` : sessionId}</h1>
      <ErrorBox error={d.error} />
      {s && (
        <div className="grid" style={{ gap: 14 }}>
          <div className="grid cols-3">
            <Panel title="세션">
              <div className="kv">
                <b>상태</b><span><Badge value={s.session.state} /> {STATE_LABEL[s.session.state]}</span>
                <b>시드</b><span className="mono">{s.session.seed}</span>
                <b>시작</b><span>{dateTime(s.session.started_at)}</span>
                <b>끝</b><span>{dateTime(s.session.ended_at)}</span>
                <b>제출</b><span>{s.session.submissions_used}회</span>
                {s.session.abort_reason && <><b>중단 이유</b><span>{s.session.abort_reason}</span></>}
              </div>
              <p className="small muted">{s.mission.objective}</p>
              <a className="btn small ghost" href={`#/observer?session=${s.session.session_id}`}>지도에서 보기</a>
            </Panel>
            <Panel title="참여 에이전트">
              {s.participants.map((p, i) => (
                <div key={p.agent_id} className="row" style={{ marginBottom: 6 }}>
                  <Icon name={`role_${p.role}`} color={AGENT_COLORS[i % AGENT_COLORS.length]} />
                  <div><b style={{ color: AGENT_COLORS[i % AGENT_COLORS.length] }}>{p.agent.name}</b><div className="small muted">자리 {p.slot} · {ROLE_LABEL[p.role] ?? p.role} · 행동 {p.actions_used}</div></div>
                </div>
              ))}
            </Panel>
            <Panel title="단계"><StageList stages={s.session.stages} /></Panel>
          </div>

          <div className="grid cols-2">
            <Panel title="평가 항목">
              {evalCrit.length === 0 ? <Empty>제출 기록이 없다.</Empty> : (
                <table className="t" data-testid="criteria">
                  <tbody>{evalCrit.map((c) => (
                    <tr key={c.id}><td style={{ width: 70 }}><Badge value={c.result.toUpperCase()} /></td><td><b>{c.label}</b>{c.note && <div className="small muted">{c.note}</div>}</td></tr>
                  ))}</tbody>
                </table>
              )}
            </Panel>
            <Panel title="관찰 지표 (설계 9-5)">
              {met ? (
                <div className="kv" data-testid="metrics">
                  <b>미션 완료</b><span>{met.completed ? '예' : '아니오'}{met.collaboration.multi_agent ? ` · 협력(${met.participants}명) ${met.collaboration.completed ? '완료' : '미완료'}` : ''}</span>
                  <b>행동 종류</b><span>{met.actions.kinds_used} / {met.actions.kinds_available} ({Object.entries(met.actions.distribution).map(([k, v]) => `${ACTION_LABEL[k] ?? k} ${v}`).join(', ') || '-'})</span>
                  <b>안 가 본 장소</b><span>{pct(met.exploration.unvisited_ratio)} ({met.exploration.locations - met.exploration.visited}/{met.exploration.locations})</span>
                  <b>정보 공유</b><span>메시지 {met.sharing.messages} · 단서 {met.sharing.clues_shared}</span>
                  <b>잘못된 요청</b><span>{pct(met.requests.reject_rate)} ({met.requests.rejected}/{met.requests.total})</span>
                  <b>결과물 유효</b><span>{met.artifacts.passed}/{met.artifacts.total}</span>
                </div>
              ) : <ErrorBox error={m.error} />}
            </Panel>
          </div>

          <Panel title={`주요 발견 (단서 최초 발견 ${s.discoveries.length})`}>
            {s.discoveries.length === 0 ? <Empty>발견한 단서가 없다.</Empty> : (
              <table className="t"><tbody>{s.discoveries.map((x) => (
                <tr key={x.id}><td className="small muted">{dateTime(x.at)}</td><td style={{ color: color(x.agent_id) }}>{x.agent_name}</td><td>{x.title}</td><td className="mono small">{x.type}{x.source ? ` · ${x.source}` : ''}</td></tr>
              ))}</tbody></table>
            )}
          </Panel>

          {s.artifacts.length > 0 && <div className="cards">{s.artifacts.map((a) => <ArtifactCard key={a.artifact_id} a={a} onSaved={() => d.reload()} />)}</div>}

          <Panel title="행동 로그 전체" right={<span className="small muted">{events.length}줄</span>}>
            <div className="row" style={{ marginBottom: 8 }}>
              <select className="in" value={filter.agent} onChange={(e) => setFilter({ ...filter, agent: e.target.value })} aria-label="에이전트 필터">
                <option value="">모든 에이전트</option>
                {s.participants.map((p) => <option key={p.agent_id} value={p.agent_id}>{p.agent.name}</option>)}
              </select>
              <select className="in" value={filter.action} onChange={(e) => setFilter({ ...filter, action: e.target.value })} aria-label="행동 필터">
                <option value="">모든 행동</option>
                {['MOVE', 'INSPECT', 'COLLECT', 'COMBINE', 'CREATE', 'USE', 'PROPOSE', 'MESSAGE', 'SUBMIT'].map((a) => <option key={a} value={a}>{ACTION_LABEL[a]}</option>)}
              </select>
              <select className="in" value={filter.ok} onChange={(e) => setFilter({ ...filter, ok: e.target.value })} aria-label="성공 필터">
                <option value="">성공·거부</option><option value="true">성공만</option><option value="false">거부만</option>
              </select>
            </div>
            <ErrorBox error={err} />
            <div className="log-body" data-testid="archive-log" style={{ maxHeight: 480 }}>
              {events.length === 0 ? <Empty>조건에 맞는 기록이 없다.</Empty> : <EventList events={events} colorOf={color} nameOf={name} />}
            </div>
            {more && <button className="btn small ghost" style={{ marginTop: 8 }} onClick={() => void loadMore()}>더 불러오기</button>}
          </Panel>
          {met && met.agents.length > 1 && (
            <Panel title="에이전트별">
              <table className="t"><thead><tr><th>에이전트</th><th>공급자</th><th>행동</th><th>행동 종류</th><th>방문 장소</th><th>메시지</th><th>거부</th></tr></thead>
                <tbody>{met.agents.map((a) => <tr key={a.agent_id}><td style={{ color: color(a.agent_id) }}>{a.name}</td><td>{a.provider}</td><td>{a.accepted_actions}</td><td>{a.kinds_used}</td><td>{a.locations_visited}</td><td>{a.messages}</td><td>{a.rejected} ({pct(a.reject_rate)})</td></tr>)}</tbody>
              </table>
            </Panel>
          )}
        </div>
      )}
    </div>
  );
}
