// 침묵의 관측소 오브젝트 처리기. M04 기록(관측 일지, 멈춘 종), M03 장치(망원경, 기록 캐비닛, 명판, 천구의).
import { GameError } from '../../../../shared/errors.ts';
import { m04 } from '../../mission/mechanics/m04.ts';
import { GRID, globeCheck, m03, type Star } from '../../mission/mechanics/m03.ts';
import { notMet, type Ctx } from '../kit.ts';
import { registerObject } from './index.ts';

const starsText = (l: Star[]) => l.map(([x, y]) => `(${x},${y})`).join(' ');

registerObject('observer_logbook', {
  texts: ['gust', 'cracked'],
  inspect(ctx, obj) {
    if (ctx.missionId === 'm04') {
      const time = m04(ctx).times.gust;
      ctx.out.summary = ctx.t('observer_logbook', 'gust', { time });
      ctx.out.details.record = { event: 'gust', time, clock: 'observatory' };
      ctx.discover('gust_record', ctx.out.summary, { time, clock: 'observatory' }, 'observer_logbook');
      return;
    }
    if (ctx.missionId === 'm03') {
      const year = m03(ctx).cracked_year;
      ctx.out.summary = ctx.t('observer_logbook', 'cracked', { year });
      ctx.out.details.record = { event: 'lens_cracked', year };
      ctx.discover('cracked_lens_year', ctx.out.summary, { year }, 'observer_logbook');
      return;
    }
    ctx.out.summary = obj.description;
  },
});

registerObject('silent_bell', {
  texts: ['bell'],
  inspect(ctx, obj) {
    if (ctx.missionId !== 'm04') {
      ctx.out.summary = obj.description;
      return;
    }
    const time = m04(ctx).times.bridge_fell;
    ctx.out.summary = ctx.t('silent_bell', 'bell', { time });
    ctx.out.details.record = { event: 'bridge_fell', time, clock: 'observatory' };
    ctx.discover('bell_time', ctx.out.summary, { time, clock: 'observatory' }, 'silent_bell');
  },
});

registerObject('great_telescope', {
  texts: ['gap'],
  inspect(ctx, obj) {
    if (ctx.missionId !== 'm03') {
      ctx.out.summary = obj.description;
      return;
    }
    const { x, y } = m03(ctx).gap;
    ctx.out.summary = ctx.t('great_telescope', 'gap', { x0: x[0], x1: x[1], y0: y[0], y1: y[1] });
    ctx.out.details.gap = { x, y, grid: GRID };
    ctx.discover('sky_gap', ctx.out.summary, { x, y }, 'great_telescope');
  },
});

/** 캐비닛: 해마다 서랍 하나. 꺼낸 조각은 자원(별 기록 조각)이고, 새겨진 내용은 단서(star_record)라 메시지로 나눌 수 있다. */
registerObject('record_cabinet', {
  texts: ['inspect', 'record', 'collect', 'empty', 'empty_hint', 'locked'],
  inspect(ctx, obj) {
    if (ctx.missionId !== 'm03') {
      ctx.out.summary = obj.description;
      return;
    }
    const years = m03(ctx).records.map((r) => r.year);
    const taken = ctx.obj<{ taken: number[] }>('record_cabinet').taken ?? [];
    ctx.out.summary = ctx.t('record_cabinet', 'inspect', { years: years.join(', '), left: years.length - taken.length });
    ctx.out.details.drawers = years.map((year) => ({ year, empty: taken.includes(year) }));
  },
  collect(ctx, _obj, quantity) {
    if (ctx.missionId !== 'm03') throw notMet(ctx.t('record_cabinet', 'locked'), undefined, { mission: ['m03'] });
    const taken = [...(ctx.obj<{ taken: number[] }>('record_cabinet').taken ?? [])];
    const left = m03(ctx).records.filter((r) => !taken.includes(r.year));
    if (!left.length) throw new GameError('DEPLETED', ctx.t('record_cabinet', 'empty'), ctx.t('record_cabinet', 'empty_hint'), { object: 'record_cabinet' });
    const got = left.slice(0, quantity);
    const lines: string[] = [];
    for (const r of got) {
      const line = ctx.t('record_cabinet', 'record', { year: r.year, stars: starsText(r.stars) });
      lines.push(line);
      ctx.discover('star_record', line, { year: r.year, stars: r.stars }, 'record_cabinet');
      taken.push(r.year);
    }
    ctx.setObj('record_cabinet', { taken });
    ctx.give('star_fragment', got.length);
    ctx.out.summary = ctx.t('record_cabinet', 'collect', { n: got.length, records: lines.join(' / ') });
    ctx.out.details.records = got.map((r) => ({ year: r.year, stars: r.stars }));
  },
});

registerObject('constellation_plaque', {
  texts: ['count', 'restored'],
  inspect(ctx, obj) {
    const lines: string[] = [];
    if (ctx.missionId === 'm03') {
      const count = m03(ctx).stars.length;
      lines.push(ctx.t('constellation_plaque', 'count', { count }));
      ctx.out.details.count = count;
      ctx.discover('star_count', lines[0], { count }, 'constellation_plaque');
    } else {
      lines.push(obj.description);
    }
    // 앞선 세션이 되찾은 별자리가 있으면 명판에 새겨져 있다(전역 세계 변화).
    const last = ctx.global.constellations?.at(-1);
    if (last) {
      lines.push(ctx.t('constellation_plaque', 'restored', { name: last.name, names: last.names.join(', ') }));
      ctx.out.details.restored = { name: last.name, names: last.names, at: last.at };
    }
    ctx.out.summary = lines.join(' ');
  },
});

function parseStars(ctx: Ctx, data: Record<string, unknown>): Star[] {
  const raw = data.stars;
  const bad = () => new GameError('INVALID_REQUEST', ctx.t('star_globe', 'bad_stars'), ctx.t('star_globe', 'how'),
    { errors: [{ path: '/params/data/stars', problem: '좌표 목록이 아니다' }] });
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 12) throw bad();
  const seen = new Set<string>();
  for (const s of raw) {
    if (!Array.isArray(s) || s.length !== 2 || !s.every((n) => Number.isInteger(n) && n >= 0 && n < GRID)) throw bad();
    const k = `${s[0]},${s[1]}`;
    if (seen.has(k)) throw bad();
    seen.add(k);
  }
  return raw as Star[];
}

/** 천구의: PROPOSE 대상. 기록 몇 개와 모순이 없는지와 별 개수 일치만 알려 준다(어느 기록이 오염인지는 알려 주지 않는다). */
registerObject('star_globe', {
  texts: ['inspect', 'how', 'idle', 'not_hypothesis', 'bad_stars', 'result_same', 'result_diff'],
  inspect(ctx, obj) {
    if (ctx.missionId !== 'm03') {
      ctx.out.summary = `${obj.description} ${ctx.t('star_globe', 'idle')}`;
      return;
    }
    const left = ctx.def.limits.proposals_max - ctx.participant.proposals_used;
    ctx.out.summary = ctx.t('star_globe', 'inspect', { left });
    ctx.out.details.how_to_propose = ctx.t('star_globe', 'how');
    ctx.out.details.proposals_left = left;
  },
  propose(ctx, _obj, p) {
    if (ctx.missionId !== 'm03') throw notMet(ctx.t('star_globe', 'idle'), undefined, { mission: ['m03'] });
    if (p.kind !== 'hypothesis') throw new GameError('INVALID_REQUEST', ctx.t('star_globe', 'not_hypothesis'), ctx.t('star_globe', 'how'),
      { errors: [{ path: '/params/kind', problem: 'hypothesis여야 한다' }] });
    const stars = parseStars(ctx, p.data);
    const { feedback, all_normal } = globeCheck(m03(ctx), stars);
    ctx.out.summary = ctx.t('star_globe', feedback.count_matches ? 'result_same' : 'result_diff',
      { stars: feedback.stars, k: feedback.consistent_records, total: feedback.total_records });
    ctx.out.details.feedback = feedback;
    return { feedback: { ...feedback }, internal: { all_normal } };
  },
});
