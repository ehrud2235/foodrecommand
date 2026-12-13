import { useState } from 'react';
import { APPEARANCE, DEFAULT_APPEARANCE, STATUSES, isAppearance } from '../../../shared/constants.js';
import Avatar from './Avatar.jsx';

const DIRS = ['down', 'left', 'up', 'right'];
const rnd = (n) => Math.floor(Math.random() * n);

export function AvatarEditor({ value, onChange }) {
  const set = (k, v) => onChange({ ...value, [k]: v });
  const row = (k, label, kind) => (
    <fieldset className="opt" key={k}>
      <legend>{label}</legend>
      <div className="opt-list">
        {APPEARANCE[k].map((v, i) => kind === 'color'
          ? <button key={i} type="button" className={'swatch' + (value[k] === i ? ' on' : '')} style={{ background: v }} onClick={() => set(k, i)} aria-label={`${label} ${i + 1}`} aria-pressed={value[k] === i} />
          : <button key={i} type="button" className={'chip' + (value[k] === i ? ' on' : '')} onClick={() => set(k, i)} aria-pressed={value[k] === i}>{v}</button>)}
      </div>
    </fieldset>
  );
  return (
    <div className="editor">
      {row('hairStyle', '머리 모양')}
      {row('hair', '머리 색', 'color')}
      {row('skin', '피부', 'color')}
      {row('top', '옷', 'color')}
      {row('acc', '소품')}
      <button type="button" className="btn ghost" onClick={() => onChange(Object.fromEntries(Object.entries(APPEARANCE).map(([k, v]) => [k, rnd(v.length)])))}>아무렇게나 골라 줘</button>
    </div>
  );
}

export function StatusPicker({ value, onChange, name = 'status' }) {
  return (
    <div className="status-list" role="radiogroup" aria-label="오늘 내 상황">
      {STATUSES.map((s) => (
        <label key={s.id} className={'status-opt' + (value === s.id ? ' on' : '')}>
          <input type="radio" name={name} value={s.id} checked={value === s.id} onChange={() => onChange(s.id)} />
          <span>{s.label}</span>
        </label>
      ))}
    </div>
  );
}

export default function Maker({ initial, onDone, busy, error }) {
  const [look, setLook] = useState(isAppearance(initial?.appearance) ? initial.appearance : { ...DEFAULT_APPEARANCE, hairStyle: rnd(5), hair: rnd(6), top: rnd(8) });
  const [status, setStatus] = useState(initial?.status || 'none');
  const [dir, setDir] = useState(0);

  return (
    <main className="screen maker">
      <form className="maker-inner panel" onSubmit={(e) => { e.preventDefault(); onDone({ appearance: look, status }); }}>
        <h2>오늘의 내 모습</h2>
        <div className="maker-grid">
          <div className="preview">
            <div className="preview-stage">
              <Avatar appearance={look} dir={DIRS[dir]} scale={7} />
            </div>
            <button type="button" className="btn ghost small" onClick={() => setDir((dir + 1) % 4)}>돌려 보기</button>
          </div>
          <AvatarEditor value={look} onChange={setLook} />
        </div>
        <h3>오늘 내 상황 <small>(골라도 되고, 안 골라도 돼요)</small></h3>
        <StatusPicker value={status} onChange={setStatus} />
        <p className="note">상황은 머리 위에 작게 보여요. 들어가서도 언제든 바꾸거나 숨길 수 있어요.</p>
        <button className="btn primary big" type="submit" disabled={busy}>{busy ? '들어가는 중…' : '정거장으로 들어가기'}</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </main>
  );
}
