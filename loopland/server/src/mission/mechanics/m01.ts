// M01 사라진 물길 (원인 추적형). CONTENT_DESIGN.md 5절 M01.
import { createRng } from '../../../../shared/rng.ts';
import { registerMechanic, type Criterion } from './index.ts';

export const M01_CAUSES = ['root_knot', 'shard_pile', 'mirror_misaligned'] as const;
const PATTERNS = [['E', 'S', 'E'], ['S', 'E', 'S'], ['E', 'E', 'S'], ['S', 'S', 'E']];
const DIRS = ['N', 'E', 'S', 'W'];

/** 원인별로 제출 증거에 있어야 하는 단서 유형 */
export const M01_EVIDENCE: Record<(typeof M01_CAUSES)[number], string[]> = {
  root_knot: ['root_trace'],
  shard_pile: ['pooling_mark'],
  mirror_misaligned: ['dark_sensor', 'beam_path'],
};

const CAUSE_LABEL: Record<string, string> = { root_knot: '뿌리 매듭', shard_pile: '유리 파편 더미', mirror_misaligned: '틀어진 거울 배열' };

registerMechanic('m01', {
  setup(_def, seed) {
    const rng = createRng(seed, 'm01');
    const cause = rng.pick(M01_CAUSES);
    const target = rng.pick(PATTERNS);
    const panels = [...target];
    let gateOpen = true;
    if (cause === 'mirror_misaligned') {
      const i = rng.int(0, 2);
      panels[i] = rng.pick(DIRS.filter((d) => d !== target[i]));
      gateOpen = false;
    }
    return {
      variant: { cause, mirror_target: target },
      light_phase: rng.pick(['dawn', 'noon', 'night'] as const),
      world: { flow: 'blocked' },
      objects: { mirror_array: { panels }, sluice_gate: { open: gateOpen }, root_knot: { dissolved: false } },
    };
  },

  stagesMet(v) {
    const cause = v.session.variant.cause as keyof typeof M01_EVIDENCE;
    const met = new Set<string>();
    if (v.teamClues.has('source_ok') && v.teamClues.has('flow_stop_point')) met.add('trace');
    if (M01_EVIDENCE[cause].every((t) => v.teamClues.has(t))) met.add('diagnose');
    if (v.sw.flow === 'restored') met.add('repair');
    return met;
  },

  evaluate(v, s) {
    const cause = v.session.variant.cause as keyof typeof M01_EVIDENCE;
    const need = M01_EVIDENCE[cause];
    const given = new Set(s.evidenceTypes.values());
    const missing = need.filter((t) => !given.has(t));
    const flowing = v.sw.flow === 'restored';
    const out: Criterion[] = [
      { id: 'goal', label: '목표 달성', result: flowing ? 'pass' : 'fail', note: flowing ? '물이 수로 끝까지 흐른다' : '수로에 아직 물이 흐르지 않는다' },
      {
        id: 'evidence', label: '증거 유효성', result: missing.length ? 'fail' : 'pass',
        note: missing.length ? `원인을 뒷받침하는 단서가 빠졌다 (${missing.length}종)` : `제출한 단서 ${s.evidenceTypes.size}개가 원인을 뒷받침한다`,
      },
      {
        id: 'cause', label: '원인 일치', result: s.answer.cause === cause ? 'pass' : 'fail',
        note: s.answer.cause === cause ? `${CAUSE_LABEL[cause]}` : '제출한 원인이 실제 원인과 다르다',
      },
    ];
    return out;
  },
});
