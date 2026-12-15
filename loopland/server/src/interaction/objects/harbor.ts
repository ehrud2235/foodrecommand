// 기계항구 오브젝트 처리기. M04 기록(장부, 시계). M02·M05 장치는 Phase 4.
import { m04 } from '../../mission/mechanics/m04.ts';
import { registerObject } from './index.ts';

registerObject('harbor_ledger', {
  texts: ['departure'],
  inspect(ctx, obj) {
    if (ctx.missionId !== 'm04') {
      ctx.out.summary = obj.description;
      return;
    }
    const v = m04(ctx);
    ctx.out.summary = ctx.t('harbor_ledger', 'departure', { time: v.ledger_time });
    ctx.out.details.record = { event: 'ship_passed', time: v.ledger_time, clock: 'harbor' };
    ctx.discover('harbor_departure', ctx.out.summary, { time: v.ledger_time, clock: 'harbor' }, 'harbor_ledger');
  },
});

registerObject('harbor_clock', {
  texts: ['drift'],
  inspect(ctx, obj) {
    if (ctx.missionId !== 'm04') {
      ctx.out.summary = obj.description;
      return;
    }
    const v = m04(ctx);
    ctx.out.summary = ctx.t('harbor_clock', 'drift', { drift: v.drift });
    ctx.out.details.clock = { fast_by_min: v.drift };
    ctx.discover('clock_drift', ctx.out.summary, { fast_by_min: v.drift }, 'harbor_clock');
  },
});
