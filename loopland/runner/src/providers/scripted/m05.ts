// M05 새로운 장치 만들기 풀이 스크립트. 작업대(부품 속성표·조합) → 현장을 돌며 문제 찾기(요구 조건) → 보관함·고철 확인
// → 가진 것과 항구에서 구할 수 있는 것으로 조건을 만족하는 가장 가벼운 설계를 찾음 → 모으고 조합 → CREATE → 설치 → 시험 → 제출.
// 여럿이 배정되면 자리 1만 풀고 나머지는 세션이 끝날 때까지 기다린다(스크립트 기준선).
import { ScriptedAgent } from './agent.ts';
import { waitForEnd, type WaitOptions } from './wait.ts';

const PROPS = ['light', 'pump', 'pull', 'seal', 'power', 'weight'] as const;
type Prop = (typeof PROPS)[number];
export type PartProps = Partial<Record<Prop, number>> & { frame?: boolean };
export interface Recipe { id: string; inputs: { item: string; quantity: number }[]; output: { item: string; quantity: number } }
export interface Requirement { prop: Prop; min?: number; max?: number }
export interface Plan {
  crafts: { recipe: Recipe; times: number }[];
  components: { item: string; quantity: number }[];
  stats: Record<Prop, number> & { power_need: number };
  /** 처음 가진 것 + 구할 것에서 실제로 쓰는 기본 자원 양 */
  uses: Record<string, number>;
}

function statsOf(parts: Record<string, PartProps>, comp: Map<string, number>) {
  const s = { light: 0, pump: 0, pull: 0, seal: 0, power: 0, weight: 0, power_need: 0, frame: false };
  for (const [item, n] of comp) {
    const p = parts[item];
    for (const k of PROPS) s[k] += (p[k] ?? 0) * n;
    if (p.frame) s.frame = true;
  }
  s.power_need = Math.ceil((s.light + s.pump + s.pull) / 3);
  return s;
}

const meets = (s: ReturnType<typeof statsOf>, req: Requirement[]) =>
  s.frame && s.power >= s.power_need && req.every((r) => (r.min === undefined || s[r.prop] >= r.min) && (r.max === undefined || s[r.prop] <= r.max));

/** 조건을 만족하는 설계 하나(조합 횟수, 고른 부품, 성능) */
export interface Design { crafts: { recipe: Recipe; times: number }[]; comp: Map<string, number>; stats: ReturnType<typeof statsOf> }

/**
 * 조건을 만족하는 설계를 모두 방문한다. 조합 횟수를 재료가 허락하는 만큼 모두 시도하고, 남은 부품에서 고를 수 있는 조합을 모두 본다.
 * 같은 부품 조합이 조합 횟수만 달리해 여러 번 나올 수 있다.
 */
export function searchDesigns(parts: Record<string, PartProps>, recipes: Recipe[], have: Record<string, number>, req: Requirement[], visit: (d: Design) => void): void {
  // 부품을 만드는 조합만, 다른 조합의 결과를 재료로 쓰는 것은 뒤로
  const useful = recipes.filter((r) => parts[r.output.item] || recipes.some((o) => parts[o.output.item] && o.inputs.some((i) => i.item === r.output.item)));
  const consumesOther = (a: Recipe) => Number(useful.some((r) => a.inputs.some((i) => i.item === r.output.item)));
  const order = [...useful].sort((a, b) => consumesOther(a) - consumesOther(b));
  const maxWeight = req.find((r) => r.prop === 'weight')?.max ?? Infinity;

  const pick = (inv: Record<string, number>, crafts: { recipe: Recipe; times: number }[]) => {
    const items = Object.keys(parts).filter((k) => (inv[k] ?? 0) > 0).sort();
    const comp = new Map<string, number>();
    const go = (i: number, weight: number) => {
      if (weight > maxWeight) return;
      if (i === items.length) {
        if (!comp.size) return;
        const s = statsOf(parts, comp);
        if (meets(s, req)) visit({ crafts, comp: new Map(comp), stats: s });
        return;
      }
      const k = items[i];
      for (let q = 0; q <= inv[k]; q++) {
        if (q) comp.set(k, q); else comp.delete(k);
        go(i + 1, weight + (parts[k].weight ?? 0) * q);
      }
      comp.delete(k);
    };
    go(0, 0);
  };

  const dfs = (i: number, inv: Record<string, number>, crafts: { recipe: Recipe; times: number }[]) => {
    if (i === order.length) return pick(inv, crafts);
    const r = order[i];
    const max = Math.min(...r.inputs.map((x) => Math.floor((inv[x.item] ?? 0) / x.quantity)));
    for (let t = 0; t <= max; t++) {
      const next = { ...inv };
      for (const x of r.inputs) next[x.item] -= x.quantity * t;
      next[r.output.item] = (next[r.output.item] ?? 0) + r.output.quantity * t;
      dfs(i + 1, next, [...crafts, { recipe: r, times: t }]);
    }
  };
  dfs(0, { ...have }, []);
}

/** 가장 가벼운 설계(같으면 조합 횟수·부품 수가 적은 것). 없으면 null. */
export function planDevice(parts: Record<string, PartProps>, recipes: Recipe[], have: Record<string, number>, req: Requirement[]): Plan | null {
  let best = null as { plan: Plan; key: number[] } | null;
  searchDesigns(parts, recipes, have, req, ({ crafts, comp, stats: s }) => {
    const key = [s.weight, crafts.reduce((n, c) => n + c.times, 0), [...comp.values()].reduce((n, q) => n + q, 0)];
    if (best && !lexLess(key, best.key)) return;
    const uses: Record<string, number> = {};
    const add = (k: string, n: number) => { uses[k] = (uses[k] ?? 0) + n; };
    for (const c of crafts) for (const x of c.recipe.inputs) add(x.item, x.quantity * c.times);
    for (const c of crafts) add(c.recipe.output.item, -c.recipe.output.quantity * c.times);
    for (const [k, q] of comp) add(k, q);
    const { frame: _f, ...stats } = s;
    best = { key, plan: { crafts: crafts.filter((c) => c.times > 0), components: [...comp].map(([item, quantity]) => ({ item, quantity })), stats, uses } };
  });
  return best?.plan ?? null;
}

function lexLess(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

const SITES: [string, string][] = [['harbor.lighthouse', 'lighthouse_lamp'], ['harbor.warehouse', 'bilge_pump'], ['harbor.pier', 'ferry_winch']];

export async function solveM05(a: ScriptedAgent, opts: WaitOptions = {}): Promise<Record<string, unknown> | null> {
  const mission = (await a.api.mission()).body.data;
  if (mission.slot.index !== 1) return waitForEnd(a, opts);
  await a.refresh();

  // 1. 작업장: 부품 속성표와 조합법
  await a.travel('harbor.workshop');
  const bench = (await a.inspect('workbench')).body.data.result.details;
  const furnace = (await a.inspect('furnace')).body.data.result.details;
  const parts = bench.parts as Record<string, PartProps>;
  const recipes = [...bench.recipes, ...furnace.recipes, ...bench.free_recipes] as Recipe[];

  // 2. 현장을 돌며 문제 찾기. 창고에서는 보관함·고철 더미 남은 양도 본다.
  let site = '';
  const stock: Record<string, number> = {};
  for (const [loc, obj] of SITES) {
    await a.moveTo(loc);
    if (loc === 'harbor.warehouse') {
      Object.assign(stock, (await a.inspect('parts_locker')).body.data.result.details.stock);
      stock.scrap_metal = (await a.inspect('scrap_heap')).body.data.result.details.remaining;
    }
    if (!site) {
      await a.inspect(obj);
      if (a.clues('site_spec').length) site = obj;
    }
    if (site && Object.keys(stock).length) break;
  }
  const spec = a.clues('site_spec')[0];
  if (!spec) throw new Error('문제 현장을 찾지 못했다');
  const req = spec.data.requires as Requirement[];

  // 3. 설계: 가진 것 + 항구에서 구할 수 있는 것
  const own: Record<string, number> = {};
  for (const i of a.world.inventory) if (!String(i.item).startsWith('device:')) own[i.item] = i.quantity;
  const have = { ...own };
  for (const [k, n] of Object.entries(stock)) have[k] = (have[k] ?? 0) + n;
  const plan = planDevice(parts, recipes, have, req);
  if (!plan) throw new Error(`조건(${JSON.stringify(req)})을 만족하는 설계가 없다`);
  a.log(`설계: ${plan.components.map((c) => `${c.item}×${c.quantity}`).join(', ')} / 조합 ${plan.crafts.map((c) => `${c.recipe.id}×${c.times}`).join(', ') || '없음'} / ${JSON.stringify(plan.stats)}`);

  // 4. 모자란 기본 자원을 창고에서 모은다
  const need = Object.entries(plan.uses).filter(([k, n]) => n > (own[k] ?? 0) && k in stock).map(([k, n]) => [k, n - (own[k] ?? 0)] as const);
  if (need.length) {
    await a.moveTo('harbor.warehouse');
    for (const [k, n] of need) {
      if (k === 'scrap_metal') await a.act('COLLECT', 'scrap_heap', { quantity: n });
      else await a.act('COLLECT', 'parts_locker', { item: k, quantity: n });
    }
  }

  // 5. 작업장에서 조합하고 장치를 만든다
  await a.moveTo('harbor.workshop');
  for (const c of plan.crafts) for (let t = 0; t < c.times; t++) await a.act('COMBINE', undefined, { inputs: c.recipe.inputs });
  const name = { lighthouse_lamp: '안개 등', bilge_pump: '배수 펌프', ferry_winch: '연락선 윈치' }[site] ?? '장치';
  const names = plan.components.map((c) => `${c.item} ${c.quantity}`).join(', ');
  const purpose = `${site} 현장의 요구 조건(${req.map((r) => `${r.prop} ${r.min !== undefined ? `≥ ${r.min}` : `≤ ${r.max}`}`).join(', ')})을 만족하는 장치`;
  const principle = `부품(${names})의 속성을 더해 빛 ${plan.stats.light}, 펌프 ${plan.stats.pump}, 견인 ${plan.stats.pull}, 밀봉 ${plan.stats.seal}, 무게 ${plan.stats.weight}를 얻고, 동력 ${plan.stats.power}로 소비 ${plan.stats.power_need}를 감당한다.`;
  const made = await a.act('CREATE', undefined, { blueprint: 'device', name, components: plan.components, purpose, principle });
  const deviceId = made.body.data.result.details.device_id as string;

  // 6. 현장에 설치하고 시험한다
  await a.moveTo(SITES.find(([, o]) => o === site)![0]);
  await a.act('USE', site, { operation: 'install', item: `device:${deviceId}` });
  const test = (await a.inspect(site)).body.data.result.details.test;
  if (!test?.meets) throw new Error(`시험에서 조건을 채우지 못했다: ${JSON.stringify(test)}`);
  const record = a.clues('device_test').filter((c) => c.data.device_id === deviceId).at(-1)!;

  return { device_id: deviceId, design: { purpose, principle }, test_evidence: [record.id] };
}
