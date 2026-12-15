// 결과물 카드(화면 D·E 공용). 유형별 그림: 별자리 격자, 크레인 설치 순서, 장치 부품·성능, 사건 시간표, 물길 복구 보고.
import { Fragment, useEffect, useRef, useState } from 'react';
import { ops } from '../api.ts';
import { useApp } from '../ctx.ts';
import { dateTime, KIND_LABEL } from '../format.ts';
import { C } from '../art/palette.ts';
import { Badge, ErrorBox, Icon, Panel } from '../ui/kit.tsx';
import type { Artifact } from '../types.ts';

/** 16×16 하늘 격자에 별을 찍고 가까운 순서로 잇는다. */
export function StarGrid({ stars, size = 160 }: { stars: [number, number][]; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const n = 16;
    const cell = Math.floor(size / n);
    c.width = c.height = cell * n;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = C.navyDark;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = C.navy;
    for (let i = 0; i <= n; i++) { ctx.fillRect(i * cell, 0, 1, c.height); ctx.fillRect(0, i * cell, c.width, 1); }
    // 선: 정렬한 순서로(모양을 읽기 쉽게)
    const pts = [...stars].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    ctx.strokeStyle = C.lavender;
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach(([x, y], i) => { const px = x * cell + cell / 2; const py = y * cell + cell / 2; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
    ctx.stroke();
    for (const [x, y] of pts) {
      ctx.fillStyle = C.glow;
      ctx.fillRect(x * cell + 2, y * cell + 2, cell - 4, cell - 4);
      ctx.fillStyle = C.light;
      ctx.fillRect(x * cell + cell / 2 - 1, y * cell, 2, cell);
      ctx.fillRect(x * cell, y * cell + cell / 2 - 1, cell, 2);
    }
  }, [stars, size]);
  return <canvas ref={ref} className="pixel" aria-label={`별 ${stars.length}개`} />;
}

const PART: Record<string, { label: string; icon: string }> = { power: { label: '동력부', icon: 'furnace' }, motion: { label: '구동부', icon: 'ferry_winch' }, control: { label: '제어부', icon: 'harbor_clock' } };
const CAUSE: Record<string, string> = { root_knot: '뿌리 매듭', shard_pile: '유리 조각 더미', mirror_misaligned: '어긋난 거울' };
const PROP: Record<string, string> = { light: '빛', pump: '펌프', pull: '견인', seal: '밀봉', power: '동력', power_need: '동력 소비', weight: '무게', frame: '뼈대' };

function Body({ a }: { a: Artifact }) {
  const { content } = useApp();
  const c = a.content ?? {};
  const ans = c.answer ?? {};
  /** 콘텐츠 문장에 있는 이름(예: event_gust, cause_mast_strike). 없으면 식별자 그대로. */
  const text = (k: string) => content.objects.find((o) => o.texts?.[k])?.texts?.[k];
  const EVENT = (e: string) => text(`event_${e}`) ?? e;
  const objName = (id: string) => content.objects.find((o) => o.id === id)?.name ?? id;
  const itemName = (id: string) => content.items.find((i) => i.id === id)?.name ?? id;
  if (a.kind === 'device') {
    return (
      <div className="grid" style={{ gap: 8 }}>
        <div className="row"><Icon name="device" scale={3} /><div><b>{c.name}</b><div className="small muted">{c.site ? `설치: ${objName(c.site)}` : '미설치'}</div></div></div>
        <div className="small"><b>부품</b> {(c.components ?? []).map((p: { item: string; quantity: number }) => `${itemName(p.item)}×${p.quantity}`).join(', ')}</div>
        <div className="kv">{Object.entries(c.stats ?? {}).map(([k, v]) => <Fragment key={k}><b>{PROP[k] ?? k}</b><span>{String(v)}</span></Fragment>)}</div>
        {c.design && <div className="small pre"><b>목적</b> {c.design.purpose}<br /><b>원리</b> {c.design.principle}</div>}
        {!c.design && c.purpose && <div className="small pre"><b>목적</b> {c.purpose}<br /><b>원리</b> {c.principle}</div>}
      </div>
    );
  }
  if (a.kind === 'reconstruction') {
    return (
      <div>
        <div className="timeline">{(c.timeline ?? []).map((t: { event: string; time: string }, i: number) => <div key={i}><b className="mono">{t.time}</b> {EVENT(t.event)}</div>)}</div>
        <div className="small" style={{ marginTop: 6 }}><b>원인</b> {text(`cause_${c.cause}`) ?? c.cause}</div>
      </div>
    );
  }
  if (a.mission_id === 'm03' && Array.isArray(ans.stars)) {
    return <div className="row" style={{ alignItems: 'flex-start' }}><StarGrid stars={ans.stars} size={144} /><div className="small">별 {ans.stars.length}개<br />제외한 기록: {ans.excluded_year}년</div></div>;
  }
  if (a.mission_id === 'm02' && Array.isArray(ans.install_order)) {
    return (
      <div>
        <div className="order">{ans.install_order.map((p: string, i: number) => (
          <div key={p} className="row" style={{ gap: 6 }}>{i > 0 && <span>→</span>}<div className="step"><Icon name={PART[p]?.icon ?? 'workbench'} /><span>{i + 1}. {PART[p]?.label ?? p}</span></div></div>
        ))}</div>
        {ans.report && <p className="small pre">{ans.report}</p>}
      </div>
    );
  }
  if (a.mission_id === 'm01') {
    return <div className="small pre"><div className="row"><Icon name="sluice_gate" /><b>원인: {CAUSE[ans.cause] ?? objName(ans.cause)}</b></div>{ans.fix_summary}</div>;
  }
  return <pre className="small pre mono">{JSON.stringify(c, null, 1).slice(0, 600)}</pre>;
}

export function ArtifactCard({ a, onSaved }: { a: Artifact; onSaved?: (a: Artifact) => void }) {
  const [note, setNote] = useState(a.operator_note);
  const [err, setErr] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { setNote(a.operator_note); }, [a.operator_note]);
  const save = async () => {
    setErr(null);
    try {
      const r = await ops<{ artifact: Artifact }>('PATCH', `/gallery/${a.artifact_id}`, { operator_note: note });
      setSaved(true);
      onSaved?.(r.artifact);
    } catch (e) { setErr(e); }
  };
  const tone = a.mission_id === 'm03' ? 'observatory' : a.mission_id === 'm01' ? 'forest' : 'harbor';
  const title = a.kind === 'expedition_record' && a.mission_id === 'm01' ? '물길 복구 보고' : a.kind === 'expedition_record' && a.mission_id === 'm02' ? '복원한 크레인' : a.kind === 'expedition_record' && a.mission_id === 'm03' ? '찾아낸 별자리' : KIND_LABEL[a.kind] ?? a.kind;
  return (
    <Panel tone={tone} className="artifact-card">
      <div className="row" style={{ marginBottom: 6 }}>
        <b>{title}</b>
        <span style={{ marginLeft: 'auto' }}>{a.passed === null ? <Badge value="N/A" title="평가 전" /> : <Badge value={a.passed ? 'PASS' : 'FAIL'} />}</span>
      </div>
      <div className="small muted" style={{ marginBottom: 8 }}>{a.title}</div>
      <Body a={a} />
      <div className="small muted" style={{ marginTop: 8 }}>
        {a.creators.map((x) => x.name ?? x.agent_id).join(', ')} · {a.mission_id.toUpperCase()} 시드 {a.seed} · {dateTime(a.created_at)}
        {' · '}<a href={`#/archive/${a.session_id}`}>세션 기록</a>
      </div>
      <label className="field" style={{ marginTop: 8 }}><span>운영자 메모</span>
        <textarea className="in" value={note} maxLength={1000} onChange={(e) => { setNote(e.target.value); setSaved(false); }} />
      </label>
      <div className="row"><button className="btn small" disabled={note === a.operator_note} onClick={() => void save()}>메모 저장</button>{saved && <span className="small muted">저장됨</span>}</div>
      <ErrorBox error={err} />
    </Panel>
  );
}
