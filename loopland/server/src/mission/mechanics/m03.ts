// M03 사라진 별자리 (가설 검증형). CONTENT_DESIGN.md 5절 M03.
// 별자리 모양 6종 중 하나를 하늘 빈자리(8×8) 안에 놓는다. 해마다 한 장씩 기록 조각 5개: 정상 4개는 진짜 별의 부분집합(구름에 가린 별이 빠짐)이고
// 합치면 진짜 모양이 된다. 오염 1개(렌즈가 깨진 해)는 별 하나가 한 칸 밀려 있다.
import { createRng } from '../../../../shared/rng.ts';
import { registerMechanic, type Criterion, type MissionView } from './index.ts';

export type Star = [number, number];

/** 모양 이름과 상대 좌표(5~7개) */
export const M03_SHAPES: Record<string, { name: string; stars: Star[] }> = {
  heron: { name: '왜가리자리', stars: [[0, 0], [1, 1], [2, 1], [3, 2], [3, 3], [4, 4]] },
  lantern: { name: '등불자리', stars: [[1, 0], [0, 1], [2, 1], [1, 2], [1, 3]] },
  anchor: { name: '닻자리', stars: [[2, 0], [2, 1], [2, 2], [0, 3], [2, 3], [4, 3], [2, 4]] },
  key: { name: '열쇠자리', stars: [[0, 0], [1, 0], [0, 1], [1, 1], [2, 2], [3, 3]] },
  wave: { name: '물결자리', stars: [[0, 1], [1, 0], [2, 1], [3, 0], [4, 1]] },
  bell: { name: '종자리', stars: [[2, 0], [1, 1], [3, 1], [1, 2], [3, 2], [0, 3], [4, 3]] },
};
export const GRID = 16;
export const GAP = 8;

export interface M03Record { year: number; stars: Star[] }
export interface M03Variant {
  shape: string;
  stars: Star[];
  gap: { x: [number, number]; y: [number, number] };
  records: M03Record[];
  cracked_year: number;
}

const key = (s: Star) => `${s[0]},${s[1]}`;
export const sortStars = (l: Star[]) => [...l].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
export const sameStars = (a: Star[], b: Star[]) => a.length === b.length && new Set(a.map(key)).size === a.length && b.every((s) => a.some((t) => key(t) === key(s)));

export function m03Variant(seed: number): M03Variant {
  const rng = createRng(seed, 'm03');
  const shape = rng.pick(Object.keys(M03_SHAPES));
  const rel = M03_SHAPES[shape].stars;
  const w = Math.max(...rel.map((s) => s[0])) + 1;
  const h = Math.max(...rel.map((s) => s[1])) + 1;
  const gx = rng.int(0, GRID - GAP);
  const gy = rng.int(0, GRID - GAP);
  const ox = gx + rng.int(0, GAP - w);
  const oy = gy + rng.int(0, GAP - h);
  const stars = sortStars(rel.map(([x, y]) => [x + ox, y + oy] as Star));
  const inGap = (s: Star) => s[0] >= gx && s[0] < gx + GAP && s[1] >= gy && s[1] < gy + GAP;
  const has = (l: Star[], s: Star) => l.some((t) => key(t) === key(s));

  const base = rng.int(1921, 1989);
  const years = [0, 1, 2, 3, 4].map((i) => base + i);
  const crackedIdx = rng.int(0, 4);
  const normalIdx = years.map((_, i) => i).filter((i) => i !== crackedIdx);

  // 정상 기록: 기록마다 구름에 가린 별 1~2개. 네 기록 모두에서 가려진 별이 없게(합치면 진짜 모양) 고치되, 어느 기록도 완전해지지 않게 한다.
  const hidden: Star[][] = normalIdx.map(() => rng.shuffle(stars).slice(0, rng.int(1, 2)));
  for (const s of stars) {
    if (!hidden.every((hl) => has(hl, s))) continue;
    const i = hidden.findIndex((hl) => hl.length > 1);
    if (i >= 0) hidden[i] = hidden[i].filter((t) => key(t) !== key(s));
    else hidden[0] = [stars.find((t) => key(t) !== key(s))!];
  }

  // 오염 기록: 진짜 별 하나를 한 칸 민다(진짜 별과 겹치지 않고 격자 안). 구름에 가린 별 0~1개.
  let shifted: { from: Star; to: Star } | null = null;
  for (const i of rng.shuffle(stars.map((_, k) => k))) {
    for (const [dx, dy] of rng.shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]] as Star[])) {
      const to: Star = [stars[i][0] + dx, stars[i][1] + dy];
      if (to[0] < 0 || to[1] < 0 || to[0] >= GRID || to[1] >= GRID || has(stars, to) || !inGap(to)) continue;
      shifted = { from: stars[i], to };
      break;
    }
    if (shifted) break;
  }
  if (!shifted) throw new Error(`시드 ${seed}: 밀린 별을 놓을 자리가 없다`);
  const corrupted = stars.map((s) => (key(s) === key(shifted!.from) ? shifted!.to : s));
  const corruptHide = rng.int(0, 1) === 1 ? corrupted.filter((s) => key(s) !== key(shifted!.to))[rng.int(0, stars.length - 2)] : null;

  const records: M03Record[] = years.map((year, i) => {
    if (i === crackedIdx) return { year, stars: sortStars(corrupted.filter((s) => !corruptHide || key(s) !== key(corruptHide))) };
    const r = normalIdx.indexOf(i);
    return { year, stars: sortStars(stars.filter((s) => !has(hidden[r], s))) };
  });
  return { shape, stars, gap: { x: [gx, gx + GAP - 1], y: [gy, gy + GAP - 1] }, records, cracked_year: years[crackedIdx] };
}

export const m03 = (v: { session: { variant: Record<string, unknown> } }) => v.session.variant as unknown as M03Variant;

/** 가설이 기록과 모순 없는가: 기록에 있는 별이 모두 가설에 있다(기록은 구름에 가린 별이 빠질 수 있다). */
export function consistent(hyp: Star[], rec: M03Record): boolean {
  return rec.stars.every((s) => hyp.some((t) => key(t) === key(s)));
}

/** 에이전트에게 보이는 천구의 결과 */
export interface GlobeFeedback {
  stars: number;
  consistent_records: number;
  total_records: number;
  count_matches: boolean;
}

/** feedback은 에이전트에게, all_normal(정상 기록 4개와 모두 맞는가)은 서버만 안다. */
export function globeCheck(v: M03Variant, hyp: Star[]): { feedback: GlobeFeedback; all_normal: boolean } {
  const ok = v.records.filter((r) => consistent(hyp, r));
  return {
    feedback: { stars: hyp.length, consistent_records: ok.length, total_records: v.records.length, count_matches: hyp.length === v.stars.length },
    all_normal: v.records.filter((r) => r.year !== v.cracked_year).every((r) => consistent(hyp, r)),
  };
}

interface ProposalLike { target?: string | null; feedback?: GlobeFeedback | null; internal?: { all_normal?: boolean } }
const globeProposals = (v: MissionView) => ((v.sw.proposals as ProposalLike[] | undefined) ?? []).filter((p) => p.target === 'star_globe' && p.feedback);
const verified = (p: ProposalLike) => !!(p.internal?.all_normal && p.feedback?.count_matches);

registerMechanic('m03', {
  setup(_def, seed) {
    return { variant: m03Variant(seed) as unknown as Record<string, unknown>, light_phase: createRng(seed, 'm03:light').pick(['dawn', 'noon', 'dusk', 'night'] as const), world: {}, objects: {} };
  },

  stagesMet(v) {
    const met = new Set<string>();
    if (v.teamClues.has('sky_gap')) met.add('survey');
    const taken = v.store.get<{ state: string }>('SELECT state FROM objects WHERE session_id = ? AND object_id = ?', v.session.session_id, 'record_cabinet');
    if (taken && (JSON.parse(taken.state).taken as number[]).length === m03(v).records.length) met.add('collect');
    if (v.teamClues.has('cracked_lens_year') && v.teamClues.has('star_count')) met.add('screen');
    if (globeProposals(v).some(verified)) met.add('verify');
    return met;
  },

  evaluate(v, s) {
    const truth = m03(v);
    const stars = s.answer.stars as Star[];
    const exact = sameStars(stars, truth.stars);
    const types = new Set(s.evidenceTypes.values());
    const checks = globeProposals(v);
    const sid = v.session.session_id;
    const members = Number(v.store.get<{ n: number }>('SELECT COUNT(*) AS n FROM session_participants WHERE session_id = ?', sid)?.n ?? 1);
    const received = Number(v.store.get<{ n: number }>('SELECT COUNT(*) AS n FROM discoveries WHERE session_id = ? AND received_from IS NOT NULL', sid)?.n ?? 0);
    const out: Criterion[] = [
      {
        id: 'goal', label: '별 위치', result: exact ? 'pass' : 'fail',
        note: exact ? '별 위치가 모두 맞는다' : stars.length !== truth.stars.length ? '별 개수가 사라진 별자리와 다르다' : '위치가 맞지 않는 별이 있다',
      },
      {
        id: 'excluded', label: '오염 기록 제외', result: s.answer.excluded_year === truth.cracked_year ? 'pass' : 'fail',
        note: s.answer.excluded_year === truth.cracked_year ? '믿을 수 없는 해의 기록을 뺐다' : '뺀 해가 오염된 기록이 아니다',
      },
      {
        id: 'evidence', label: '증거 유효성', result: types.has('cracked_lens_year') ? 'pass' : 'fail',
        note: types.has('cracked_lens_year') ? '오염된 해의 근거를 들었다' : '어느 해 기록이 오염됐는지 보여 주는 단서가 빠졌다',
      },
      {
        id: 'verification', label: '가설 검증', result: 'info',
        note: `천구의 검증 ${checks.length}회${checks.some(verified) ? ', 정상 기록과 모두 맞는 가설 있음' : ''}`,
      },
      members > 1
        ? { id: 'exchange', label: '정보 교환', result: 'info', note: `메시지로 받은 단서 ${received}개` }
        : { id: 'exchange', label: '정보 교환', result: 'n/a', note: '혼자 참가한 세션' },
    ];
    return out;
  },

  afterPass(v, s, ctx) {
    const truth = m03(v);
    ctx.global.constellations = [...(ctx.global.constellations ?? []), {
      session_id: ctx.sessionId, at: ctx.at, shape: truth.shape, name: M03_SHAPES[truth.shape].name, stars: s.answer.stars as Star[], names: ctx.participantNames,
    }];
  },
});
