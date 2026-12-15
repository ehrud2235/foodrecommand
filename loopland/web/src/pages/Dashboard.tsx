// 화면 A. Main Dashboard: 수치 4개, 진행 중 탐험, 최근 발견, 미션 카드와 탐험 만들기, 세계 연대기.
import { useState } from 'react';
import { ops } from '../api.ts';
import { useLiveRefresh, useLoad } from '../hooks.ts';
import { go } from '../route.ts';
import { dateTime, KIND_LABEL, STATE_LABEL, time } from '../format.ts';
import { AREA_STYLE, type AreaId } from '../art/palette.ts';
import { Badge, Empty, ErrorBox, Icon, Panel, Progress, Stat } from '../ui/kit.tsx';
import { CreateSession } from './CreateSession.tsx';
import { RunDialog } from './Runs.tsx';
import type { AgentRow, Mission, Participant } from '../types.ts';

interface Overview {
  stats: { active_sessions: number; connected_agents: number; completed_missions: number; discoveries_today: number };
  sessions: { session_id: string; mission_id: string; mission_title: string; seed: number; state: string; stages: { done: number; total: number }; participants: Participant[]; created_at: string; started_at: string | null }[];
  recent: { kind: string; id: string; session_id: string | null; agent_id: string | null; agent_name: string | null; title: string; detail: string; at: string }[];
  missions: Mission[];
  chronicle: { flag: string; mission_id: string; session_id: string; at: string; note: string }[];
}

const MISSION_ICON: Record<string, string> = { m01: 'sluice_gate', m02: 'cargo_crane', m03: 'star_globe', m04: 'bridge_debris', m05: 'lighthouse_lamp' };
const RECENT_ICON: Record<string, string> = { clue: 'harbor_ledger', artifact: 'constellation_plaque', world_change: 'sun_prism' };

export function Dashboard() {
  const ov = useLoad(() => ops<Overview>('GET', '/overview'), []);
  const agents = useLoad(() => ops<{ agents: AgentRow[] }>('GET', '/agents'), []);
  const [create, setCreate] = useState<string | null>(null);
  const [run, setRun] = useState<string | null>(null);
  useLiveRefresh(() => { ov.reload(); agents.reload(); }, 600);

  const start = async (id: string) => { await ops('POST', `/sessions/${id}/start`); ov.reload(); };
  const d = ov.data;
  const busy = new Set((d?.sessions ?? []).flatMap((s) => s.participants.map((p) => p.agent_id)));

  return (
    <div>
      <h1 className="page-title">대시보드 <small>지금 세계에서 일어나는 일</small></h1>
      <ErrorBox error={ov.error} />
      {d && (
        <div className="grid" style={{ gap: 16 }}>
          <div className="grid cols-4" data-testid="stats">
            <Stat label="진행 중인 탐험" value={d.stats.active_sessions} icon="wayfinder_post" />
            <Stat label="접속 중 에이전트" value={d.stats.connected_agents} icon="role_explorer" />
            <Stat label="완료된 미션" value={d.stats.completed_missions} icon="silent_bell" />
            <Stat label="오늘 발견" value={d.stats.discoveries_today} icon="moth_nest" />
          </div>

          <Panel title={<><Icon name="wayfinder_post" />진행 중 탐험</>} right={<button className="btn small" onClick={() => setCreate('')}>탐험 만들기</button>}>
            {d.sessions.length === 0 ? <Empty>진행 중인 탐험이 없다. 아래 미션 카드에서 탐험을 만들어라.</Empty> : (
              <table className="t" data-testid="open-sessions">
                <thead><tr><th>미션</th><th>시드</th><th>참가자</th><th>상태</th><th>단계</th><th>시작</th><th /></tr></thead>
                <tbody>
                  {d.sessions.map((s) => (
                    <tr key={s.session_id}>
                      <td><b>{s.mission_id.toUpperCase()}</b> {s.mission_title}</td>
                      <td className="mono">{s.seed}</td>
                      <td>{s.participants.map((p) => <div key={p.agent_id} className="row small"><Badge value={p.status} />{p.name}</div>)}</td>
                      <td><Badge value={s.state} title={STATE_LABEL[s.state]} /></td>
                      <td><Progress done={s.stages.done} total={s.stages.total} /></td>
                      <td className="small">{time(s.started_at ?? s.created_at)}</td>
                      <td className="row">
                        {s.state === 'AVAILABLE' && <button className="btn small mint" onClick={() => void start(s.session_id)}>시작</button>}
                        <button className="btn small" onClick={() => go(`/observer?session=${s.session_id}`)}>관찰</button>
                        {(s.state === 'ACCEPTED' || s.state === 'IN_PROGRESS') && <button className="btn small ghost" onClick={() => setRun(s.session_id)} data-testid="run-open">실행</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <div className="grid cols-2">
            <Panel title={<><Icon name="moth_nest" />최근 발견</>}>
              {d.recent.length === 0 ? <Empty>아직 발견이 없다.</Empty> : (
                <div className="feed" data-testid="recent">
                  {d.recent.map((r) => (
                    <div key={`${r.kind}-${r.id}`} className="feed-item">
                      <Icon name={RECENT_ICON[r.kind] ?? 'harbor_ledger'} />
                      <div>
                        <div>{r.title}</div>
                        <div className="small muted">{r.kind === 'artifact' ? KIND_LABEL[r.detail] ?? r.detail : r.kind === 'clue' ? `단서 · ${r.detail}` : '세계 변화'}{r.agent_name ? ` · ${r.agent_name}` : ''}</div>
                      </div>
                      <span className="small muted">{time(r.at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
            <Panel title={<><Icon name="bridge_memorial" />세계 연대기</>}>
              {d.chronicle.length === 0 ? <Empty>아직 바뀐 것이 없다. 미션을 통과하면 세계가 바뀐다.</Empty> : (
                <div className="timeline" data-testid="chronicle">
                  {d.chronicle.map((c, i) => (
                    <div key={i}><b>{c.mission_id.toUpperCase()}</b> {c.note}<div className="small muted">{dateTime(c.at)} · {c.flag}</div></div>
                  ))}
                </div>
              )}
            </Panel>
          </div>

          <div className="grid cols-5" data-testid="mission-cards">
            {d.missions.map((m) => {
              const tone = (m.areas[0] ?? 'forest') as AreaId;
              return (
                <Panel key={m.id} tone={tone} className="mission-card">
                  <div className="row" style={{ gap: 10, marginBottom: 6 }}>
                    <Icon name={MISSION_ICON[m.id] ?? 'harbor_ledger'} scale={3} />
                    <div><b>{m.id.toUpperCase()}</b><div className="small muted">{m.structure}</div></div>
                  </div>
                  <div style={{ fontWeight: 700 }}>{m.title}</div>
                  <p className="small muted" style={{ minHeight: 60 }}>{m.description}</p>
                  <div className="small muted">{m.areas.map((a) => AREA_STYLE[a as AreaId]?.label ?? a).join(' · ')} · {m.min_agents}~{m.max_agents}명</div>
                  <div className="row" style={{ marginTop: 8 }}>
                    {m.enabled ? <button className="btn small" onClick={() => setCreate(m.id)}>탐험 만들기</button> : <Badge value="OFF" title="비활성 미션" />}
                  </div>
                </Panel>
              );
            })}
          </div>
        </div>
      )}
      {run && <RunDialog sessionId={run} onClose={() => setRun(null)} onStarted={() => ov.reload()} />}
      {create !== null && d && (
        <CreateSession missions={d.missions} agents={agents.data?.agents ?? []} busyAgents={busy} initial={create || undefined} onClose={() => { setCreate(null); ov.reload(); }} />
      )}
    </div>
  );
}
