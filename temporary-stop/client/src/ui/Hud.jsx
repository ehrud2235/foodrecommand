// 마을 위에 겹치는 조작 화면: 정보, 표현, 상황·꾸미기, 사람들(차단·신고), 나가기
import { useCallback, useEffect, useRef, useState } from 'react';
import { EMOTES, CHEERS, REPORT_REASONS, LIMITS, ST, statusLabel } from '../../../shared/constants.js';
import { iconDataUrl } from '../game/art.js';
import { digitOf } from '../game/keys.js';
import Avatar from './Avatar.jsx';
import { AvatarEditor, StatusPicker } from './Maker.jsx';

const ICON = Object.fromEntries(EMOTES.map((e) => [e.id, iconDataUrl(e.id, 2)]));

function useToasts() {
  const [toasts, setToasts] = useState([]);
  const seq = useRef(0);
  const push = useCallback((text, level = 'info') => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-2), { id, text, level }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600);
  }, []);
  return [toasts, push];
}

export default function Hud({ session, onLeave }) {
  const S = session;
  const [people, setPeople] = useState(() => [...S.players.values()]);
  const [stats, setStats] = useState(S.stats);
  const [panel, setPanel] = useState(null);
  const [selected, setSelected] = useState(null);
  const [reportFor, setReportFor] = useState(null);
  const [cheers, setCheers] = useState(false);
  const [cool, setCool] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [online, setOnline] = useState(true);
  const [self, setSelf] = useState(S.self);
  const [help, setHelp] = useState(() => localStorage.getItem('ts.help') !== 'off');
  const [toasts, toast] = useToasts();
  const dialogTimer = useRef(0);

  useEffect(() => {
    const offs = [
      S.on('people', () => setPeople([...S.players.values()])),
      S.on('stats', (st) => setStats({ ...st })),
      S.on('notice', (n) => toast(n.text, n.level)),
      S.on('ui:dialog', (d) => {
        setDialog(d);
        clearTimeout(dialogTimer.current);
        dialogTimer.current = setTimeout(() => setDialog(null), 6000);
      }),
      S.on('ui:select', (id) => { setSelected(id); setPanel('people'); }),
      S.on('connection', setOnline),
      S.on('joined', () => { setSelf({ ...S.self }); setOnline(true); }),
      S.on('selfChanged', () => setSelf({ ...S.self })),
    ];
    return () => { offs.forEach((o) => o()); clearTimeout(dialogTimer.current); };
  }, [S, toast]);

  const send = useCallback(async (kind, id) => {
    if (cool) return;
    setCool(true);
    setTimeout(() => setCool(false), LIMITS.emoteCooldownMs);
    const r = await S.emote(kind, id);
    if (r.ok) S.emit('ui:emoteSelf', { kind, emote: id });
    else toast(r.text, 'warn');
    if (kind === 'cheer') setCheers(false);
  }, [S, cool, toast]);

  // 숫자 1~8: 표현, Esc: 창 닫기
  useEffect(() => {
    const onKey = (e) => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target instanceof HTMLInputElement && e.target.type !== 'radio' && e.target.type !== 'checkbox') return;
      const n = digitOf(e);
      if (n >= 1 && n <= EMOTES.length) { send('emote', EMOTES[n - 1].id); }
      if (e.key === 'Escape') { setPanel(null); setCheers(false); setReportFor(null); setDialog(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [send]);

  const toggle = (p) => { setPanel(panel === p ? null : p); setCheers(false); setReportFor(null); };
  const blur = (e) => e.currentTarget.blur();

  return (
    <div className="hud">
      <header className="hud-top">
        <div className="top-left">
          <div className="place panel slim">
            <strong>{S.room || '정거장'}</strong>
            <span>지금 {stats.online}명이 머물고 있어요</span>
            <span className="muted">오늘 들른 사람 {stats.visitors} · 함께 단 등불 {stats.lanterns}</span>
          </div>
          {help && (
            <div className="help panel slim">
              <span><kbd>WASD</kbd>·<kbd>방향키</kbd> 걷기</span>
              <span><kbd>E</kbd> 앉기·사용</span>
              <span><kbd>1</kbd>~<kbd>8</kbd> 표현</span>
              <span>사람을 누르면 차단·신고</span>
              <button className="x" onClick={() => { setHelp(false); localStorage.setItem('ts.help', 'off'); }} aria-label="도움말 닫기">×</button>
            </div>
          )}
        </div>
        <nav className="menu" onMouseUp={blur}>
          <button className={'btn' + (panel === 'status' ? ' on' : '')} onClick={() => toggle('status')}>상황</button>
          <button className={'btn' + (panel === 'look' ? ' on' : '')} onClick={() => toggle('look')}>꾸미기</button>
          <button className={'btn' + (panel === 'people' ? ' on' : '')} onClick={() => toggle('people')}>사람들 {people.length}</button>
          <button className={'btn' + (panel === 'leave' ? ' on' : '')} onClick={() => toggle('leave')}>나가기</button>
        </nav>
      </header>

      {toasts.length > 0 && (
        <div className="toasts" role="status" aria-live="polite">
          {toasts.map((t) => <div key={t.id} className={'toast ' + t.level}>{t.text}</div>)}
        </div>
      )}

      {panel === 'status' && self && (
        <section className="side panel" aria-label="오늘 내 상황">
          <h3>오늘 내 상황</h3>
          <StatusPicker value={self.status} name="hud-status" onChange={async (status) => {
            const r = await S.change({ status });
            toast(r.ok ? (status === 'none' ? '상황 표시를 숨겼어요.' : `'${statusLabel(status)}'로 바꿨어요.`) : r.text, r.ok ? 'info' : 'warn');
          }} />
          <p className="note">다른 사람의 상황을 보고 평가하거나 묻지 않는 곳이에요.</p>
        </section>
      )}

      {panel === 'look' && self && <LookPanel session={S} self={self} toast={toast} />}

      {panel === 'people' && (
        <section className="side panel people" aria-label="지금 이 정거장에 있는 사람들">
          <h3>지금 이 정거장에 {people.length + 1}명</h3>
          {people.length === 0 && <p className="note">지금은 나 혼자예요. 조용히 쉬어 가도 좋아요.</p>}
          <ul>
            {people.map((p) => (
              <li key={p.id} className={selected === p.id ? 'sel' : ''}>
                <Avatar appearance={p.appearance} scale={2} />
                <div className="who">
                  <strong>{p.alias}</strong>
                  <span className="muted">{p.status && p.status !== 'none' ? statusLabel(p.status) : '상황 표시 안 함'}</span>
                </div>
                <div className="acts">
                  <button className="btn small" onClick={async () => {
                    const r = await S.block(p.id);
                    toast(r.ok ? `${p.alias}님을 차단했어요. 이제 내 화면에 보이지 않아요.` : r.text, r.ok ? 'info' : 'warn');
                  }}>차단</button>
                  <button className="btn small" onClick={() => setReportFor(p)}>신고</button>
                </div>
              </li>
            ))}
          </ul>
          <p className="note">차단하면 그 사람의 모습과 표현이 내 화면에서 사라져요. 상대에게는 알리지 않아요.</p>
          <button className="btn ghost small" onClick={async () => {
            const r = await S.clearBlocks();
            toast(r.ok ? (r.restored?.length ? `${r.restored.length}명이 다시 보여요.` : '차단을 모두 풀었어요.') : r.text);
          }}>차단 모두 풀기</button>
        </section>
      )}

      {reportFor && <ReportDialog target={reportFor} onClose={() => setReportFor(null)} onSend={async (reason, alsoBlock) => {
        const r = await S.report(reportFor.id, reason, alsoBlock);
        toast(r.ok ? '신고가 접수됐어요. 알려 줘서 고마워요.' : r.text, r.ok ? 'info' : 'warn');
        if (r.ok) setReportFor(null);
      }} />}

      {panel === 'leave' && (
        <section className="side panel" aria-label="나가기">
          <h3>정거장을 떠날까요?</h3>
          <p>오늘 여기까지 온 것도 충분해요.</p>
          <div className="row">
            <button className="btn ghost" onClick={() => setPanel(null)}>조금 더 있을래요</button>
            <button className="btn primary" onClick={onLeave}>떠나기</button>
          </div>
        </section>
      )}

      {dialog && (
        <button className="dialog panel" onClick={() => setDialog(null)}>
          <strong>{dialog.title}</strong>
          <span>{dialog.text}</span>
        </button>
      )}

      <footer className="hud-bottom">
        <div className="emotes panel slim" onMouseUp={blur}>
          {EMOTES.map((e, i) => (
            <button key={e.id} className="emote" disabled={cool} onClick={() => send('emote', e.id)} title={`${e.label} (${i + 1})`} aria-label={e.label}>
              <img src={ICON[e.id]} alt="" width="36" height="38" />
              <kbd>{i + 1}</kbd>
            </button>
          ))}
          <div className="cheer-wrap">
            <button className={'btn' + (cheers ? ' on' : '')} onClick={() => setCheers(!cheers)} aria-expanded={cheers}>응원 한마디</button>
            {cheers && (
              <div className="cheer-list panel">
                {CHEERS.map((c) => <button key={c.id} className="cheer-opt" disabled={cool} onClick={() => send('cheer', c.id)}>{c.text}</button>)}
              </div>
            )}
          </div>
        </div>
      </footer>

      {!online && (
        <div className="offline" role="alert">
          <div className="panel center">연결이 잠깐 끊겼어요. 다시 잇는 중이에요…</div>
        </div>
      )}
      {S.state === ST.LEAVING && <div className="offline"><div className="panel center">정거장을 나서는 중…</div></div>}
    </div>
  );
}

function LookPanel({ session, self, toast }) {
  const [look, setLook] = useState(self.appearance);
  return (
    <section className="side panel wide" aria-label="꾸미기">
      <h3>모습 바꾸기</h3>
      <div className="look-row">
        <Avatar appearance={look} scale={4} />
        <AvatarEditor value={look} onChange={setLook} />
      </div>
      <button className="btn primary" onClick={async () => {
        const r = await session.change({ appearance: look });
        toast(r.ok ? '새 모습으로 바꿨어요.' : r.text, r.ok ? 'info' : 'warn');
      }}>이 모습으로 바꾸기</button>
    </section>
  );
}

function ReportDialog({ target, onClose, onSend }) {
  const [reason, setReason] = useState(REPORT_REASONS[0].id);
  const [alsoBlock, setAlsoBlock] = useState(true);
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={`${target.alias}님 신고`}>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); onSend(reason, alsoBlock); }}>
        <h3>{target.alias}님을 신고할까요?</h3>
        <div className="status-list">
          {REPORT_REASONS.map((r) => (
            <label key={r.id} className={'status-opt' + (reason === r.id ? ' on' : '')}>
              <input type="radio" name="reason" checked={reason === r.id} onChange={() => setReason(r.id)} />
              <span>{r.label}</span>
            </label>
          ))}
        </div>
        <label className="check"><input type="checkbox" checked={alsoBlock} onChange={(e) => setAlsoBlock(e.target.checked)} /> 이 사람 차단도 같이 하기</label>
        <p className="note">신고는 익명으로 처리돼요. 여러 사람이 알려 오면 그 사람의 표현이 잠시 멈춰요.</p>
        <div className="row">
          <button type="button" className="btn ghost" onClick={onClose}>그만두기</button>
          <button type="submit" className="btn primary">신고하기</button>
        </div>
      </form>
    </div>
  );
}
