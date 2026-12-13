// 서버 실행 진입점 (npm start, npm run dev)
// node:sqlite가 Node 22.5부터 들어 있어서, 그보다 낮으면 알아보기 쉬운 안내를 먼저 띄운다.
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 5)) {
  console.error(`\n잠깐정거장 서버는 Node.js 22.5 이상이 필요해요. 지금 버전: v${process.versions.node}`);
  console.error('https://nodejs.org 에서 LTS 버전을 설치한 뒤, 터미널을 새로 열고 다시 실행해 주세요.\n');
  process.exit(1);
}

// SQLite 실험 기능 경고 한 줄만 숨긴다 (다른 경고는 그대로 보인다)
process.removeAllListeners('warning');
process.on('warning', (w) => { if (w.name !== 'ExperimentalWarning') console.warn(w); });

const { startServer } = await import('./index.js');
const server = await startServer();
const stop = async () => { await server.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
