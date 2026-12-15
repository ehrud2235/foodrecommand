// 운영자 키 입력(D-03). 키는 확인 요청에만 쓰고 이 탭에만 보관한다.
import { useState } from 'react';
import { ops } from '../api.ts';
import { ErrorBox, Icon, PixelText } from '../ui/kit.tsx';

export function Login({ onKey }: { onKey: (k: string) => void }) {
  const [k, setK] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await ops('GET', '/overview', undefined, k.trim());
      onKey(k.trim());
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="login">
      <form className="panel observatory" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="row" style={{ gap: 12, marginBottom: 12 }}>
          <Icon name="star_globe" scale={4} />
          <div><PixelText text="LOOPLAND" size={4} color="#ffe48a" /><div className="muted">운영자 관찰실</div></div>
        </div>
        <label className="field"><span>운영자 키</span>
          <input className="in" type="password" autoComplete="off" value={k} onChange={(e) => setK(e.target.value)} placeholder="lpo_… 또는 LOOPLAND_OPERATOR_KEY 값" autoFocus />
        </label>
        <p className="small muted">키는 서버를 처음 켰을 때 콘솔에 한 번 나온다. 이 탭을 닫으면 다시 입력해야 한다.</p>
        <ErrorBox error={err} />
        <button className="btn" style={{ marginTop: 10 }} disabled={busy || k.trim().length < 8}>들어가기</button>
      </form>
    </div>
  );
}
