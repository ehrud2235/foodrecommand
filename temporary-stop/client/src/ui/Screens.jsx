export function Farewell({ onAgain, onChange, busy, error }) {
  return (
    <main className="screen farewell">
      <div className="panel center">
        <h2>오늘도 여기까지 온 당신, 수고했어요.</h2>
        <p>정거장은 언제나 여기 있어요. 쉬고 싶을 때 다시 들러요.</p>
        <div className="row">
          <button className="btn primary" onClick={onAgain} disabled={busy}>다시 들어가기</button>
          <button className="btn ghost" onClick={onChange} disabled={busy}>모습 바꾸고 들어가기</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </main>
  );
}

export function Ended({ why, onAgain, busy, error }) {
  const replaced = why === 'replaced';
  return (
    <main className="screen farewell">
      <div className="panel center">
        <h2>{replaced ? '다른 창에서 정거장에 들어왔어요.' : '연결이 정리됐어요.'}</h2>
        <p>{replaced ? '한 사람은 한 자리만 쓸 수 있어서, 이 창은 잠깐 쉬고 있어요.' : '잠시 뒤에 다시 들어와 주세요.'}</p>
        <button className="btn primary" onClick={onAgain} disabled={busy}>{replaced ? '이 창에서 계속하기' : '다시 들어가기'}</button>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </main>
  );
}
