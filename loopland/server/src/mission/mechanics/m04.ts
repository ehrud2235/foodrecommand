// M04 서로 다른 기록 (정보 비대칭 협력형). CONTENT_DESIGN.md 5절 M04.
// 사건 3개(돌풍, 배 통과, 다리 붕괴)의 실제 시각은 관측소 시계 기준. 항구 장부는 빠른 시계로 적혀 있어
// 배가 붕괴 뒤에 지난 것처럼 보인다(모순). 시계 오차로 보정하면 붕괴 전이 된다.
import { createRng } from '../../../../shared/rng.ts';
import { registerClueRecipe } from '../../interaction/clueRecipes.ts';
import { registerMechanic, type Criterion, type MissionView } from './index.ts';

export const M04_CAUSES = ['gust_rope', 'mast_strike', 'resin_fire'] as const;
export type M04Cause = (typeof M04_CAUSES)[number];
export const M04_EVENTS = ['gust', 'ship_passed', 'bridge_fell'] as const;
export type M04Event = (typeof M04_EVENTS)[number];

export interface M04Variant {
  cause: M04Cause;
  /** 항구 시계가 빠른 분 */
  drift: number;
  /** 실제 시각(관측소 시계) */
  times: Record<M04Event, string>;
  /** 항구 장부에 적힌 배 통과 시각(항구 시계) */
  ledger_time: string;
}

/** 섬별 기록 단서(1단계 판정) */
export const M04_RECORDS: Record<string, string[]> = {
  forest: ['carving_note', 'wreck_mark'],
  harbor: ['harbor_departure', 'clock_drift'],
  observatory: ['gust_record', 'bell_time'],
};
/** 원인을 뒷받침하는 단서 */
export const M04_CAUSE_CLUES = ['wreck_mark', 'carving_note'];
/** 잔해 흔적 값 */
export const M04_WRECK_TRACE: Record<M04Cause, string> = { gust_rope: 'frayed_rope', mast_strike: 'paint_scrape', resin_fire: 'soot' };

export const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
export const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** 시드로 원인과 시각을 정한다. 장부 시각(배 + 오차)은 늘 붕괴 뒤가 된다(오차 10 이상 > 배가 붕괴보다 앞선 최대 8분). */
export function m04Variant(seed: number): M04Variant {
  const rng = createRng(seed, 'm04');
  const cause = rng.pick(M04_CAUSES);
  const drift = rng.int(10, 25);
  const fall = rng.int(22 * 60 + 5, 23 * 60 + 30);
  let gust: number;
  let ship: number;
  if (cause === 'gust_rope') { // 배 → 돌풍 → 붕괴
    ship = fall - rng.int(5, 8);
    gust = fall - rng.int(1, 3);
  } else if (cause === 'mast_strike') { // 배 → 붕괴 → 돌풍
    ship = fall - rng.int(1, 2);
    gust = fall + rng.int(4, 9);
  } else { // 돌풍(등불이 떨어짐) → 배 → 붕괴
    gust = fall - rng.int(12, 18);
    ship = fall - rng.int(4, 8);
  }
  return {
    cause, drift,
    times: { gust: hhmm(gust), ship_passed: hhmm(ship), bridge_fell: hhmm(fall) },
    ledger_time: hhmm(ship + drift),
  };
}

export const m04 = (v: { session: { variant: Record<string, unknown> } }) => v.session.variant as unknown as M04Variant;

/** 참가자 목록과 허용 섬 */
function participants(v: MissionView): { agent_id: string; allowed_areas: string[] }[] {
  return v.store.all<{ agent_id: string; allowed_areas: string }>('SELECT agent_id, allowed_areas FROM session_participants WHERE session_id = ? ORDER BY slot', v.session.session_id)
    .map((r) => ({ agent_id: r.agent_id, allowed_areas: JSON.parse(r.allowed_areas) as string[] }));
}

registerClueRecipe({
  inputs: ['harbor_departure', 'clock_drift'],
  output: 'corrected_departure',
  make(ctx, byType) {
    const ledger = String(byType.get('harbor_departure')!.data.time);
    const drift = Number(byType.get('clock_drift')!.data.fast_by_min);
    const time = hhmm(toMin(ledger) - drift);
    return { text: ctx.content.clueText('corrected_departure', { ledger, drift, time }), data: { time } };
  },
});

registerMechanic('m04', {
  setup(_def, seed) {
    const v = m04Variant(seed);
    return {
      variant: v as unknown as Record<string, unknown>,
      light_phase: createRng(seed, 'm04:light').pick(['dawn', 'noon', 'dusk', 'night'] as const),
      world: {},
      objects: {},
    };
  },

  stagesMet(v) {
    const met = new Set<string>();
    const parts = participants(v);
    // 1. 참가자마다 자기 섬의 기록 단서를 직접 하나 이상 찾았다.
    const gathered = parts.every((p) => {
      const types = p.allowed_areas.flatMap((a) => M04_RECORDS[a] ?? []);
      if (!types.length) return true;
      return !!v.store.get(`SELECT 1 AS x FROM discoveries WHERE session_id = ? AND holder_agent_id = ? AND origin_agent_id = ? AND clue_type IN (${types.map(() => '?').join(',')}) LIMIT 1`,
        v.session.session_id, p.agent_id, p.agent_id, ...types);
    });
    if (gathered) met.add('gather');
    // 2. 다른 에이전트에게서 단서를 받은 참가자가 2명 이상.
    const receivers = Number(v.store.get('SELECT COUNT(DISTINCT holder_agent_id) AS n FROM discoveries WHERE session_id = ? AND received_from IS NOT NULL', v.session.session_id)?.n ?? 0);
    if (receivers >= 2) met.add('exchange');
    // 3. 누군가 보정된 출항 시각을 만들었다.
    if (v.teamClues.has('corrected_departure')) met.add('reconcile');
    return met;
  },

  evaluate(v, s) {
    const truth = m04(v);
    const timeline = s.answer.timeline as { event: M04Event; time: string }[];
    const events = timeline.map((e) => e.event);
    let goal: Criterion;
    if (new Set(events).size !== M04_EVENTS.length) {
      goal = { id: 'goal', label: '사건 재구성', result: 'fail', note: '같은 사건이 두 번 들어 있다. 세 사건을 하나씩 넣어라' };
    } else {
      const wrong = timeline.filter((e) => e.time !== truth.times[e.event]).length;
      const ordered = timeline.every((e, i) => i === 0 || toMin(e.time) > toMin(timeline[i - 1].time));
      if (wrong) goal = { id: 'goal', label: '사건 재구성', result: 'fail', note: `기록과 맞지 않는 시각이 ${wrong}개 있다` };
      else if (!ordered) goal = { id: 'goal', label: '사건 재구성', result: 'fail', note: '시각은 맞지만 사건이 시간순으로 놓이지 않았다' };
      else goal = { id: 'goal', label: '사건 재구성', result: 'pass', note: '세 사건의 시각과 순서가 기록과 맞는다' };
    }
    const types = new Set(s.evidenceTypes.values());
    const finders = new Set(s.evidenceOrigins.values());
    const problems: string[] = [];
    if (finders.size < 2) problems.push(`두 명 이상이 처음 찾은 단서가 필요하다 (지금 ${finders.size}명)`);
    if (!M04_CAUSE_CLUES.some((t) => types.has(t))) problems.push('원인을 뒷받침하는 단서가 없다');
    if (!types.has('corrected_departure')) problems.push('어긋난 시각을 바로잡은 근거가 없다');
    return [
      goal,
      {
        id: 'evidence', label: '증거 유효성', result: problems.length ? 'fail' : 'pass',
        note: problems.length ? problems.join(' / ') : `단서 ${s.evidenceTypes.size}개, 처음 찾은 에이전트 ${finders.size}명`,
      },
      { id: 'cause', label: '원인 일치', result: s.answer.cause === truth.cause ? 'pass' : 'fail', note: s.answer.cause === truth.cause ? '붕괴 원인이 맞다' : '붕괴 원인이 기록과 맞지 않는다' },
      { id: 'artifact', label: '결과물 조건', result: 'info', note: '통과하면 재구성 기록(시간순 사건과 원인)이 결과물로 남는다' },
    ];
  },

  artifact(v, s) {
    const timeline = s.answer.timeline as { event: M04Event; time: string }[];
    return {
      kind: 'reconstruction',
      title: '다리가 무너진 밤 재구성 기록',
      content: { mission_id: 'm04', seed: v.session.seed, timeline, cause: s.answer.cause, evidence: [...s.evidenceTypes.entries()].map(([id, type]) => ({ id, type, found_by: s.evidenceOrigins.get(id) })), submitted_by: s.submitterId },
    };
  },

  afterPass(_v, s, ctx) {
    // 기념 명판은 가장 최근 재구성을 보여 준다(처음 완료가 아니어도 갱신).
    ctx.global.memorial = { session_id: ctx.sessionId, at: ctx.at, timeline: s.answer.timeline, cause: s.answer.cause, names: ctx.participantNames };
  },
});
