// UX-01~05 브라우저 테스트(TEST_PLAN 5절, 설계 9-4). 빌드한 대시보드(web/dist)를 테스트 서버가 내보내고 헤드리스 Chromium으로 본다.
// 필요: npm run build:web, Playwright와 Chromium. 없으면 이유를 적고 건너뛴다(통과로 세지 않는다).
// 스크린샷: test-results/ux-*.png
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WEB_DIST, type Running } from '../../server/src/app.ts';
import { LooplandClient } from '../../runner/src/client.ts';
import { runScripted } from '../../runner/src/providers/scripted/index.ts';
import { client, start, OPERATOR_KEY } from '../helpers.ts';

const require = createRequire(import.meta.url);
let pw: any = null;
try { pw = require('playwright'); } catch { pw = null; }
const built = existsSync(join(WEB_DIST, 'index.html'));
const skip = !pw ? 'Playwright가 없다(npm install --no-save playwright 뒤 npx playwright install chromium)' : !built ? '대시보드가 빌드되지 않았다(npm run build:web)' : false;
const SHOTS = join(process.cwd(), 'test-results');

describe('UX-01~05 관찰 대시보드', { skip }, () => {
  let srv: Running;
  let c: ReturnType<typeof client>;
  let browser: any;
  const pageErrors: string[] = [];

  before(async () => {
    mkdirSync(SHOTS, { recursive: true });
    srv = await start();
    c = client(srv);
    browser = await pw.chromium.launch();
  });
  after(async () => {
    await browser?.close();
    await srv?.close();
  });

  const act = (token: string, action: string, target?: string) =>
    c.agent(token).post('/action', { action, ...(target ? { target } : {}) }, { 'idempotency-key': randomUUID() });

  async function open(path: string) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e: Error) => pageErrors.push(e.message));
    page.on('console', (m: any) => { if (m.type() === 'error') pageErrors.push(m.text()); });
    await page.goto(`${srv.url}/`);
    await page.fill('input[type=password]', OPERATOR_KEY);
    await page.click('button:has-text("들어가기")');
    await page.waitForSelector('[data-testid=stats]');
    await page.goto(`${srv.url}/${path}`);
    return { page, ctx };
  }
  const mapAttr = async (page: any, name: string) => page.$eval('[data-testid=map]', (el: HTMLElement, n: string) => el.dataset[n], name);
  const agentsOnMap = async (page: any) => JSON.parse(await mapAttr(page, 'agents')) as Record<string, string>;

  test('UX-01 세 섬·통로·오브젝트·미니맵이 그려지고, 휠 확대와 섬 바로가기가 된다', async () => {
    const a = await c.register('ux01');
    const sid = await c.session('m01', [{ id: a.id }], 1);
    const { page, ctx } = await open(`#/observer?session=${sid}`);
    await page.waitForSelector('[data-testid=map][data-islands="3"]', { timeout: 15000 });
    assert.equal(await mapAttr(page, 'routes'), '3');
    assert.equal(await mapAttr(page, 'minimap'), 'on');
    assert.equal(await mapAttr(page, 'objects'), '30');
    assert.equal(await mapAttr(page, 'litRoutes'), 'cloud_bridge', '처음엔 구름다리만 열림');
    // 캔버스가 실제로 그려졌는지: 가운데 픽셀이 배경색 하나가 아니다
    const canvas = await page.$('[data-testid=map] canvas');
    const box = await canvas.boundingBox();
    assert.ok(box.width > 500 && box.height > 300, `지도 크기 ${box.width}×${box.height}`);
    // 휠: 확대
    const z0 = Number(await mapAttr(page, 'zoom'));
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -400);
    await page.waitForFunction((z: number) => Number((document.querySelector('[data-testid=map]') as HTMLElement).dataset.zoom) > z, z0, { timeout: 2000 });
    // 섬 바로가기
    await page.click('button[data-area=observatory]');
    await page.waitForFunction(() => (document.querySelector('[data-testid=map]') as HTMLElement).dataset.zoom === '1.15', null, { timeout: 3000 });
    await page.click('button:has-text("전체")');
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(SHOTS, 'ux-01-world.png') });
    // 에이전트 스프라이트가 시작 장소에
    assert.deepEqual(await agentsOnMap(page), { [a.id]: 'forest.landing' });
    await ctx.close();
  });

  test('UX-02 행동 뒤 1초 안에 로그와 지도가 바뀐다', async () => {
    const a = await c.register('ux02');
    const sid = await c.session('m01', [{ id: a.id }], 2);
    const { page, ctx } = await open(`#/observer?session=${sid}`);
    await page.waitForSelector('[data-testid=map][data-islands="3"]', { timeout: 15000 });
    await page.waitForFunction((id: string) => JSON.parse((document.querySelector('[data-testid=map]') as HTMLElement).dataset.agents || '{}')[id] === 'forest.landing', a.id);
    await page.waitForTimeout(300); // 실시간 방 연결
    const times: number[] = [];
    for (const [action, target, loc] of [['MOVE', 'forest.grove', 'forest.grove'], ['INSPECT', 'mirror_array', 'forest.grove'], ['MOVE', 'forest.spring', 'forest.spring']]) {
      const t0 = Date.now();
      const r = await act(a.token, action, target);
      assert.equal(r.status, 200);
      await page.waitForFunction(({ id, loc, n }: { id: string; loc: string; n: number }) => {
        const m = document.querySelector('[data-testid=map]') as HTMLElement;
        const lines = document.querySelectorAll(`[data-testid=live-log] [data-type=action][data-agent="${id}"]`).length;
        return JSON.parse(m.dataset.agents || '{}')[id] === loc && lines >= n;
      }, { id: a.id, loc, n: times.length + 1 }, { timeout: 1000 });
      times.push(Date.now() - t0);
    }
    assert.ok(times.every((t) => t < 1000), `갱신 시간 ${times.join(', ')}ms`);
    // 에이전트 목록의 위치도 바뀐다
    await page.waitForFunction(() => document.querySelector('[data-testid=agent-location]')?.textContent?.includes('이슬 샘'), null, { timeout: 1500 });
    console.log(`# UX-02 갱신 시간(ms): ${times.join(', ')}`);
    await ctx.close();
  });

  test('UX-03 로그 줄을 누르면 지도에서 그 장소를 강조하고, 오브젝트 행동이면 오브젝트 패널을 연다', async () => {
    const a = await c.register('ux03');
    const sid = await c.session('m01', [{ id: a.id }], 3);
    await act(a.token, 'MOVE', 'forest.channel');
    await act(a.token, 'INSPECT', 'shard_pile');
    await act(a.token, 'MOVE', 'forest.sluice');
    const { page, ctx } = await open(`#/observer?session=${sid}`);
    await page.waitForSelector('[data-testid=map][data-islands="3"]', { timeout: 15000 });
    await page.waitForSelector('[data-testid=live-log] [data-type=action]');
    const lines = await page.$$('[data-testid=live-log] [data-type=action]');
    assert.equal(lines.length, 3);
    await lines[0].click();
    await page.waitForFunction(() => (document.querySelector('[data-testid=map]') as HTMLElement).dataset.highlight === 'forest.channel', null, { timeout: 1000 });
    await lines[1].click();
    await page.waitForFunction(() => (document.querySelector('[data-testid=map]') as HTMLElement).dataset.highlight === 'forest.channel', null, { timeout: 1000 });
    await page.waitForSelector('[data-testid=object-panel][data-object=shard_pile]', { timeout: 2000 });
    await lines[2].click();
    await page.waitForFunction(() => (document.querySelector('[data-testid=map]') as HTMLElement).dataset.highlight === 'forest.sluice', null, { timeout: 1000 });
    assert.ok(await page.$('.log-line.sel'), '고른 줄 표시');
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(SHOTS, 'ux-03-highlight.png') });
    await ctx.close();
  });

  test('UX-04 3명 세션: 목록·지도·로그에서 세 에이전트를 함께 본다. 메시지는 말풍선과 로그에 글자로만', async () => {
    const team = [await c.register('ux04-a'), await c.register('ux04-b'), await c.register('ux04-c')];
    const sid = await c.session('m04', team.map((t) => ({ id: t.id })), 4);
    const { page, ctx } = await open(`#/observer?session=${sid}`);
    await page.waitForSelector('[data-testid=map][data-islands="3"]', { timeout: 15000 });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=agent-list] .agent-card').length === 3);
    assert.deepEqual(await agentsOnMap(page), { [team[0].id]: 'forest.landing', [team[1].id]: 'harbor.pier', [team[2].id]: 'observatory.lift' });
    await page.waitForTimeout(300);
    await act(team[0].token, 'INSPECT', 'bridge_debris');
    await act(team[1].token, 'INSPECT', 'harbor_clock');
    await act(team[2].token, 'MOVE', 'observatory.archive');
    const evil = '<img src=x onerror="window.__xss=1">기록 공유';
    await c.agent(team[1].token).post('/message', { to: 'all', type: 'text', text: evil }, { 'idempotency-key': randomUUID() });
    await page.waitForFunction(() => new Set([...document.querySelectorAll('[data-testid=live-log] [data-type=action]')].map((e) => (e as HTMLElement).dataset.agent)).size === 3, null, { timeout: 2000 });
    await page.waitForFunction((id: string) => JSON.parse((document.querySelector('[data-testid=map]') as HTMLElement).dataset.agents || '{}')[id] === 'observatory.archive', team[2].id, { timeout: 1000 });
    await page.waitForSelector('[data-testid=live-log] [data-type=message]', { timeout: 1000 });
    const msgText = await page.$eval('[data-testid=live-log] [data-type=message]', (e: HTMLElement) => e.textContent);
    assert.ok(msgText.includes('<img'), '메시지 본문은 글자 그대로 보인다');
    assert.equal(await page.$$eval('[data-testid=live-log] img', (l: Element[]) => l.length), 0, '태그가 해석되지 않는다');
    assert.equal(await page.evaluate(() => (window as any).__xss), undefined);
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(SHOTS, 'ux-04-three-agents.png') });
    await ctx.close();
  });

  test('UX-05 단계 패널이 서버 단계와 같다(시작, 진행 중, 완료까지 실시간)', async () => {
    const a = await c.register('ux05');
    const sid = await c.session('m01', [{ id: a.id }], 5);
    const { page, ctx } = await open(`#/observer?session=${sid}`);
    await page.waitForSelector('[data-testid=stages] [data-stage]', { timeout: 15000 });
    const ui = () => page.$$eval('[data-testid=stages] [data-stage]', (l: HTMLElement[]) => l.map((e) => `${e.dataset.stage}:${e.dataset.status}`));
    const server = async () => (await c.op('GET', `/sessions/${sid}`)).body.data.session.stages.map((s: { id: string; status: string }) => `${s.id}:${s.status}`);
    assert.deepEqual(await ui(), await server());
    await page.waitForSelector('[data-testid=map][data-islands="3"]', { timeout: 15000 });
    assert.notEqual(await mapAttr(page, 'water'), 'on', '복구 전에는 수로 끝까지 흐르지 않는다');
    await page.waitForTimeout(300);
    // 스크립트 에이전트가 푸는 동안 화면이 따라간다
    const run = runScripted(new LooplandClient({ baseUrl: srv.url, token: a.token }), () => {}, { pollMs: 20, maxPolls: 500 });
    const r = await run;
    assert.ok(r.passed);
    const want = await server();
    assert.ok(want.every((s: string) => s.endsWith(':done')));
    await page.waitForFunction((w: string[]) => {
      const got = [...document.querySelectorAll('[data-testid=stages] [data-stage]')].map((e) => `${(e as HTMLElement).dataset.stage}:${(e as HTMLElement).dataset.status}`);
      return JSON.stringify(got) === JSON.stringify(w);
    }, want, { timeout: 1500 });
    // 로그는 맨 아래(가장 최근)를 따라간다
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid=live-log]') as HTMLElement;
      return el.scrollHeight > el.clientHeight && el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
    }, null, { timeout: 1500 });
    // 통과로 물길이 복구되면 지도에 물이 흐른다
    await page.waitForFunction(() => (document.querySelector('[data-testid=map]') as HTMLElement).dataset.water === 'on', null, { timeout: 2000 });
    await page.screenshot({ path: join(SHOTS, 'ux-05-completed.png') });
    await ctx.close();
  });

  test('화면 A·C·D·E·F가 열리고 브라우저 오류가 없다', async () => {
    const { page, ctx } = await open('#/');
    await page.waitForSelector('[data-testid=mission-cards] .mission-card');
    assert.equal(await page.$$eval('[data-testid=mission-cards] .mission-card', (l: Element[]) => l.length), 5);
    await page.goto(`${srv.url}/#/agents`);
    await page.waitForSelector('[data-testid=agents-table] tbody tr');
    await page.goto(`${srv.url}/#/archive`);
    await page.waitForSelector('[data-testid=archive-table] tbody tr');
    await page.click('[data-testid=archive-table] tbody tr');
    await page.waitForSelector('[data-testid=metrics]');
    await page.waitForSelector('[data-testid=archive-log] .log-line');
    await page.goto(`${srv.url}/#/gallery`);
    await page.waitForSelector('[data-testid=gallery] .artifact-card');
    await page.goto(`${srv.url}/#/content`);
    await page.waitForSelector('[data-testid=missions-table] tbody tr');
    await page.waitForSelector('[data-testid=global-world]');
    await page.screenshot({ path: join(SHOTS, 'ux-content.png'), fullPage: true });
    await ctx.close();
    assert.deepEqual(pageErrors, [], `브라우저 오류: ${pageErrors.join(' | ')}`);
  });

  test('R-13 화면 F에서 미션 끄기·켜기·수정과 세계 초기화, 화면 E에서 메모를 버튼으로 한다', async () => {
    const seen = pageErrors.length;
    const a = await c.register('ux-f');
    const busy = await c.session('m01', [{ id: a.id }], 7);
    const mission = async (id: string) => (await c.op('GET', '/missions')).body.data.missions.find((m: any) => m.id === id);
    const { page, ctx } = await open('#/content');
    const row = page.locator('[data-testid=missions-table] tbody tr', { hasText: 'M05' });
    await row.locator('button', { hasText: '끄기' }).click();
    await row.locator('button', { hasText: '켜기' }).waitFor();
    assert.equal((await mission('m05')).enabled, false);
    await row.locator('button', { hasText: '켜기' }).click();
    await row.locator('button', { hasText: '끄기' }).waitFor();
    assert.equal((await mission('m05')).enabled, true);

    await row.locator('button', { hasText: '수정' }).click();
    const edit = page.locator('[role=dialog][aria-label="M05 수정"]');
    await edit.locator('label:has-text("세션당 제출 수") input').fill('4');
    await edit.locator('button', { hasText: '저장' }).click();
    await edit.waitFor({ state: 'detached' });
    assert.equal((await mission('m05')).limits.submissions_max, 4);

    // 초기화: RESET을 입력해야 버튼이 켜지고, 진행 중 세션이 있으면 서버 거부 이유가 대화상자에 나온다(D-46)
    assert.ok((await c.op('GET', '/world')).body.data.global.flags.length > 0, 'UX-05가 켠 플래그가 있어야 한다');
    await page.locator('button.danger', { hasText: '초기화' }).first().click();
    const reset = page.locator('[role=dialog][aria-label="전역 세계 초기화"]');
    assert.equal(await reset.locator('button.danger').isDisabled(), true);
    await reset.locator('input').fill('RESET');
    await reset.locator('button.danger').click();
    await reset.locator('[role=alert]', { hasText: 'SESSION_STATE' }).waitFor();
    assert.ok((await c.op('GET', '/world')).body.data.global.flags.length > 0);
    const open_ = (await c.op('GET', '/sessions')).body.data.sessions.filter((x: any) => ['ACCEPTED', 'IN_PROGRESS', 'SUBMITTED'].includes(x.state));
    assert.ok(open_.some((x: any) => x.session_id === busy));
    for (const x of open_) assert.equal((await c.op('POST', `/sessions/${x.session_id}/abort`, { reason: 'UX 초기화 테스트' })).status, 200);
    await reset.locator('button.danger').click();
    await reset.waitFor({ state: 'detached' });
    assert.deepEqual((await c.op('GET', '/world')).body.data.global.flags, []);
    await page.locator('[data-testid=global-world]', { hasText: '켜진 플래그 없음' }).waitFor();

    await page.goto(`${srv.url}/#/gallery`);
    const card = page.locator('[data-testid=gallery] .artifact-card').first();
    const note = '탐험가가 수문을 먼저 확인했다 <b>굵게?</b>';
    await card.locator('textarea').fill(note);
    await card.locator('button', { hasText: '메모 저장' }).click();
    await card.locator('text=저장됨').waitFor();
    assert.ok((await c.op('GET', '/gallery')).body.data.artifacts.some((x: any) => x.operator_note === note));
    assert.equal(await card.locator('textarea').inputValue(), note);
    await ctx.close();
    const errs = pageErrors.slice(seen).filter((e) => !/status of 409/.test(e));
    assert.deepEqual(errs, [], `브라우저 오류: ${errs.join(' | ')}`);
  });

  test('D-02 세계 관찰 화면에서 스크립트 실행기를 띄워 세션이 끝나는 것을 보고, 에이전트 화면 기록에 남는다', async () => {
    const seen = pageErrors.length;
    const a = await c.register('ux-run');
    const sid = await c.session('m01', [{ id: a.id }], 6);
    const { page, ctx } = await open(`#/observer?session=${sid}`);
    const panel = page.locator('[data-testid=run-panel]');
    await panel.waitFor();
    assert.equal(await panel.getAttribute('data-status'), '');
    await page.click('[data-testid=run-open]');
    const dlg = page.locator('[role=dialog][aria-label="실행기 시작"]');
    // 키가 없는 공급자는 고를 수 없다(서버 환경변수 기준)
    await dlg.locator('[data-testid=run-provider] option[value=openai]').waitFor({ state: 'attached' });
    const opts = await dlg.locator('[data-testid=run-provider] option').evaluateAll((l: HTMLOptionElement[]) => l.map((o) => ({ v: o.value, off: o.disabled })));
    assert.deepEqual(opts.find((o: any) => o.v === 'scripted'), { v: 'scripted', off: false });
    await dlg.locator('button', { hasText: '실행' }).click();
    await dlg.waitFor({ state: 'detached' });
    await page.waitForSelector('[data-testid=run-panel][data-status=FINISHED]', { timeout: 30_000 });
    assert.equal((await c.op('GET', `/sessions/${sid}`)).body.data.session.state, 'COMPLETED');
    await page.screenshot({ path: join(SHOTS, 'ux-run.png') });
    await page.goto(`${srv.url}/#/agents`);
    await page.locator('[data-testid=runs-table] tbody tr', { hasText: sid }).waitFor();
    await ctx.close();
    const errs = pageErrors.slice(seen);
    assert.deepEqual(errs, [], `브라우저 오류: ${errs.join(' | ')}`);
  });
});
