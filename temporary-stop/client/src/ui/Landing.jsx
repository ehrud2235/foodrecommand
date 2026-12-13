import { useEffect, useMemo, useRef } from 'react';
import { APPEARANCE } from '../../../shared/constants.js';
import { postcard } from '../game/art.js';

const rnd = (n) => Math.floor(Math.random() * n);
const randomLook = () => Object.fromEntries(Object.entries(APPEARANCE).map(([k, v]) => [k, rnd(v.length)]));

export default function Landing({ onEnter, busy, error }) {
  const ref = useRef(null);
  const people = useMemo(() => [randomLook(), randomLook(), randomLook()], []);
  useEffect(() => {
    const c = postcard(people);
    const box = ref.current;
    if (!box) return;
    c.className = 'postcard-canvas';
    box.replaceChildren(c);
  }, [people]);

  return (
    <main className="screen landing">
      <div className="landing-inner">
        <div className="postcard" ref={ref} role="img" aria-label="밤의 작은 버스 정류장 의자에 세 사람이 쉬고 있는 픽셀 그림" />
        <h1 className="title">잠깐정거장</h1>
        <p className="lead">취업 준비 중, 잠깐 멈춰 쉬어 가는 작은 밤 동네</p>
        <ul className="promises">
          <li>가입도 이름도 없어요. 들어오면 동물 별명이 하나 붙어요.</li>
          <li>말 대신 준비된 표현과 응원 한마디로만 마음을 전해요.</li>
          <li>합격 여부도, 순위도, 평가도 없어요. 그냥 쉬어 가요.</li>
        </ul>
        <div>
          <button className="btn primary big" onClick={onEnter} disabled={busy}>
            {busy ? '정거장으로 가는 중…' : '잠깐 들르기'}
          </button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <p className="fineprint">PC 브라우저에 맞춰 만들었어요 · 이 기기에는 익명 입장 열쇠만 저장돼요</p>
      </div>
    </main>
  );
}
