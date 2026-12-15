// 화면 F. Content(R-13): 미션 활성·비활성과 제목·설명·제한값 수정, 지역·장소·오브젝트 정의 열람, 전역 세계 상태 보기와 초기화.
import { useState } from 'react';
import { ops } from '../api.ts';
import { useApp } from '../ctx.ts';
import { useLoad } from '../hooks.ts';
import { dateTime } from '../format.ts';
import { AREA_STYLE } from '../art/palette.ts';
import { Badge, ErrorBox, Icon, Modal, Panel } from '../ui/kit.tsx';
import type { GlobalWorld, Mission } from '../types.ts';

function MissionEdit({ m, onClose, onSaved }: { m: Mission; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ title: m.title, description: m.description, actions_max: String(m.limits.actions_max), submissions_max: String(m.limits.submissions_max) });
  const [err, setErr] = useState<unknown>(null);
  const save = async () => {
    setErr(null);
    try {
      const body: Record<string, unknown> = {};
      if (f.title !== m.title) body.title = f.title;
      if (f.description !== m.description) body.description = f.description;
      const limits: Record<string, number> = {};
      if (Number(f.actions_max) !== m.limits.actions_max) limits.actions_max = Number(f.actions_max);
      if (Number(f.submissions_max) !== m.limits.submissions_max) limits.submissions_max = Number(f.submissions_max);
      if (Object.keys(limits).length) body.limits = limits;
      if (Object.keys(body).length) await ops('PATCH', `/missions/${m.id}`, body);
      onSaved();
      onClose();
    } catch (e) { setErr(e); }
  };
  return (
    <Modal title={`${m.id.toUpperCase()} 수정`} onClose={onClose}>
      <label className="field"><span>제목</span><input className="in" value={f.title} maxLength={80} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
      <label className="field"><span>설명</span><textarea className="in" value={f.description} maxLength={1000} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
      <div className="grid cols-2">
        <label className="field"><span>에이전트당 행동 수 (10~1000)</span><input className="in" inputMode="numeric" value={f.actions_max} onChange={(e) => setF({ ...f, actions_max: e.target.value })} /></label>
        <label className="field"><span>세션당 제출 수</span><input className="in" inputMode="numeric" value={f.submissions_max} onChange={(e) => setF({ ...f, submissions_max: e.target.value })} /></label>
      </div>
      <p className="small muted">바꾼 값은 새로 만드는 세션부터 쓰인다.</p>
      <ErrorBox error={err} />
      <button className="btn" onClick={() => void save()}>저장</button>
    </Modal>
  );
}

export function ContentPage() {
  const { content } = useApp();
  const missions = useLoad(() => ops<{ missions: Mission[] }>('GET', '/missions'), []);
  const world = useLoad(() => ops<{ global: GlobalWorld }>('GET', '/world'), []);
  const [edit, setEdit] = useState<Mission | null>(null);
  const [area, setArea] = useState<string>('forest');
  const [reset, setReset] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [err, setErr] = useState<unknown>(null);

  const toggle = async (m: Mission) => {
    setErr(null);
    try { await ops('PATCH', `/missions/${m.id}`, { enabled: !m.enabled }); missions.reload(); } catch (e) { setErr(e); }
  };
  const doReset = async () => {
    setErr(null);
    try { await ops('POST', '/world/reset', { confirm: 'RESET' }); setReset(false); setConfirmText(''); world.reload(); } catch (e) { setErr(e); }
  };
  const g = world.data?.global;
  const locs = content.locations.filter((l) => l.area === area);

  return (
    <div>
      <h1 className="page-title">콘텐츠 <small>미션 설정, 세계 정의, 전역 상태</small></h1>
      <ErrorBox error={err ?? missions.error} />
      <Panel title={<><Icon name="workbench" />미션</>}>
        <table className="t" data-testid="missions-table">
          <thead><tr><th>미션</th><th>구조</th><th>섬</th><th>인원</th><th>행동</th><th>제출</th><th>상태</th><th /></tr></thead>
          <tbody>
            {(missions.data?.missions ?? []).map((m) => (
              <tr key={m.id}>
                <td><b>{m.id.toUpperCase()}</b> {m.title}<div className="small muted">{m.description}</div></td>
                <td className="small">{m.structure}</td>
                <td className="small">{m.areas.map((a) => AREA_STYLE[a as keyof typeof AREA_STYLE]?.label ?? a).join(', ')}</td>
                <td>{m.min_agents}~{m.max_agents}</td>
                <td>{m.limits.actions_max}</td>
                <td>{m.limits.submissions_max}</td>
                <td><Badge value={m.enabled ? 'ON' : 'OFF'} /></td>
                <td className="row"><button className="btn small ghost" onClick={() => setEdit(m)}>수정</button><button className="btn small" onClick={() => void toggle(m)}>{m.enabled ? '끄기' : '켜기'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      <div className="grid cols-2" style={{ marginTop: 14 }}>
        <Panel title={<><Icon name="wayfinder_post" />지역과 오브젝트</>}>
          <div className="tabs">
            {content.areas.map((a) => <button key={a.id} className={`tab ${area === a.id ? 'on' : ''}`} onClick={() => setArea(a.id)}>{a.name}</button>)}
          </div>
          <p className="small muted">{content.areas.find((a) => a.id === area)?.description}</p>
          {locs.map((l) => (
            <div key={l.id} style={{ marginBottom: 10 }}>
              <b>{l.name}</b> <span className="mono small muted">{l.id}</span>
              <div className="small muted">{l.description}</div>
              {content.objects.filter((o) => o.location === l.id).map((o) => (
                <div key={o.id} className="row small" style={{ marginTop: 4 }}>
                  <Icon name={o.id} />
                  <div><b>{o.name}</b> <span className="mono muted">{o.id}</span> · {o.actions.join(', ')}<div className="muted">{o.role}</div></div>
                </div>
              ))}
            </div>
          ))}
          <h3 className="small">통로</h3>
          {content.routes.map((r) => <div key={r.id} className="small">{r.name}: {r.from} ↔ {r.to}{r.requires_flag ? ` (열림 조건 ${r.requires_flag})` : ' (늘 열림)'}</div>)}
        </Panel>

        <Panel title={<><Icon name="bridge_memorial" />전역 세계 상태</>} right={<button className="btn small danger" onClick={() => { setErr(null); setReset(true); }}>초기화</button>}>
          {g && (
            <div data-testid="global-world">
              <div className="small"><b>켜진 플래그</b> {g.flags.length ? g.flags.join(', ') : '없음'}</div>
              <h3 className="small">연대기</h3>
              {g.chronicle.length ? g.chronicle.map((c, i) => <div key={i} className="small">{dateTime(c.at)} · {c.mission_id.toUpperCase()} · {c.note}</div>) : <div className="small muted">없음</div>}
              <h3 className="small">기억되는 것</h3>
              <div className="small">재구성 명판: {g.memorial ? `${g.memorial.names?.join(', ') ?? ''} (${dateTime(g.memorial.at)})` : '없음'}</div>
              <div className="small">별자리 기록: {g.constellations?.length ?? 0}개</div>
              <div className="small">설치된 장치: {(g.devices ?? []).map((d) => `${d.name}@${d.site}`).join(', ') || '없음'}</div>
            </div>
          )}
          <h3 className="small">자원과 조합법</h3>
          <div className="small muted">자원 {content.items.length}종 · 조합법 {content.recipes.length}개 · 단서 유형 {content.clues.length}개 · 콘텐츠 {content.hash.slice(0, 12)}</div>
        </Panel>
      </div>

      {edit && <MissionEdit m={edit} onClose={() => setEdit(null)} onSaved={() => missions.reload()} />}
      {reset && (
        <Modal title="전역 세계 초기화" onClose={() => setReset(false)}>
          <p>켜진 플래그, 연대기, 명판, 별자리·장치 기록을 지운다. 통로는 다시 닫힌다. 미션 기록과 결과물은 남는다. 진행 중인 세션이 있으면 서버가 거부한다.</p>
          <label className="field"><span>확인하려면 RESET을 입력</span><input className="in" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} /></label>
          <ErrorBox error={err} />
          <button className="btn danger" disabled={confirmText !== 'RESET'} onClick={() => void doReset()}>초기화</button>
        </Modal>
      )}
    </div>
  );
}
