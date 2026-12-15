// 유리숲 오브젝트. 빛의 위상(D-17), 거울 배열, 수문, 물길. M01 변형(막힌 원인)은 세션 variant.cause.
import type { LightPhase } from '../../../../shared/types.ts';
import { M04_CAUSES, M04_EVENTS, M04_WRECK_TRACE, m04 } from '../../mission/mechanics/m04.ts';
import { GameError } from '../../../../shared/errors.ts';
import { WorldEngine } from '../../world/world.ts';
import { DIR_NAME, PHASE_NAME, notMet, type Ctx } from '../kit.ts';
import { registerObject } from './index.ts';
import { josa } from '../../../../shared/korean.ts';

export type M01Cause = 'root_knot' | 'shard_pile' | 'mirror_misaligned';
const LIT: LightPhase[] = ['dawn', 'noon'];

/** M01 세션이면 막힌 원인, 아니면 null(다른 미션에서는 숲에 막힌 곳이 없다). */
export function m01Cause(ctx: Ctx): M01Cause | null {
  return ctx.missionId === 'm01' ? (ctx.variant.cause as M01Cause) : null;
}

function mirrorTarget(ctx: Ctx): string[] | null {
  return ctx.missionId === 'm01' ? (ctx.variant.mirror_target as string[]) : null;
}

/** 지금 물이 수로 끝까지 흐르는가. M01이 아니면 전역 복구 여부를 따른다. */
export function flowRestored(ctx: Ctx): boolean {
  if (ctx.missionId !== 'm01') return ctx.global.flags.includes('forest.stream_restored');
  return ctx.sw.flow === 'restored';
}

/** 숲 상태가 바뀐 뒤 부른다: 감광판에 빛이 닿으면 수문이 열리고, 막힌 곳이 없으면 물이 흐른다. */
export function updateForest(ctx: Ctx): void {
  const cause = m01Cause(ctx);
  if (!cause) return;
  const gate = ctx.obj<{ open: boolean }>('sluice_gate');
  const panels = ctx.obj<{ panels: string[] }>('mirror_array').panels;
  const aligned = panels.join() === mirrorTarget(ctx)!.join();
  if (!gate.open && aligned && LIT.includes(ctx.phase())) {
    ctx.setObj('sluice_gate', { open: true, opened_by_fix: true });
    ctx.change('session', 'sluice_gate.open', ctx.t('sluice_gate', 'opened'));
  }
  if (ctx.sw.flow === 'restored') return;
  const knotOk = cause !== 'root_knot' || ctx.obj('root_knot').dissolved === true;
  const shardsOk = cause !== 'shard_pile' || Number(ctx.obj('shard_pile').remaining) === 0;
  if (ctx.obj<{ open: boolean }>('sluice_gate').open && knotOk && shardsOk) {
    ctx.sw.flow = 'restored';
    ctx.change('session', 'forest.flow', ctx.t('channel_bed', 'restored'));
  }
}

function firstWrongPanel(panels: string[], target: string[]): number {
  return panels.findIndex((p, i) => p !== target[i]);
}

registerObject('sun_prism', {
  texts: ['inspect', 'rotate'],
  operations: [{ operation: 'rotate', description: '숲의 빛을 다음 위상으로 바꾼다(새벽 → 정오 → 황혼 → 밤 → 새벽)' }],
  inspect(ctx) {
    ctx.out.summary = ctx.t('sun_prism', 'inspect', { phase: PHASE_NAME[ctx.phase()] });
    ctx.out.details.light_phase = ctx.phase();
  },
  use(ctx, _obj, params) {
    if (params.operation !== 'rotate') throw badOperation('sun_prism', ['rotate']);
    const from = ctx.phase();
    const to = WorldEngine.nextPhase(from);
    ctx.setPhase(to);
    ctx.out.summary = ctx.t('sun_prism', 'rotate', { from: PHASE_NAME[from], to: PHASE_NAME[to] });
    ctx.out.details.light_phase = to;
    ctx.change('session', 'light_phase', `숲의 빛이 ${josa(PHASE_NAME[to], '으로')} 바뀌었다.`);
    updateForest(ctx);
  },
});

registerObject('wayfinder_post', {
  texts: ['inspect', ...M04_CAUSES.map((c) => `carving_${c}`)],
  inspect(ctx) {
    ctx.out.summary = ctx.t('wayfinder_post', 'inspect');
    if (ctx.missionId === 'm01') {
      ctx.discover('route_sketch', ctx.out.summary, { path: ['forest.spring', 'forest.sluice', 'forest.channel', 'forest.landing'] }, 'wayfinder_post');
    }
    if (ctx.missionId === 'm04') {
      const carving = ctx.t('wayfinder_post', `carving_${m04(ctx).cause}`);
      ctx.out.summary = `${ctx.out.summary} ${carving}`;
      ctx.discover('carving_note', carving, {}, 'wayfinder_post');
    }
  },
});

registerObject('bridge_debris', {
  texts: ['inspect', ...M04_CAUSES.map((c) => `wreck_${c}`)],
  inspect(ctx) {
    if (ctx.missionId !== 'm04') {
      ctx.out.summary = ctx.t('bridge_debris', 'inspect');
      return;
    }
    const cause = m04(ctx).cause;
    ctx.out.summary = ctx.t('bridge_debris', `wreck_${cause}`);
    ctx.out.details.trace = M04_WRECK_TRACE[cause];
    ctx.discover('wreck_mark', ctx.out.summary, { trace: M04_WRECK_TRACE[cause] }, 'bridge_debris');
  },
});

registerObject('bridge_memorial', {
  texts: ['inspect', ...M04_EVENTS.map((e) => `event_${e}`), ...M04_CAUSES.map((c) => `cause_${c}`)],
  inspect(ctx, obj) {
    const m = ctx.global.memorial as { timeline: { event: string; time: string }[]; cause: string; names: string[] } | null | undefined;
    if (!m) {
      ctx.out.summary = obj.description;
      return;
    }
    ctx.out.summary = ctx.t('bridge_memorial', 'inspect', {
      timeline: m.timeline.map((e) => `${e.time} ${ctx.t('bridge_memorial', `event_${e.event}`)}`).join(' → '),
      cause: ctx.t('bridge_memorial', `cause_${m.cause}`),
      names: m.names.join(', '),
    });
    ctx.out.details.memorial = m;
  },
});

registerObject('mirror_array', {
  texts: ['beam_ok', 'beam_off', 'no_beam', 'set_panel', 'same_panel'],
  operations: [{ operation: 'set_panel', params: { panel: '1~3', facing: 'N | E | S | W' }, description: '패널 하나의 방향을 바꾼다' }],
  inspect(ctx) {
    const panels = ctx.obj<{ panels: string[] }>('mirror_array').panels;
    const shown = panels.map((p, i) => `${i + 1}:${p}`).join(' ');
    ctx.out.details.panels = panels;
    if (!LIT.includes(ctx.phase())) {
      ctx.out.summary = ctx.t('mirror_array', 'no_beam', { panels: shown });
      return;
    }
    const target = mirrorTarget(ctx) ?? panels;
    const i = firstWrongPanel(panels, target);
    if (i < 0) {
      ctx.out.summary = ctx.t('mirror_array', 'beam_ok', { panels: shown });
      return;
    }
    ctx.out.summary = ctx.t('mirror_array', 'beam_off', { panel: i + 1, wrong: DIR_NAME[panels[i]], right: DIR_NAME[target[i]], panels: shown });
    ctx.discover('beam_path', ctx.out.summary, { panel: i + 1, facing: panels[i], should_face: target[i] }, 'mirror_array');
  },
  use(ctx, _obj, params) {
    if (params.operation !== 'set_panel') throw badOperation('mirror_array', ['set_panel']);
    if (typeof params.panel !== 'number' || typeof params.facing !== 'string') {
      throw new GameError('INVALID_REQUEST', 'set_panel에는 panel(1~3)과 facing(N, E, S, W)이 필요하다.', undefined,
        { errors: [{ path: '/params', problem: 'panel, facing 필수' }] });
    }
    const panels = [...ctx.obj<{ panels: string[] }>('mirror_array').panels];
    const vars = { panel: params.panel, facing: DIR_NAME[params.facing] };
    if (panels[params.panel - 1] === params.facing) {
      ctx.out.summary = ctx.t('mirror_array', 'same_panel', vars);
      return;
    }
    panels[params.panel - 1] = params.facing;
    ctx.setObj('mirror_array', { panels });
    ctx.out.summary = ctx.t('mirror_array', 'set_panel', vars);
    ctx.out.details.panels = panels;
    updateForest(ctx);
  },
});

registerObject('moth_nest', {
  texts: ['inspect_night', 'inspect_day', 'collect', 'need_night', 'need_night_hint', 'empty'],
  inspect(ctx) {
    ctx.out.summary = ctx.phase() === 'night'
      ? ctx.t('moth_nest', 'inspect_night', { remaining: Number(ctx.obj('moth_nest').remaining) })
      : ctx.t('moth_nest', 'inspect_day');
  },
  collect(ctx, obj, quantity) {
    if (ctx.phase() !== 'night') throw notMet(ctx.t('moth_nest', 'need_night'), ctx.t('moth_nest', 'need_night_hint'), { phase: ['night'] });
    const n = ctx.collectFrom(obj, 'remaining', 'moth_dust', quantity);
    ctx.out.summary = ctx.t('moth_nest', 'collect', { n });
  },
});

registerObject('dew_spring', {
  texts: ['inspect', 'inspect_dawn', 'inspect_other', 'collect', 'need_dawn', 'need_dawn_hint', 'empty'],
  inspect(ctx) {
    const base = ctx.t('dew_spring', 'inspect');
    const extra = ctx.phase() === 'dawn'
      ? ctx.t('dew_spring', 'inspect_dawn', { remaining: Number(ctx.obj('dew_spring').remaining) })
      : ctx.t('dew_spring', 'inspect_other');
    ctx.out.summary = `${base} ${extra}`;
    if (ctx.missionId === 'm01') ctx.discover('source_ok', base, { source: 'normal' }, 'dew_spring');
  },
  collect(ctx, obj, quantity) {
    if (ctx.phase() !== 'dawn') throw notMet(ctx.t('dew_spring', 'need_dawn'), ctx.t('dew_spring', 'need_dawn_hint'), { phase: ['dawn'] });
    const n = ctx.collectFrom(obj, 'remaining', 'dew_water', quantity);
    ctx.out.summary = ctx.t('dew_spring', 'collect', { n });
  },
});

registerObject('resin_tree', {
  texts: ['inspect', 'collect', 'empty'],
  inspect(ctx) {
    ctx.out.summary = ctx.t('resin_tree', 'inspect', { remaining: Number(ctx.obj('resin_tree').remaining) });
  },
  collect(ctx, obj, quantity) {
    const n = ctx.collectFrom(obj, 'remaining', 'amber_resin', quantity);
    ctx.out.summary = ctx.t('resin_tree', 'collect', { n });
  },
});

registerObject('star_stair', {
  texts: ['inspect_closed', 'inspect_open'],
  inspect(ctx) {
    const open = ctx.global.flags.includes('observatory.constellation_restored');
    ctx.out.summary = ctx.t('star_stair', open ? 'inspect_open' : 'inspect_closed');
  },
});

registerObject('sluice_gate', {
  texts: ['open_dry', 'open_flowing', 'closed_dark', 'closed_lowlight', 'dusk_root', 'dusk_noroot', 'use_refused', 'use_refused_hint', 'opened', 'sensor_was_dark'],
  inspect(ctx) {
    const cause = m01Cause(ctx);
    const gate = ctx.obj<{ open: boolean; opened_by_fix?: boolean }>('sluice_gate');
    const lit = LIT.includes(ctx.phase());
    const parts: string[] = [];
    if (!gate.open) {
      parts.push(ctx.t('sluice_gate', lit ? 'closed_dark' : 'closed_lowlight'));
      if (lit) ctx.discover('dark_sensor', parts[0], { sensor: 'dark' }, 'sluice_gate');
    } else if (cause === 'root_knot' && ctx.obj('root_knot').dissolved !== true) {
      parts.push(ctx.t('sluice_gate', 'open_dry'));
    } else {
      parts.push(ctx.t('sluice_gate', 'open_flowing'));
      if (gate.opened_by_fix) {
        const note = ctx.t('sluice_gate', 'sensor_was_dark');
        parts.push(note);
        ctx.discover('dark_sensor', note, { sensor: 'dark' }, 'sluice_gate');
      }
    }
    if (ctx.phase() === 'dusk' && cause) {
      if (cause === 'root_knot' && ctx.obj('root_knot').dissolved !== true) {
        const s = ctx.t('sluice_gate', 'dusk_root');
        parts.push(s);
        ctx.discover('root_trace', s, { root: 'inlet' }, 'sluice_gate');
      } else if (cause !== 'root_knot') {
        parts.push(ctx.t('sluice_gate', 'dusk_noroot'));
      }
    }
    ctx.out.summary = parts.join(' ');
    ctx.out.details.open = gate.open;
  },
  use(ctx) {
    throw notMet(ctx.t('sluice_gate', 'use_refused'), ctx.t('sluice_gate', 'use_refused_hint'), { sensor: 'lit' });
  },
});

registerObject('root_knot', {
  texts: ['inspect_cause', 'inspect_notcause', 'inspect_dissolved', 'apply_cause', 'apply_notcause', 'already', 'wrong_item', 'wrong_item_hint'],
  operations: [{ operation: 'apply', params: { item: '자원 id' }, description: '가진 자원을 뿌리에 바른다' }],
  inspect(ctx) {
    const cause = m01Cause(ctx);
    if (ctx.obj('root_knot').dissolved === true) {
      ctx.out.summary = ctx.t('root_knot', 'inspect_dissolved');
      if (cause === 'root_knot') ctx.discover('root_trace', ctx.out.summary, { root: 'inlet' }, 'root_knot');
      return;
    }
    if (cause === 'root_knot') {
      ctx.out.summary = ctx.t('root_knot', 'inspect_cause');
      ctx.discover('root_trace', ctx.out.summary, { root: 'inlet' }, 'root_knot');
    } else {
      ctx.out.summary = ctx.t('root_knot', 'inspect_notcause');
    }
  },
  use(ctx, _obj, params) {
    if (params.operation !== 'apply') throw badOperation('root_knot', ['apply']);
    if (ctx.obj('root_knot').dissolved === true) throw notMet(ctx.t('root_knot', 'already'), undefined, { dissolved: false });
    if (params.item !== 'softening_tonic') {
      throw notMet(ctx.t('root_knot', 'wrong_item'), ctx.t('root_knot', 'wrong_item_hint'), { item: 'softening_tonic' });
    }
    ctx.take('softening_tonic', 1, 'ITEM_NOT_FOUND');
    if (m01Cause(ctx) === 'root_knot') {
      ctx.setObj('root_knot', { dissolved: true });
      ctx.out.summary = ctx.t('root_knot', 'apply_cause');
      updateForest(ctx);
    } else {
      ctx.out.summary = ctx.t('root_knot', 'apply_notcause');
    }
  },
});

registerObject('channel_bed', {
  texts: ['dry_at_gate', 'dry_mid', 'flowing', 'flowing_was', 'collect', 'dry', 'dry_hint', 'empty', 'restored'],
  inspect(ctx) {
    const cause = m01Cause(ctx);
    const stop = cause === 'shard_pile' ? 'channel' : 'sluice';
    const stopText = ctx.t('channel_bed', stop === 'channel' ? 'dry_mid' : 'dry_at_gate');
    if (flowRestored(ctx)) {
      ctx.out.summary = ctx.t('channel_bed', 'flowing');
      if (cause) {
        const was = ctx.t('channel_bed', 'flowing_was', { before: stopText });
        ctx.out.summary += ` ${was}`;
        ctx.discover('flow_stop_point', was, { stop }, 'channel_bed');
      }
      return;
    }
    ctx.out.summary = stopText;
    if (cause) ctx.discover('flow_stop_point', stopText, { stop }, 'channel_bed');
  },
  collect(ctx, obj, quantity) {
    if (!ctx.global.flags.includes('forest.stream_restored')) {
      throw notMet(ctx.t('channel_bed', 'dry'), ctx.t('channel_bed', 'dry_hint'), { world_flag: 'forest.stream_restored' });
    }
    const n = ctx.collectFrom(obj, 'river_glass', 'river_glass', quantity);
    ctx.out.summary = ctx.t('channel_bed', 'collect', { n });
  },
});

registerObject('shard_pile', {
  texts: ['inspect_cause', 'inspect_notcause', 'inspect_cleared', 'inspect_cleared_cause', 'collect', 'cleared_cause', 'empty'],
  inspect(ctx) {
    const cause = m01Cause(ctx);
    const remaining = Number(ctx.obj('shard_pile').remaining);
    if (remaining === 0) {
      ctx.out.summary = ctx.t('shard_pile', cause === 'shard_pile' ? 'inspect_cleared_cause' : 'inspect_cleared');
    } else {
      ctx.out.summary = ctx.t('shard_pile', cause === 'shard_pile' ? 'inspect_cause' : 'inspect_notcause', { remaining });
    }
    if (cause === 'shard_pile') ctx.discover('pooling_mark', ctx.out.summary.replace(/ \(남은 파편 \d+\)$/, ''), { pool: 'above_pile' }, 'shard_pile');
  },
  collect(ctx, obj, quantity) {
    const n = ctx.collectFrom(obj, 'remaining', 'glass_shard', quantity);
    ctx.out.summary = ctx.t('shard_pile', 'collect', { n });
    if (Number(ctx.obj('shard_pile').remaining) === 0 && m01Cause(ctx) === 'shard_pile') {
      ctx.out.summary += ` ${ctx.t('shard_pile', 'cleared_cause')}`;
    }
    updateForest(ctx);
  },
});

export function badOperation(objectId: string, ops: string[]): GameError {
  return new GameError('INVALID_REQUEST', `${objectId}에 할 수 있는 조작: ${ops.join(', ')}`, 'INSPECT 결과의 how_to_use를 보라.',
    { errors: [{ path: '/params/operation', problem: `허용 값: ${ops.join(', ')}` }] });
}

