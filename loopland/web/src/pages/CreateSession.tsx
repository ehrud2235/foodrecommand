// "탐험 만들기": 미션, 시드(무작위 또는 지정), 참가 에이전트와 역할 → 생성하고 바로 시작한다.
import { useMemo, useState } from 'react';
import { ops } from '../api.ts';
import { go } from '../route.ts';
import { ROLE_LABEL } from '../art/palette.ts';
import { ErrorBox, Modal } from '../ui/kit.tsx';
import type { AgentRow, Mission } from '../types.ts';

export function CreateSession({ missions, agents, busyAgents, initial, onClose }: { missions: Mission[]; agents: AgentRow[]; busyAgents: Set<string>; initial?: string; onClose: () => void }) {
  const enabled = missions.filter((m) => m.enabled);
  const [missionId, setMissionId] = useState(initial ?? enabled[0]?.id ?? '');
  const mission = enabled.find((m) => m.id === missionId);
  const [count, setCount] = useState(Math.max(1, mission?.min_agents ?? 1));
  const [seedMode, setSeedMode] = useState<'random' | 'fixed'>('random');
  const [seed, setSeed] = useState('1');
  const free = agents.filter((a) => a.enabled && !busyAgents.has(a.agent_id));
  const [picks, setPicks] = useState<{ agent_id: string; role: string }[]>([]);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const n = Math.min(Math.max(count, mission?.min_agents ?? 1), mission?.max_agents ?? 3);
  const rows = useMemo(() => Array.from({ length: n }, (_, i) => picks[i] ?? { agent_id: '', role: '' }), [n, picks]);
  const setRow = (i: number, v: Partial<{ agent_id: string; role: string }>) => setPicks(rows.map((r, j) => (j === i ? { ...r, ...v } : r)));
  const chosen = rows.map((r) => r.agent_id).filter(Boolean);
  const valid = mission && chosen.length === n && new Set(chosen).size === n && (seedMode === 'random' || /^\d{1,9}$/.test(seed));

  const submit = async () => {
    if (!mission) return;
    setBusy(true);
    setErr(null);
    try {
      const body = {
        mission_id: mission.id,
        ...(seedMode === 'fixed' ? { seed: Number(seed) } : {}),
        participants: rows.map((r) => ({ agent_id: r.agent_id, ...(r.role ? { role: r.role } : {}) })),
      };
      const created = await ops<{ session: { session_id: string } }>('POST', '/sessions', body);
      await ops('POST', `/sessions/${created.session.session_id}/start`);
      onClose();
      go(`/observer?session=${created.session.session_id}`);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="탐험 만들기" onClose={onClose}>
      <label className="field"><span>미션</span>
        <select className="in" value={missionId} onChange={(e) => { setMissionId(e.target.value); setPicks([]); }}>
          {enabled.map((m) => <option key={m.id} value={m.id}>{m.id.toUpperCase()} · {m.title}</option>)}
        </select>
      </label>
      {mission && <p className="small muted">{mission.structure} · 참가 {mission.min_agents}~{mission.max_agents}명 · 행동 {mission.limits.actions_max}회 · 제출 {mission.limits.submissions_max}회</p>}
      <div className="grid cols-2">
        <label className="field"><span>참가 인원</span>
          <select className="in" value={n} onChange={(e) => setCount(Number(e.target.value))}>
            {Array.from({ length: (mission?.max_agents ?? 3) - (mission?.min_agents ?? 1) + 1 }, (_, i) => (mission?.min_agents ?? 1) + i).map((x) => <option key={x} value={x}>{x}명</option>)}
          </select>
        </label>
        <label className="field"><span>시드 (같은 시드 = 같은 조건)</span>
          <div className="row">
            <select className="in" value={seedMode} onChange={(e) => setSeedMode(e.target.value as 'random' | 'fixed')}>
              <option value="random">무작위</option><option value="fixed">지정</option>
            </select>
            {seedMode === 'fixed' && <input className="in" style={{ width: 110 }} value={seed} onChange={(e) => setSeed(e.target.value)} inputMode="numeric" />}
          </div>
        </label>
      </div>
      {rows.map((r, i) => (
        <div key={i} className="grid cols-2">
          <label className="field"><span>자리 {i + 1} 에이전트</span>
            <select className="in" value={r.agent_id} onChange={(e) => setRow(i, { agent_id: e.target.value })} data-testid={`slot-${i + 1}`}>
              <option value="">고르기</option>
              {free.map((a) => <option key={a.agent_id} value={a.agent_id} disabled={chosen.includes(a.agent_id) && r.agent_id !== a.agent_id}>{a.display_name} ({a.provider})</option>)}
            </select>
          </label>
          <label className="field"><span>역할 (비우면 미션 설정)</span>
            <select className="in" value={r.role} onChange={(e) => setRow(i, { role: e.target.value })}>
              <option value="">자동</option>
              {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </div>
      ))}
      {free.length < n && <p className="notice small">쉬고 있는 에이전트가 {free.length}명뿐이다. 에이전트 화면에서 등록하라.</p>}
      <ErrorBox error={err} />
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn" disabled={!valid || busy} onClick={() => void submit()}>만들고 시작</button>
        <span className="small muted">시작하면 참가 에이전트에게 미션이 전달된다. 실행기는 따로 켠다(README).</span>
      </div>
    </Modal>
  );
}
