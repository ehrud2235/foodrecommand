// 브라우저 통합 테스트: Client → Avatar → World → Server → Other Client
// 실제 화면을 두 개 띄워 입장부터 퇴장까지 확인하고 test-results/에 화면을 남긴다.
// 실행: npm run build && npm run e2e   (Playwright와 Chromium이 필요하다)
import { createRequire } from 'node:module';
import { mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { startServer } from '../server/index.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'test-results');
mkdirSync(out, { recursive: true });
if (!existsSync(join(root, 'dist', 'index.html'))) {
  console.error('dist가 없어요. 먼저 npm run build 를 실행해 주세요.');
  process.exit(1);
}

let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch {
  ({ chromium } = await import('playwright'));
}

const results = [];
async function check(name, fn) {
  try { await fn(); results.push([true, name]); console.log('  ✔', name); } catch (e) { results.push([false, name, e]); console.log('  ✖', name, '\n     ', e.message.split('\n')[0]); }
}
function ok(cond, msg) { if (!cond) throw new Error(msg); }
const until = async (page, fn, arg, ms = 6000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });

const srv = await startServer({ port: 0, dbPath: ':memory:', quiet: true });
const url = `http://localhost:${srv.port}/`;
const browser = await chromium.launch();
const errors = [];

async function open(ctx, name) {
  const p = ctx ? await ctx.newPage() : await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage();
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await p.goto(url);
  return p;
}
async function enter(p, { hair, status }) {
  await p.click('text=잠깐 들르기');
  await p.waitForSelector('.maker');
  await p.click(`.opt:has(legend:text-is("머리 모양")) .chip:text-is("${hair}")`);
  await p.click(`.status-opt:has-text("${status}")`);
  await p.click('text=정거장으로 들어가기');
  await p.waitForSelector('.world canvas');
  await until(p, () => window.__stop?.state === 'IN_ROOM');
}
const self = (p) => p.evaluate(() => ({ ...window.__stop.self }));
const tags = (p) => p.$$eval('.tag:not(.fade-out) .tag-alias', (els) => els.map((e) => e.textContent));

console.log('잠깐정거장 브라우저 통합 테스트');
let A, B, a, b;

await check('TC-01 사이트에 접속하면 첫 화면이 보인다', async () => {
  A = await open(null, 'A');
  ok((await A.textContent('h1')) === '잠깐정거장', '제목');
  await A.waitForSelector('.postcard canvas');
  await A.screenshot({ path: join(out, 'e2e-1-landing.png') });
});

await check('TC-02·03 익명으로 들어와 아바타와 상황을 고른다', async () => {
  await A.click('text=잠깐 들르기');
  await A.waitForSelector('.maker');
  await A.click('.opt:has(legend:text-is("머리 모양")) .chip:text-is("곱슬")');
  await A.click('.opt:has(legend:text-is("소품")) .chip:text-is("목도리")');
  await A.click('.status-opt:has-text("면접을 보고 왔어요")');
  await A.screenshot({ path: join(out, 'e2e-2-maker.png') });
  await A.click('text=정거장으로 들어가기');
  await A.waitForSelector('.world canvas');
  await until(A, () => window.__stop?.state === 'IN_ROOM');
  a = await self(A);
  ok(a.appearance.hairStyle === 3 && a.appearance.acc === 3, '고른 모습으로 입장');
  ok(a.status === 'interview', '고른 상황');
  ok(/^\S+ \S+$/.test(a.alias), '동물 별명');
  ok((await tags(A)).includes(`나 · ${a.alias}`), '내 이름표');
});

await check('TC-06 두 번째 사람이 같은 공간에 들어온다', async () => {
  B = await open(null, 'B');
  await enter(B, { hair: '단발', status: '결과를 기다리는 중' });
  b = await self(B);
  await until(A, (alias) => [...document.querySelectorAll('.tag-alias')].some((e) => e.textContent === alias), b.alias);
  ok((await tags(B)).includes(a.alias), 'B 화면에 A가 보인다');
  ok((await A.textContent('.menu')).includes('사람들 1'), '사람 수');
  const st = await A.$eval('.tag:not(.me) .tag-status', (e) => e.textContent);
  ok(st === '결과를 기다리는 중', '상황 표시: ' + st);
});

await check('TC-04·05 키보드로 움직이고, 정류장 지붕에서 멈춘다', async () => {
  await B.evaluate(() => { window.__moves = []; window.__stop.on('move', (m) => window.__moves.push(m)); });
  const before = await self(A);
  await A.keyboard.down('ArrowUp');
  await A.waitForTimeout(1800);
  await A.keyboard.up('ArrowUp');
  await until(A, (y) => window.__stop.self.y < y - 8, before.y);
  await A.waitForTimeout(300);
  const after = await self(A);
  ok(after.y < before.y - 8, `위로 움직임 (${before.y} → ${after.y})`);
  ok(after.y >= 293, `정류장(막힌 칸)을 뚫지 않음: y=${after.y}`);
});

await check('TC-07 다른 사람의 이동이 실시간으로 보인다', async () => {
  const me = await self(A);
  await until(B, ([id, y]) => Math.abs((window.__stop.players.get(id)?.y ?? 0) - y) < 0.6, [me.id, me.y], 3000);
  const n = await B.evaluate(() => window.__moves.length);
  ok(n >= 3, `B가 받은 이동 ${n}번`);
});

await check('앉기: E를 누르면 정류장 의자에 앉고, 다른 사람에게도 보인다', async () => {
  await until(A, () => document.querySelector('.hint-chip')?.textContent.includes('정류장 의자에 앉기'));
  await A.keyboard.press('e');
  await until(A, () => window.__stop.state === 'INTERACTING');
  await until(B, (id) => !!window.__stop.players.get(id)?.sit, a.id);
  await A.waitForTimeout(400);
  await A.screenshot({ path: join(out, 'e2e-3-sit.png') });
});

await check('TC-08 감정 표현과 응원 한마디가 전달된다', async () => {
  await B.evaluate(() => { window.__emotes = []; window.__stop.on('emote', (e) => window.__emotes.push(e)); });
  await A.keyboard.press('2');
  await until(B, (id) => window.__emotes.some((e) => e.id === id && e.emote === 'heart'), a.id);
  await B.click('text=응원 한마디');
  await B.click('.cheer-opt:text-is("같이 기다릴게요")');
  await until(A, () => [...document.querySelectorAll('.cheer')].some((e) => e.textContent === '같이 기다릴게요'));
  await A.screenshot({ path: join(out, 'e2e-4-cheer.png') });
  // 연속으로 누르면 잠시 막힌다
  await A.keyboard.press('1');
  ok(await A.$eval('.emote', (e) => e.disabled), '표현 버튼이 잠시 쉰다');
});

await check('상황을 바꾸면 다른 사람 화면의 표시도 바뀐다', async () => {
  await B.click('.menu >> text=상황');
  await B.click('.side .status-opt:has-text("오늘은 그냥 쉬고 싶어요")');
  await until(A, () => [...document.querySelectorAll('.tag-status')].some((e) => e.textContent === '오늘은 그냥 쉬고 싶어요'));
  await B.click('.menu >> text=상황');
});

await check('사람들 창에서 신고 창을 열고, 차단하면 내 화면에서만 사라진다', async () => {
  await A.click('.menu >> text=사람들');
  await A.waitForSelector('.people li');
  await A.click('.people li button:text-is("신고")');
  await A.waitForSelector('.modal');
  await A.screenshot({ path: join(out, 'e2e-5-report.png') });
  await A.click('text=그만두기');
  await A.click('.people li button:text-is("차단")');
  await until(A, (alias) => ![...document.querySelectorAll('.tag-alias')].some((e) => e.textContent === alias), b.alias);
  ok((await tags(B)).includes(a.alias), 'B 화면에는 A가 그대로 있다');
  await A.click('text=차단 모두 풀기');
  await until(A, (alias) => [...document.querySelectorAll('.tag-alias')].some((e) => e.textContent === alias), b.alias);
  await A.click('.menu >> text=사람들');
});

await check('연결이 잠깐 끊겨도 다시 이어져 정거장에 돌아온다', async () => {
  await A.evaluate(() => window.__stop.socket.io.engine.close());
  await A.waitForSelector('.offline', { timeout: 3000 });
  await A.waitForSelector('.offline', { state: 'detached', timeout: 8000 });
  await until(A, () => window.__stop.state === 'IN_ROOM');
  const back = await self(A);
  ok(back.alias === a.alias, '같은 별명으로 돌아온다');
  await until(B, (alias) => [...document.querySelectorAll('.tag-alias')].some((e) => e.textContent === alias), a.alias);
});

await check('TC-09 나간 사람은 다른 화면에서 사라진다', async () => {
  await B.click('.menu >> text=나가기');
  await B.click('.side >> text=떠나기');
  await B.waitForSelector('.farewell');
  await B.screenshot({ path: join(out, 'e2e-6-farewell.png') });
  await until(A, (alias) => ![...document.querySelectorAll('.tag-alias')].some((e) => e.textContent === alias), b.alias);
  ok((await A.textContent('.menu')).includes('사람들 0'), '사람 수 0');
  await B.click('text=다시 들어가기');
  await until(B, () => window.__stop?.state === 'IN_ROOM');
  await until(A, () => document.querySelectorAll('.tag:not(.me)').length === 1);
});

await check('같은 사람이 새 창으로 들어오면 먼저 연 창은 쉬게 된다', async () => {
  const A2 = await open(A.context(), 'A2');
  await A2.click('text=잠깐 들르기');
  await A2.waitForSelector('.maker');
  await A2.click('text=정거장으로 들어가기');
  await until(A2, () => window.__stop?.state === 'IN_ROOM');
  await A.waitForSelector('text=다른 창에서 정거장에 들어왔어요.', { timeout: 5000 });
  const players = await B.evaluate(() => window.__stop.players.size);
  ok(players === 1, `B에게는 A가 한 명만 보인다 (${players})`);
  await A.screenshot({ path: join(out, 'e2e-7-replaced.png') });
  await A2.screenshot({ path: join(out, 'e2e-8-world.png') });
  A = A2;
});

await check('한글 입력 상태(윈도우 IME, keyCode 229)에서도 WASD·숫자키가 먹는다', async () => {
  const cdp = await A.context().newCDPSession(A);
  const press = (type, code, key, vk) => cdp.send('Input.dispatchKeyEvent', { type, code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  const x0 = (await self(A)).x;
  await press('rawKeyDown', 'KeyA', 'Process', 229);
  await A.waitForTimeout(1200);
  await press('keyUp', 'KeyA', 'ㅁ', 65);
  await until(A, (x) => window.__stop.self.x < x - 10, x0);
  await A.evaluate(() => { window.__sent = 0; const orig = window.__stop.emote.bind(window.__stop); window.__stop.emote = (k, id) => { window.__sent++; return orig(k, id); }; });
  await press('rawKeyDown', 'Digit3', 'Process', 229);
  await press('keyUp', 'Digit3', '3', 51);
  await until(A, () => window.__sent === 1);
});

await check('콘솔 오류가 없다', async () => { ok(errors.length === 0, errors.join(' | ')); });

await browser.close();
await srv.close();
const fail = results.filter((r) => !r[0]).length;
console.log(`\n${results.length - fail}개 통과, ${fail}개 실패 · 화면: test-results/`);
process.exit(fail ? 1 : 0);
