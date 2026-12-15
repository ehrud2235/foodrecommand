// M02 멈춰버린 항구 (조립 순서 추론형). CONTENT_DESIGN.md 5절 M02.
// 설치 순서는 시드로 6가지 중 하나. 크레인 명판과 정비 장부가 "X 다음 Y" 꼴의 제약을 하나씩 알려 주고, 둘을 합쳐야 순서가 정해진다.
import { createRng } from '../../../../shared/rng.ts';
import { usageStatsOf } from '../../interaction/kit.ts';
import { registerMechanic, type Criterion, type MissionView } from './index.ts';

export const M02_SLOTS = ['power', 'motion', 'control'] as const;
export type M02Slot = (typeof M02_SLOTS)[number];
/** 슬롯 → 들어가는 모듈(자원 id) */
export const M02_MODULE: Record<M02Slot, string> = { power: 'glow_cell', motion: 'gear_train', control: 'control_card' };
export const M02_SLOT_OF: Record<string, M02Slot> = { glow_cell: 'power', gear_train: 'motion', control_card: 'control' };
export const M02_SLOT_NAME: Record<M02Slot, string> = { power: '동력', motion: '구동', control: '제어' };

export interface M02Variant {
  order: M02Slot[];
  /** 크레인 명판과 장부가 알려 주는 "앞 → 뒤" 제약 */
  plate: [M02Slot, M02Slot];
  rule: [M02Slot, M02Slot];
}

export function m02Variant(seed: number): M02Variant {
  const rng = createRng(seed, 'm02');
  const order = rng.shuffle([...M02_SLOTS]);
  const pairs: [M02Slot, M02Slot][] = [[order[0], order[1]], [order[1], order[2]]];
  const plateFirst = rng.int(0, 1) === 0;
  return { order, plate: plateFirst ? pairs[0] : pairs[1], rule: plateFirst ? pairs[1] : pairs[0] };
}

export const m02 = (v: { session: { variant: Record<string, unknown> } }) => v.session.variant as unknown as M02Variant;

export type CraneState = {
  installed: M02Slot[];
  running: boolean;
  failed_installs: number;
};

function crane(v: MissionView): CraneState {
  const r = v.store.get<{ state: string }>('SELECT state FROM objects WHERE session_id = ? AND object_id = ?', v.session.session_id, 'cargo_crane');
  return r ? (JSON.parse(r.state) as CraneState) : { installed: [], running: false, failed_installs: 0 };
}

/** 팀 전체 인벤토리(참가자 합) */
function teamInventory(v: MissionView): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of v.store.all<{ item: string; n: number }>('SELECT item, SUM(quantity) AS n FROM resources WHERE session_id = ? GROUP BY item', v.session.session_id)) out[r.item] = Number(r.n);
  return out;
}

registerMechanic('m02', {
  setup(_def, seed) {
    return {
      variant: m02Variant(seed) as unknown as Record<string, unknown>,
      // 나방 가루는 밤에만 모인다. 시작은 밤이 아닌 위상에서(프리즘을 돌려야 한다).
      light_phase: createRng(seed, 'm02:light').pick(['dawn', 'noon', 'dusk'] as const),
      world: {},
      objects: {},
    };
  },

  stagesMet(v) {
    const met = new Set<string>();
    if (v.teamClues.has('slot_plate') && v.teamClues.has('maintenance_rule')) met.add('diagnose');
    const c = crane(v);
    const inv = teamInventory(v);
    const has = (slot: M02Slot) => c.installed.includes(slot) || (inv[M02_MODULE[slot]] ?? 0) > 0;
    // 부품 확보: 아직 만들지 않은 모듈마다 재료가 팀에 있다(구리 코일은 동력·제어가 함께 쓴다).
    const coilNeed = (has('power') ? 0 : 1) + (has('control') ? 0 : 1);
    const gathered = (inv.copper_coil ?? 0) >= coilNeed
      && (has('power') || (inv.moth_dust ?? 0) >= 1)
      && (has('motion') || ((inv.gear ?? 0) >= 2 && (inv.spring ?? 0) >= 1))
      && (has('control') || (inv.punch_card ?? 0) >= 1);
    if (gathered) met.add('gather');
    if (M02_SLOTS.every(has)) met.add('build');
    if (c.installed.length === 3) met.add('install');
    if (c.running) met.add('run');
    return met;
  },

  evaluate(v, s) {
    const c = crane(v);
    const order = s.answer.install_order as string[];
    const types = new Set(s.evidenceTypes.values());
    const missing = ['slot_plate', 'maintenance_rule'].filter((t) => !types.has(t));
    const stats = usageStatsOf(v.sw);
    const sameAsInstalled = c.installed.length === 3 && order.every((x, i) => x === c.installed[i]);
    const out: Criterion[] = [
      { id: 'goal', label: '목표 달성', result: c.running ? 'pass' : 'fail', note: c.running ? '크레인이 돌아간다' : '크레인이 아직 멈춰 있다' },
      {
        id: 'order', label: '설치 순서', result: sameAsInstalled ? 'pass' : 'fail',
        note: sameAsInstalled ? '제출한 순서가 실제 설치 순서와 같다' : '제출한 순서가 크레인에 설치된 순서와 다르다',
      },
      {
        id: 'evidence', label: '순서 근거', result: missing.length ? 'fail' : 'pass',
        note: missing.length ? `순서를 정하는 제약 단서가 빠졌다 (${missing.length}종)` : '두 제약 단서를 근거로 들었다',
      },
      { id: 'installs', label: '설치 시도', result: 'info', note: `잘못 끼워 튕겨 나온 횟수 ${c.failed_installs}, 고철로 만든 톱니 ${stats.crafted.gear ?? 0}개` },
    ];
    return out;
  },
});
