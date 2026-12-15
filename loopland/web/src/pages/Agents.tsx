// 화면 C. Agent Management: 표, 등록(토큰은 한 번만 보임), 토큰 재발급(이전 토큰 즉시 무효), 비활성화.
import { useState } from 'react';
import { ops } from '../api.ts';
import { useLiveRefresh, useLoad } from '../hooks.ts';
import { dateTime, time, ACTION_LABEL } from '../format.ts';
import { ROLE_COLOR, ROLE_LABEL } from '../art/palette.ts';
import { Badge, Empty, ErrorBox, Icon, Modal, Panel } from '../ui/kit.tsx';
import type { AgentRow, SessionRow } from '../types.ts';
import { RunsTable } from './Runs.tsx';

function TokenView({ name, token, onClose }: { name: string; token: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Modal title={`${name} 토큰`} onClose={onClose}>
      <p className="notice">토큰은 지금 한 번만 보인다. 서버에는 해시만 남아 다시 볼 수 없다. 실행기의 LOOPLAND_AGENT_TOKEN에 넣어라.</p>
      <div className="token mono" data-testid="token">{token}</div>
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn" onClick={() => { void navigator.clipboard?.writeText(token).then(() => setCopied(true)); }}>{copied ? '복사됨' : '복사'}</button>
        <button className="btn ghost" onClick={onClose}>적어 뒀다, 닫기</button>
      </div>
    </Modal>
  );
}

export function Agents() {
  const agents = useLoad(() => ops<{ agents: AgentRow[] }>('GET', '/agents'), []);
  const sessions = useLoad(() => ops<{ sessions: SessionRow[] }>('GET', '/sessions'), []);
  useLiveRefresh(() => { agents.reload(); sessions.reload(); }, 600);
  const [reg, setReg] = useState(false);
  const [form, setForm] = useState({ display_name: '', provider: '', capability: '' });
  const [token, setToken] = useState<{ name: string; token: string } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [confirm, setConfirm] = useState<{ kind: 'rotate' | 'disable'; agent: AgentRow } | null>(null);

  // 에이전트가 들어 있는 세션(진행 중이면 그것, 아니면 가장 최근)
  const sessionOf = (id: string) => (sessions.data?.sessions ?? []).find((s) => s.participants?.some((p) => p.agent_id === id && p.active));

  const register = async () => {
    setErr(null);
    try {
      const body = { display_name: form.display_name.trim(), ...(form.provider.trim() ? { provider: form.provider.trim() } : {}), ...(form.capability.trim() ? { capability: form.capability.trim() } : {}) };
      const r = await ops<{ agent: AgentRow; token: string }>('POST', '/agents', body);
      setReg(false);
      setForm({ display_name: '', provider: '', capability: '' });
      setToken({ name: r.agent.display_name, token: r.token });
      agents.reload();
    } catch (e) { setErr(e); }
  };

  const act = async () => {
    if (!confirm) return;
    setErr(null);
    try {
      if (confirm.kind === 'rotate') {
        const r = await ops<{ agent: AgentRow; token: string }>('POST', `/agents/${confirm.agent.agent_id}/rotate-token`);
        setToken({ name: r.agent.display_name, token: r.token });
      } else {
        await ops('POST', `/agents/${confirm.agent.agent_id}/disable`);
      }
      setConfirm(null);
      agents.reload();
    } catch (e) { setErr(e); }
  };

  const list = agents.data?.agents ?? [];
  return (
    <div>
      <h1 className="page-title">에이전트 <small>등록, 토큰, 연결 상태</small></h1>
      <ErrorBox error={agents.error} />
      <Panel title={<><Icon name="role_analyst" color={ROLE_COLOR.analyst} />에이전트 {list.length}명</>} right={<button className="btn small" onClick={() => { setErr(null); setReg(true); }}>에이전트 등록</button>}>
        {list.length === 0 ? <Empty>등록된 에이전트가 없다.</Empty> : (
          <table className="t" data-testid="agents-table">
            <thead><tr><th>이름</th><th>식별자</th><th>공급자</th><th>능력 메모</th><th>상태</th><th>참여 미션 · 역할</th><th>최근 행동</th><th>연속 거부</th><th /></tr></thead>
            <tbody>
              {list.map((a) => {
                const s = sessionOf(a.agent_id);
                const p = s?.participants?.find((x) => x.agent_id === a.agent_id);
                return (
                  <tr key={a.agent_id} style={{ opacity: a.enabled ? 1 : 0.5 }}>
                    <td><div className="row"><Icon name={`role_${p?.role ?? 'explorer'}`} color={ROLE_COLOR[p?.role ?? 'explorer']} /><b>{a.display_name}</b></div></td>
                    <td className="mono">{a.agent_id}</td>
                    <td>{a.provider}</td>
                    <td className="small">{a.capability || <span className="muted">-</span>}</td>
                    <td>{a.enabled ? <Badge value={a.status} /> : <Badge value="OFF" title="비활성" />}</td>
                    <td className="small">{s ? <><a href={`#/observer?session=${s.session_id}`}>{s.mission_id.toUpperCase()}</a> · {ROLE_LABEL[p?.role ?? ''] ?? '-'} <span className="muted">({s.state})</span></> : <span className="muted">-</span>}</td>
                    <td className="small">{a.last_action ? `${ACTION_LABEL[a.last_action] ?? a.last_action} · ${time(a.last_active_at)}` : <span className="muted">-</span>}</td>
                    <td>{a.consecutive_rejects > 0 ? <span style={{ color: '#e05a4f' }}>{a.consecutive_rejects}</span> : 0}</td>
                    <td className="row">
                      <button className="btn small ghost" disabled={!a.enabled} onClick={() => setConfirm({ kind: 'rotate', agent: a })}>토큰 재발급</button>
                      <button className="btn small danger" disabled={!a.enabled} onClick={() => setConfirm({ kind: 'disable', agent: a })}>비활성화</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p className="small muted" style={{ marginTop: 8 }}>서버는 토큰의 해시만 저장한다. 등록 시각: 가장 오래된 에이전트 {list[0] ? dateTime(list[0].created_at) : '-'}</p>
      </Panel>

      <RunsTable />

      {reg && (
        <Modal title="에이전트 등록" onClose={() => setReg(false)}>
          <label className="field"><span>이름 (다른 에이전트와 겹치지 않게)</span>
            <input className="in" value={form.display_name} maxLength={40} onChange={(e) => setForm({ ...form, display_name: e.target.value })} autoFocus />
          </label>
          <label className="field"><span>공급자 표시 (예: scripted, anthropic, openai)</span>
            <input className="in" value={form.provider} maxLength={40} onChange={(e) => setForm({ ...form, provider: e.target.value })} />
          </label>
          <label className="field"><span>능력 메모</span>
            <input className="in" value={form.capability} maxLength={200} onChange={(e) => setForm({ ...form, capability: e.target.value })} />
          </label>
          <ErrorBox error={err} />
          <button className="btn" style={{ marginTop: 8 }} disabled={!form.display_name.trim()} onClick={() => void register()}>등록하고 토큰 받기</button>
        </Modal>
      )}
      {confirm && (
        <Modal title={confirm.kind === 'rotate' ? '토큰 재발급' : '에이전트 비활성화'} onClose={() => setConfirm(null)}>
          <p>{confirm.kind === 'rotate'
            ? `${confirm.agent.display_name}의 새 토큰을 만든다. 지금 쓰는 토큰은 바로 쓸 수 없게 된다.`
            : `${confirm.agent.display_name}을(를) 비활성화한다. 이 에이전트의 요청은 모두 거부된다.`}</p>
          <ErrorBox error={err} />
          <div className="row"><button className={`btn ${confirm.kind === 'disable' ? 'danger' : ''}`} onClick={() => void act()}>확인</button><button className="btn ghost" onClick={() => setConfirm(null)}>취소</button></div>
        </Modal>
      )}
      {token && <TokenView name={token.name} token={token.token} onClose={() => setToken(null)} />}
    </div>
  );
}
