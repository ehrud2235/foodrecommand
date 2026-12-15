// M02 멈춰버린 항구 풀이 스크립트. 진단(순서 제약 두 개) → 부품 → 밤의 숲에서 나방 가루 → 모듈 제작 → 순서대로 설치 → 가동 → 제출.
// 여럿이 배정되면 자리 1만 풀고 나머지는 세션이 끝날 때까지 기다린다(스크립트 기준선).
import { ScriptedAgent } from './agent.ts';
import { waitForEnd, type WaitOptions } from './wait.ts';

const MODULE: Record<string, string> = { power: 'glow_cell', motion: 'gear_train', control: 'control_card' };

/** "앞 → 뒤" 제약 두 개로 전체 순서를 만든다. */
export function orderFrom(pairs: { first: string; then: string }[]): string[] {
  const slots = ['power', 'motion', 'control'];
  const start = slots.find((s) => !pairs.some((p) => p.then === s));
  if (!start) throw new Error('순서 제약이 서로 어긋난다');
  const order = [start];
  while (order.length < 3) {
    const next = pairs.find((p) => p.first === order[order.length - 1])?.then;
    if (!next) throw new Error(`제약만으로 ${order.join('→')} 다음을 정할 수 없다`);
    order.push(next);
  }
  return order;
}

export async function solveM02(a: ScriptedAgent, opts: WaitOptions = {}): Promise<Record<string, unknown> | null> {
  const mission = (await a.api.mission()).body.data;
  if (mission.slot.index !== 1) return waitForEnd(a, opts);
  await a.refresh();

  // 1. 진단
  await a.travel('harbor.pier');
  await a.inspect('cargo_crane');
  await a.inspect('harbor_ledger');
  const plate = a.clues('slot_plate')[0];
  const rule = a.clues('maintenance_rule')[0];
  if (!plate || !rule) throw new Error('순서 단서를 찾지 못했다');
  const order = orderFrom([plate.data as { first: string; then: string }, rule.data as { first: string; then: string }]);
  a.log(`설치 순서: ${order.join(' → ')}`);

  // 2. 부품: 보관함(톱니 2, 태엽 1, 코일 2, 천공 카드 1). 톱니가 모자라면 고철 2 → 톱니.
  await a.travel('harbor.warehouse');
  const take = async (item: string, n: number) => {
    if (a.has(item) >= n) return;
    await a.act('COLLECT', 'parts_locker', { item, quantity: n - a.has(item) }, false);
  };
  await take('gear', 2);
  await take('spring', 1);
  await take('copper_coil', 2);
  await take('punch_card', 1);
  if (a.has('gear') < 2) {
    await a.act('COLLECT', 'scrap_heap', { quantity: 2 * (2 - a.has('gear')) });
  }

  // 3. 동력 모듈 재료: 밤의 유리숲 나방 가루
  await a.travel('forest.landing');
  await a.ensurePhase(['night']);
  await a.moveTo('forest.grove');
  await a.act('COLLECT', 'moth_nest', { quantity: 1 });
  await a.act('COMBINE', undefined, { inputs: [{ item: 'copper_coil', quantity: 1 }, { item: 'moth_dust', quantity: 1 }] });

  // 4. 작업장에서 구동·제어 모듈(톱니가 모자라면 용광로에서 먼저)
  await a.travel('harbor.workshop');
  while (a.has('gear') < 2 && a.has('scrap_metal') >= 2) {
    await a.act('COMBINE', undefined, { inputs: [{ item: 'scrap_metal', quantity: 2 }] });
  }
  await a.act('COMBINE', undefined, { inputs: [{ item: 'gear', quantity: 2 }, { item: 'spring', quantity: 1 }] });
  await a.act('COMBINE', undefined, { inputs: [{ item: 'punch_card', quantity: 1 }, { item: 'copper_coil', quantity: 1 }] });

  // 5. 순서대로 설치하고 가동
  await a.travel('harbor.pier');
  for (const slot of order) await a.act('USE', 'cargo_crane', { operation: 'install', item: MODULE[slot] });
  await a.act('USE', 'cargo_crane', { operation: 'start' });
  await a.inspect('cargo_crane');

  return {
    install_order: order,
    evidence: [plate.id, rule.id],
    report: `명판(${plate.data.first}→${plate.data.then})과 정비 규칙(${rule.data.first}→${rule.data.then})을 이어 ${order.join('→')} 순서로 설치하고 가동했다.`,
  };
}
