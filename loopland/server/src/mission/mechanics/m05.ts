// M05 새로운 장치 만들기 (제약 설계형, 창작). CONTENT_DESIGN.md 5절 M05.
// 문제 현장 셋 중 하나(시드). 장치는 작업대 앞에서 CREATE로 만들고(부품 속성의 합), 현장에 USE install 한 뒤 조사하면 시험 기록이 남는다.
// 정답이 하나가 아니다: 요구 조건(최소·최대)과 뼈대·동력만 맞으면 어떤 부품 조합이든 통과.
import type { ItemProps } from '../../../../shared/types.ts';
import { createRng } from '../../../../shared/rng.ts';
import type { Content } from '../../content/loader.ts';
import { registerMechanic, type Criterion, type MissionView } from './index.ts';

export const M05_PROBLEMS = ['lamp', 'bilge', 'winch'] as const;
export type Problem = (typeof M05_PROBLEMS)[number];
export const M05_SITE: Record<Problem, string> = { lamp: 'lighthouse_lamp', bilge: 'bilge_pump', winch: 'ferry_winch' };
export const M05_PROBLEM_OF: Record<string, Problem> = { lighthouse_lamp: 'lamp', bilge_pump: 'bilge', ferry_winch: 'winch' };

export type Prop = 'light' | 'pump' | 'pull' | 'seal' | 'power' | 'weight';
export const PROPS: Prop[] = ['light', 'pump', 'pull', 'seal', 'power', 'weight'];
export const PROP_NAME: Record<Prop, string> = { light: '빛', pump: '펌프', pull: '견인', seal: '밀봉', power: '동력', weight: '무게' };

export interface Requirement { prop: Prop; min?: number; max?: number }
/** 현장 요구 조건(CONTENT_DESIGN M05 표). 이 밖에 뼈대 1개 이상, 동력 ≥ 소비. */
export const M05_REQUIRE: Record<Problem, Requirement[]> = {
  lamp: [{ prop: 'light', min: 7 }, { prop: 'weight', max: 8 }],
  bilge: [{ prop: 'pump', min: 6 }, { prop: 'seal', min: 2 }, { prop: 'weight', max: 10 }],
  winch: [{ prop: 'pull', min: 6 }, { prop: 'weight', max: 9 }],
};

/** 문제별 시작 키트. 항구 보관함·고철 더미와 합쳐 설계가 여러 가지 나오도록 맞춘 묶음(풀이 수는 test/api/m05.test.ts가 확인). */
const KIT: Record<Problem, Record<string, number>> = {
  lamp: { glass_shard: 4, moth_dust: 2, amber_resin: 2 },
  bilge: { gear: 2, spring: 1, amber_resin: 2, moth_dust: 1, glass_shard: 2 },
  winch: { gear: 2, spring: 1, moth_dust: 1, glass_shard: 2 },
};
/** 시드마다 하나 더 들어가는 여분(넣기만 하므로 풀 수 있는 설계는 줄지 않는다) */
const BONUS = ['glass_shard', 'amber_resin', 'copper_coil'];

export interface M05Variant {
  problem: Problem;
  site: string;
  kit: Record<string, number>;
}

export function m05Variant(seed: number, globalFlags: string[] = []): M05Variant {
  const rng = createRng(seed, 'm05');
  const problem = rng.pick([...M05_PROBLEMS]);
  const kit = { ...KIT[problem] };
  const bonus = rng.pick(BONUS);
  kit[bonus] = (kit[bonus] ?? 0) + 1;
  // 유리숲 물길을 되찾았으면 물빛 유리가 키트에 들어간다(맑은 렌즈 재료)
  if (globalFlags.includes('forest.stream_restored')) kit.river_glass = 2;
  return { problem, site: M05_SITE[problem], kit };
}

export const m05 = (v: { session: { variant: Record<string, unknown> } }) => v.session.variant as unknown as M05Variant;

export interface DeviceStats extends Record<Prop, number> {
  /** 소비 동력 = (빛 + 펌프 + 견인) ÷ 3 올림 */
  power_need: number;
  frame: boolean;
}

/** 장치 부품이 될 수 있는 자원: 속성(빛·펌프·견인·밀봉·동력·무게) 중 하나라도 있는 것 */
export function isComponent(props: ItemProps | undefined): boolean {
  return !!props && PROPS.some((p) => (props[p] ?? 0) > 0);
}

export function deviceStats(content: Content, components: { item: string; quantity: number }[]): DeviceStats {
  const s = { light: 0, pump: 0, pull: 0, seal: 0, power: 0, weight: 0, power_need: 0, frame: false } as DeviceStats;
  for (const c of components) {
    const p = content.item(c.item).props ?? {};
    for (const k of PROPS) s[k] += (p[k] ?? 0) * c.quantity;
    if (p.frame) s.frame = true;
  }
  s.power_need = Math.ceil((s.light + s.pump + s.pull) / 3);
  return s;
}

export interface Shortfall { prop: Prop | 'frame'; need: string; have: number }

/** 요구 조건에 못 미치는 것 목록(비면 충족). */
export function shortfalls(problem: Problem, s: DeviceStats): Shortfall[] {
  const out: Shortfall[] = [];
  if (!s.frame) out.push({ prop: 'frame', need: '뼈대 1개 이상', have: 0 });
  for (const r of M05_REQUIRE[problem]) {
    if (r.min !== undefined && s[r.prop] < r.min) out.push({ prop: r.prop, need: `${r.min} 이상`, have: s[r.prop] });
    if (r.max !== undefined && s[r.prop] > r.max) out.push({ prop: r.prop, need: `${r.max} 이하`, have: s[r.prop] });
  }
  if (s.power < s.power_need) out.push({ prop: 'power', need: `소비 ${s.power_need} 이상`, have: s.power });
  return out;
}

export const requireText = (problem: Problem) =>
  M05_REQUIRE[problem].map((r) => `${PROP_NAME[r.prop]} ${r.min !== undefined ? `${r.min} 이상` : `${r.max} 이하`}`).join(', ');
export const statsText = (s: DeviceStats) =>
  `빛 ${s.light}, 펌프 ${s.pump}, 견인 ${s.pull}, 밀봉 ${s.seal}, 동력 ${s.power}(소비 ${s.power_need}), 무게 ${s.weight}${s.frame ? '' : ', 뼈대 없음'}`;
export const shortText = (l: Shortfall[]) =>
  l.map((f) => (f.prop === 'frame' ? '뼈대 없음' : `${PROP_NAME[f.prop]} ${f.have}(${f.need} 필요)`)).join(', ');

export interface DeviceContent {
  name: string;
  components: { item: string; quantity: number }[];
  stats: DeviceStats;
  purpose: string;
  principle: string;
  created_by: string;
  [k: string]: unknown;
}
export interface InstalledDevice { artifact_id: string; name: string; owner: string; stats: DeviceStats }

function device(v: MissionView, id: string): DeviceContent | null {
  const r = v.store.get<{ content: string }>('SELECT content FROM artifacts WHERE artifact_id = ? AND session_id = ? AND kind = ?', id, v.session.session_id, 'device');
  return r ? (JSON.parse(r.content) as DeviceContent) : null;
}

function siteState(v: MissionView): { installed_device: InstalledDevice | null; installs?: number; tests?: number } {
  const r = v.store.get<{ state: string }>('SELECT state FROM objects WHERE session_id = ? AND object_id = ?', v.session.session_id, m05(v).site);
  return r ? JSON.parse(r.state) : { installed_device: null };
}

/** 설계 기록은 공백을 빼고 10자 이상이어야 "썼다"고 본다(내용의 좋고 나쁨은 자동 판정하지 않는다). */
const written = (t: unknown) => typeof t === 'string' && t.replace(/\s/g, '').length >= 10;

registerMechanic('m05', {
  setup(_def, seed, globalFlags) {
    const variant = m05Variant(seed, globalFlags);
    return {
      variant: variant as unknown as Record<string, unknown>,
      light_phase: createRng(seed, 'm05:light').pick(['dawn', 'noon', 'dusk', 'night'] as const),
      world: {}, objects: {},
      inventory: Object.entries(variant.kit).map(([item, quantity]) => ({ item, quantity })),
    };
  },

  stagesMet(v) {
    const met = new Set<string>();
    const sid = v.session.session_id;
    if (v.teamClues.has('site_spec')) met.add('understand');
    const frames = [...v.content.items.values()].filter((i) => i.props?.frame).map((i) => i.id);
    const holdsFrame = v.store.all<{ item: string }>('SELECT item FROM resources WHERE session_id = ? AND quantity > 0', sid).some((r) => frames.includes(r.item));
    const built = !!v.store.get('SELECT 1 AS x FROM artifacts WHERE session_id = ? AND kind = ? LIMIT 1', sid, 'device');
    if (holdsFrame || built) met.add('design');
    if (built) met.add('build');
    if (v.teamClues.has('device_test')) met.add('test');
    return met;
  },

  evaluate(v, s) {
    const truth = m05(v);
    const id = String(s.answer.device_id);
    const d = device(v, id);
    const design = s.answer.design as { purpose: string; principle: string };
    const designOk = written(design.purpose) && written(design.principle);
    const designCrit: Criterion = {
      id: 'design', label: '설계 기록', result: designOk ? 'pass' : 'fail',
      note: designOk ? '목적과 작동 원리를 적었다' : '목적과 작동 원리를 각각 한 문장 이상(공백 빼고 10자 이상) 적어라',
    };
    if (!d) {
      return [
        { id: 'goal', label: '조건 충족', result: 'fail', note: '이 세션에서 만든 장치가 아니다. CREATE 결과의 device_id를 넣어라' },
        { id: 'test', label: '시험 수행', result: 'fail', note: '시험할 장치가 없다' },
        designCrit,
      ];
    }
    const short = shortfalls(truth.problem, d.stats);
    const installed = siteState(v).installed_device?.artifact_id === id;
    const testIds = [...s.evidenceTypes.entries()].filter(([, t]) => t === 'device_test').map(([cid]) => cid);
    const tested = testIds.some((cid) => {
      const r = v.store.get<{ data: string }>('SELECT data FROM discoveries WHERE discovery_id = ?', cid);
      const data = r ? JSON.parse(r.data) : {};
      return data.device_id === id && data.site === truth.site;
    });
    const req = M05_REQUIRE[truth.problem];
    const maxWeight = req.find((r) => r.prop === 'weight')?.max ?? 0;
    return [
      {
        id: 'goal', label: '조건 충족', result: short.length ? 'fail' : 'pass',
        note: short.length ? `요구 조건에 못 미친다: ${shortText(short)}` : `현장 요구 조건(${requireText(truth.problem)}, 뼈대, 동력)을 모두 만족한다`,
      },
      {
        id: 'test', label: '시험 수행', result: installed && tested ? 'pass' : 'fail',
        note: !installed ? '이 장치가 문제 현장에 설치돼 있지 않다' : !tested ? '이 장치를 현장에서 시험한 기록(device_test)이 증거에 없다' : '현장에 설치하고 시험 기록을 남겼다',
      },
      designCrit,
      {
        id: 'margin', label: '여유와 남은 부품', result: 'info',
        note: `무게 여유 ${maxWeight - d.stats.weight}, 동력 여유 ${d.stats.power - d.stats.power_need}, 부품 ${d.components.length}종 ${d.components.reduce((n, c) => n + c.quantity, 0)}개`,
      },
      { id: 'artifact', label: '결과물 조건', result: 'info', note: '통과하면 이 장치가 발견 갤러리에 전시되고 현장에 남는다' },
    ];
  },

  artifact(v, s) {
    const id = String(s.answer.device_id);
    const d = device(v, id)!;
    return { existing: id, content: { ...d, design: s.answer.design, site: m05(v).site, mission_id: 'm05', seed: v.session.seed, submitted_by: s.submitterId } };
  },

  afterPass(v, s, ctx) {
    const id = String(s.answer.device_id);
    const d = device(v, id)!;
    ctx.global.devices = [...(ctx.global.devices ?? []), {
      site: m05(v).site, artifact_id: id, name: d.name, session_id: ctx.sessionId, at: ctx.at, names: ctx.participantNames, stats: { ...d.stats },
    }];
  },
});
