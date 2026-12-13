// 키보드 입력. 글자(e.key) 대신 물리 키 위치(e.code)로 읽는다.
// 윈도우에서 한글 입력 상태면 W·A·S·D·E가 'Process'(keyCode 229)로 들어와
// 글자 기준으로는 키가 먹지 않는다. 물리 키 위치는 한/영 상태와 상관없이 같다.
const MOVE = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
};
const isField = (t) => t instanceof HTMLElement && (t.isContentEditable || t.matches('input, textarea, select'));

export function createKeys(target = window) {
  const held = new Set();
  let action = false;

  const down = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || isField(e.target)) return;
    if (MOVE[e.code]) {
      held.add(e.code);
      if (e.code.startsWith('Arrow')) e.preventDefault();
    } else if (e.code === 'KeyE' || (e.code === 'Space' && !(e.target instanceof HTMLElement && e.target.closest('button')))) {
      if (!e.repeat) action = true;
      if (e.code === 'Space') e.preventDefault();
    }
  };
  const up = (e) => { held.delete(e.code); };
  const clear = () => { held.clear(); action = false; };
  const hidden = () => { if (document.hidden) clear(); };

  target.addEventListener('keydown', down);
  target.addEventListener('keyup', up);
  window.addEventListener('blur', clear);
  document.addEventListener('visibilitychange', hidden);

  return {
    axis() {
      const has = (d) => { for (const c of held) if (MOVE[c] === d) return true; return false; };
      return {
        ix: (has('right') ? 1 : 0) - (has('left') ? 1 : 0),
        iy: (has('down') ? 1 : 0) - (has('up') ? 1 : 0),
      };
    },
    takeAction() { const a = action; action = false; return a; },
    clear,
    destroy() {
      target.removeEventListener('keydown', down);
      target.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', hidden);
    },
  };
}

// 숫자 1~8 (윗줄 숫자키와 숫자패드 모두)
export function digitOf(e) {
  const m = /^(?:Digit|Numpad)([0-9])$/.exec(e.code || '');
  return m ? Number(m[1]) : NaN;
}
