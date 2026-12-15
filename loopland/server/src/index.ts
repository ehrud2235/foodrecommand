// 서버 실행 진입점: npm start
import { createServer } from './app.ts';
import { loadConfig } from './config.ts';

const cfg = loadConfig();
const srv = await createServer({ dbPath: cfg.dbPath, operatorKey: cfg.operatorKey, port: cfg.port, host: cfg.host, rateLimit: { limit: cfg.rateLimitPerMinute, windowMs: 60_000 } });

console.log(`LOOPLAND 서버: ${srv.url}  (DB: ${cfg.dbPath}, 콘텐츠 ${srv.game.content.hash.slice(0, 12)})`);
if (srv.operator.generated) {
  console.log('');
  console.log('운영자 키가 새로 만들어졌다. 지금 한 번만 보인다. 안전한 곳에 적어 둬라:');
  console.log(`  ${srv.operator.generated}`);
  console.log('잃어버리면 LOOPLAND_OPERATOR_KEY 환경변수로 새 키를 정해 실행하면 그 키만 쓰인다.');
  console.log('');
} else {
  console.log(`운영자 키: ${srv.operator.source === 'env' ? '환경변수 LOOPLAND_OPERATOR_KEY' : '처음 실행 때 만든 키(저장된 해시로 확인)'}`);
}

let closing = false;
const stop = async () => {
  if (closing) return;
  closing = true;
  await srv.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
