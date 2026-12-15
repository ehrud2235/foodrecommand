// M04 서로 다른 기록 풀이 스크립트. 에이전트마다 따로 돌고, 메시지로만 협력한다.
// 1) 자기 섬의 기록을 모아 2) 처음 찾은 단서를 모두에게 보내고 3) 장부와 시계 오차를 둘 다 처음 찾은 쪽이 보정하고
// 4) 자리 1이 다 모이면 시간순으로 놓아 제출한다. 다른 자리는 세션이 끝날 때까지 기다린다.
import { ScriptedAgent, type Clue } from './agent.ts';

/** 섬별 기록 오브젝트 위치(스크립트가 아는 지도 지식). */
const RECORDS: Record<string, [string, string[]][]> = {
  forest: [['forest.landing', ['wayfinder_post', 'bridge_debris']]],
  harbor: [['harbor.pier', ['harbor_ledger', 'harbor_clock']]],
  observatory: [['observatory.archive', ['observer_logbook']], ['observatory.gallery', ['silent_bell']]],
};
/** 잔해 흔적 → 원인 */
const TRACE_CAUSE: Record<string, string> = { frayed_rope: 'gust_rope', paint_scrape: 'mast_strike', soot: 'resin_fire' };
const NEEDED = ['gust_record', 'bell_time', 'wreck_mark', 'corrected_departure'];

export interface M04Options {
  /** 동료를 기다릴 때 조회 간격과 최대 횟수 */
  pollMs?: number;
  maxPolls?: number;
}

export async function solveM04(a: ScriptedAgent, opts: M04Options = {}): Promise<Record<string, unknown> | null> {
  const pollMs = opts.pollMs ?? 1000;
  const maxPolls = opts.maxPolls ?? 600;
  const mission = (await a.api.mission()).body.data;
  const me: string = (await a.refresh()).agent.id;
  const slot: number = mission.slot.index;
  const areas: string[] = mission.slot.allowed_areas;
  a.log(`자리 ${slot}, 갈 수 있는 섬: ${areas.join(', ')}`);

  // 1. 지금 있는 섬부터 기록 모으기
  const order = [...areas].sort((x, y) => (x === a.world.location.area ? -1 : y === a.world.location.area ? 1 : 0));
  for (const area of order) {
    for (const [loc, objs] of RECORDS[area] ?? []) {
      await a.travel(loc);
      for (const o of objs) await a.inspect(o);
    }
  }

  const mine = () => a.clues().filter((c) => c.found_by === me);
  const shared = new Set<string>();
  const shareNew = async (why: string) => {
    const fresh = mine().filter((c) => !shared.has(c.id));
    if (!fresh.length) return;
    const r = await a.api.message('all', 'discovery', `${why}: ${fresh.map((c) => c.title).join(', ')}`, fresh.map((c) => c.id));
    a.log(`메시지 → all: ${fresh.map((c) => c.type).join(', ')} (${r.status})`);
    if (!r.body.ok) throw new Error(`메시지 거부: ${r.body.error.code}`);
    for (const c of fresh) shared.add(c.id);
  };

  // 2. 처음 찾은 기록을 모두에게
  await shareNew('내가 찾은 기록');

  // 3~4. 보정과 제출(자리 1). 필요한 것이 다 모일 때까지 동료 메시지를 기다린다.
  for (let i = 0; i < maxPolls; i++) {
    await a.refresh();
    const state = (await a.api.mission()).body.data.state;
    if (state === 'COMPLETED' || state === 'ABORTED') return null;
    const dep = a.clues('harbor_departure')[0];
    const drift = a.clues('clock_drift')[0];
    if (dep && drift && dep.found_by === me && !a.clues('corrected_departure').length) {
      await a.act('COMBINE', undefined, { inputs: [{ clue: dep.id }, { clue: drift.id }] });
      await shareNew('보정한 시각');
    }
    if (slot === 1 && NEEDED.every((t) => a.clues(t).length)) return answer(a);
    await new Promise((r) => setTimeout(r, pollMs));
  }
  throw new Error(`동료 기록을 ${maxPolls}번 기다려도 다 모이지 않았다`);
}

function answer(a: ScriptedAgent): Record<string, unknown> {
  const one = (t: string): Clue => a.clues(t)[0];
  const timeline = [
    { event: 'gust', time: one('gust_record').data.time },
    { event: 'ship_passed', time: one('corrected_departure').data.time },
    { event: 'bridge_fell', time: one('bell_time').data.time },
  ].sort((x, y) => x.time.localeCompare(y.time));
  const cause = TRACE_CAUSE[one('wreck_mark').data.trace];
  if (!cause) throw new Error(`잔해 흔적을 해석하지 못했다: ${one('wreck_mark').data.trace}`);
  a.log(`재구성: ${timeline.map((e) => `${e.time} ${e.event}`).join(' → ')} / 원인 ${cause}`);
  return { timeline, cause, evidence: NEEDED.map((t) => one(t).id) };
}
