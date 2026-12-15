// 대시보드에서 실행기 시작·중지(D-02, D-56). 공급자 키는 서버 환경변수에만 있고 화면에는 오지 않는다.
import { useEffect, useState } from 'react';
import { ops } from '../api.ts';
import { useLoad } from '../hooks.ts';
import { go } from '../route.ts';
import { dateTime, time } from '../format.ts';
import { Badge, Empty, ErrorBox, Modal, Panel } from '../ui/kit.tsx';
import type { Run, RunProvider } from '../types.ts';

interface RunsReply { providers: RunProvider[]; runs: Run[] }

export function RunDialog({ sessionId, onClose, onStarted }: { sessionId: string; onClose: () => void; onStarted?: (r: Run) => void }) {
  const info = useLoad(() => ops<RunsReply>('GET', '/runs'), []);
  const [provider, setProvider] = useState('scripted');
  const [model, setModel] = useState('');
  const [effort, setEffort] = useState('');
  const [maxCalls, setMaxCalls] = useState('60');
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const p = info.data?.providers.find((x) => x.id === provider);
  useEffect(() => { setModel(p?.default_model ?? ''); }, [p?.id, p?.default_model]);
  const llm = provider !== 'scripted';
  const startRun = async () => {
    setErr(null);
    setBusy(true);
    try {
      const body: Record<string, unknown> = { session_id: sessionId, provider };
      if (llm && model) body.model = model;
      if (provider === 'anthropic' && effort) body.effort = effort;
      if (llm) body.max_calls = Number(maxCalls);
      const r = await ops<{ run: Run }>('POST', '/runs', body);
      onStarted?.(r.run);
      onClose();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal title="실행기 시작" onClose={onClose}>
      <ErrorBox error={info.error} />
      <label className="field"><span>공급자</span>
        <select className="in" value={provider} onChange={(e) => setProvider(e.target.value)} data-testid="run-provider">
          {(info.data?.providers ?? []).map((x) => <option key={x.id} value={x.id} disabled={!x.available}>{x.name}{x.available ? '' : ' (서버에 키 없음)'}</option>)}
        </select>
      </label>
      {llm && (
        <div className="grid cols-2">
          <label className="field"><span>모델</span><input className="in" value={model} onChange={(e) => setModel(e.target.value)} placeholder={p?.needs_model ? '모델 이름(필수)' : ''} /></label>
          <label className="field"><span>에이전트당 최대 모델 호출 (1~500)</span><input className="in" inputMode="numeric" value={maxCalls} onChange={(e) => setMaxCalls(e.target.value)} /></label>
          {provider === 'anthropic' && (
            <label className="field"><span>노력(effort)</span>
              <select className="in" value={effort} onChange={(e) => setEffort(e.target.value)}>
                <option value="">기본(medium)</option>{['low', 'medium', 'high', 'xhigh', 'max'].map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
      <p className="small muted">
        세션 참가자마다 실행기 프로세스를 하나씩 띄운다. 실행기에 줄 토큰을 새로 발급하므로 그 에이전트의 이전 토큰은 더 이상 쓸 수 없다.
        {llm && ' LLM 공급자는 호출마다 비용이 든다. 키는 서버 환경변수에서만 쓰고 화면에는 오지 않는다.'}
      </p>
      <ErrorBox error={err} />
      <button className="btn" disabled={busy || !p?.available} onClick={() => void startRun()}>실행</button>
    </Modal>
  );
}

function AgentLines({ r }: { r: Run }) {
  return (
    <>
      {r.agents.map((a) => (
        <div key={a.agent_id} className="small" style={{ marginTop: 4 }}>
          <b>{a.name ?? a.agent_id}</b> <span className="muted">{a.status}{a.exit_code !== null ? ` (종료 ${a.exit_code})` : ''}</span>
          {a.result?.llm && <span className="muted"> · 모델 호출 {a.result.llm.calls}, 토큰 {a.result.llm.input_tokens + a.result.llm.output_tokens}, 잘못된 답 {a.result.llm.invalid_replies}</span>}
          {a.log.length > 0 && <div className="mono pre muted" style={{ maxHeight: 64, overflow: 'auto' }}>{a.log.slice(-4).join('\n')}</div>}
        </div>
      ))}
    </>
  );
}

/** 세계 관찰(화면 B) 오른쪽: 이 세션의 실행기. */
export function RunPanel({ sessionId, state }: { sessionId: string; state: string }) {
  const runs = useLoad(() => ops<RunsReply>('GET', `/runs?session=${sessionId}`), [sessionId]);
  const [dialog, setDialog] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const last = runs.data?.runs[0];
  const running = last?.status === 'RUNNING';
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => runs.reload(), 1500);
    return () => clearInterval(t);
  }, [running, runs.reload]);
  const stop = async () => {
    setErr(null);
    try { await ops('DELETE', `/runs/${last!.run_id}`); runs.reload(); } catch (e) { setErr(e); }
  };
  const canRun = (state === 'ACCEPTED' || state === 'IN_PROGRESS') && !running;
  return (
    <Panel title="실행기" right={canRun ? <button className="btn small mint" onClick={() => setDialog(true)} data-testid="run-open">실행</button> : running ? <button className="btn small danger" onClick={() => void stop()}>중지</button> : undefined}>
      <div data-testid="run-panel" data-status={last?.status ?? ''}>
        {!last ? <p className="small muted" style={{ margin: 0 }}>이 세션에서 띄운 실행기가 없다. 명령줄로 띄운 실행기는 여기 나오지 않는다.</p> : (
          <>
            <div className="row"><Badge value={last.status} /><span className="small">{last.provider}{last.settings.model ? ` · ${last.settings.model}` : ''} · {time(last.started_at)}</span></div>
            <AgentLines r={last} />
          </>
        )}
        <ErrorBox error={err ?? runs.error} />
      </div>
      {dialog && <RunDialog sessionId={sessionId} onClose={() => setDialog(false)} onStarted={() => runs.reload()} />}
    </Panel>
  );
}

/** 에이전트 화면(C) 아래: 최근 실행 기록. */
export function RunsTable() {
  const runs = useLoad(() => ops<RunsReply>('GET', '/runs'), []);
  const list = runs.data?.runs ?? [];
  const anyRunning = list.some((r) => r.status === 'RUNNING');
  useEffect(() => {
    if (!anyRunning) return;
    const t = setInterval(() => runs.reload(), 2000);
    return () => clearInterval(t);
  }, [anyRunning, runs.reload]);
  const provs = runs.data?.providers ?? [];
  return (
    <Panel title="실행기 기록" right={<span className="small muted">공급자: {provs.map((p) => `${p.name} ${p.available ? '사용 가능' : '키 없음'}`).join(' · ')}</span>}>
      <ErrorBox error={runs.error} />
      {list.length === 0 ? <Empty>대시보드에서 띄운 실행기가 아직 없다. 세계 관찰 화면의 "실행"으로 띄운다.</Empty> : (
        <table className="t" data-testid="runs-table">
          <thead><tr><th>시작</th><th>세션</th><th>공급자</th><th>상태</th><th>에이전트</th><th /></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.run_id}>
                <td className="small">{dateTime(r.started_at)}</td>
                <td className="mono small">{r.session_id}</td>
                <td className="small">{r.provider}{r.settings.model ? ` · ${r.settings.model}` : ''}</td>
                <td><Badge value={r.status} /></td>
                <td className="small">{r.agents.map((a) => `${a.name ?? a.agent_id} ${a.status}`).join(', ')}</td>
                <td><button className="btn small ghost" onClick={() => go(`/observer?session=${r.session_id}`)}>관찰</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
