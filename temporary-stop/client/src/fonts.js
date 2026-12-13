// 픽셀 글꼴(갈무리, OFL-1.1)을 먼저 불러 둔다. 캔버스 글자도 이 글꼴을 쓴다.
import g11 from 'galmuri/dist/Galmuri11.woff2?url';
import g11b from 'galmuri/dist/Galmuri11-Bold.woff2?url';
import g9 from 'galmuri/dist/Galmuri9.woff2?url';
import g7 from 'galmuri/dist/Galmuri7.woff2?url';

const faces = [
  ['Galmuri11', g11, { weight: '400' }],
  ['Galmuri11', g11b, { weight: '700' }],
  ['Galmuri9', g9, {}],
  ['Galmuri7', g7, {}],
];

export function loadFonts() {
  return Promise.all(faces.map(async ([name, url, desc]) => {
    try {
      const f = new FontFace(name, `url(${url})`, { display: 'swap', ...desc });
      await f.load();
      document.fonts.add(f);
    } catch { /* 글꼴이 없으면 기본 글꼴로 */ }
  }));
}
