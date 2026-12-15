// 침묵의 관측소 오브젝트 처리기. M04 기록(관측 일지, 멈춘 종). M03 장치는 Phase 4.
import { m04 } from '../../mission/mechanics/m04.ts';
import { registerObject } from './index.ts';

registerObject('observer_logbook', {
  texts: ['gust'],
  inspect(ctx, obj) {
    if (ctx.missionId !== 'm04') {
      ctx.out.summary = obj.description;
      return;
    }
    const time = m04(ctx).times.gust;
    ctx.out.summary = ctx.t('observer_logbook', 'gust', { time });
    ctx.out.details.record = { event: 'gust', time, clock: 'observatory' };
    ctx.discover('gust_record', ctx.out.summary, { time, clock: 'observatory' }, 'observer_logbook');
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
