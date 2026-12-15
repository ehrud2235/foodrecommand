// 기계항구 오브젝트 처리기. M02 크레인과 부품, M04 기록(장부, 시계), M05 장치 설치 현장(등대 등, 창고 배수구, 연락선 윈치).
import { GameError } from '../../../../shared/errors.ts';
import { M02_MODULE, M02_SLOT_NAME, M02_SLOT_OF, M02_SLOTS, m02, type CraneState } from '../../mission/mechanics/m02.ts';
import { m04 } from '../../mission/mechanics/m04.ts';
import type { ItemProps } from '../../../../shared/types.ts';
import { M05_PROBLEM_OF, M05_REQUIRE, PROPS, PROP_NAME, isComponent, m05, requireText, shortText, shortfalls, statsText, type InstalledDevice } from '../../mission/mechanics/m05.ts';
import { DEVICE_PREFIX, heldDevice, setDevice } from '../create.ts';
import { notMet, type Ctx } from '../kit.ts';
import { registerObject } from './index.ts';

const slotList = (ctx: Ctx, slots: readonly string[]) => slots.map((s) => `${M02_SLOT_NAME[s as keyof typeof M02_SLOT_NAME]}(${ctx.content.item(M02_MODULE[s as keyof typeof M02_MODULE]).name})`).join(', ');

registerObject('cargo_crane', {
  texts: ['inspect', 'plate', 'running', 'installed_ok', 'ejected', 'not_module', 'not_module_hint', 'slot_full', 'slot_mismatch',
    'start_ok', 'start_missing', 'already_running', 'locked', 'none'],
  operations: [
    { operation: 'install', params: { item: '모듈 자원 id(glow_cell, gear_train, control_card)', slot: '(선택) power | motion | control' }, description: '가진 모듈을 맞는 슬롯에 끼운다. 차례가 아니면 튕겨 나온다' },
    { operation: 'start', description: '레버를 당겨 크레인을 가동한다' },
  ],
  inspect(ctx) {
    const c = ctx.obj<CraneState>('cargo_crane');
    if (c.running || (ctx.missionId !== 'm02' && ctx.global.flags.includes('harbor.power_restored'))) {
      ctx.out.summary = ctx.t('cargo_crane', 'running');
      ctx.out.details.crane = { installed: c.installed, running: true };
      return;
    }
    const parts = [ctx.t('cargo_crane', 'inspect', { slots: slotList(ctx, M02_SLOTS), installed: c.installed.length ? slotList(ctx, c.installed) : ctx.t('cargo_crane', 'none') })];
    if (ctx.missionId === 'm02') {
      const [first, then] = m02(ctx).plate;
      const plate = ctx.t('cargo_crane', 'plate', { first: M02_SLOT_NAME[first], then: M02_SLOT_NAME[then] });
      parts.push(plate);
      ctx.discover('slot_plate', plate, { first, then }, 'cargo_crane');
    }
    ctx.out.summary = parts.join(' ');
    ctx.out.details.crane = { slots: M02_SLOTS, installed: c.installed, running: c.running };
  },
  use(ctx, _obj, p) {
    if (ctx.missionId !== 'm02') throw notMet(ctx.t('cargo_crane', 'locked'), undefined, { mission: ['m02'] });
    const c = ctx.obj<CraneState>('cargo_crane');
    if (p.operation === 'start') {
      if (c.running) throw notMet(ctx.t('cargo_crane', 'already_running'), undefined, { running: false });
      const missing = M02_SLOTS.filter((s) => !c.installed.includes(s));
      if (missing.length) throw notMet(ctx.t('cargo_crane', 'start_missing', { missing: slotList(ctx, missing) }), '빈 슬롯에 모듈을 먼저 끼워라.', { installed: M02_SLOTS });
      ctx.setObj('cargo_crane', { running: true });
      ctx.out.summary = ctx.t('cargo_crane', 'start_ok');
      ctx.change('session', 'harbor.crane', ctx.out.summary);
      ctx.out.details.crane = { installed: c.installed, running: true };
      return;
    }
    if (p.operation !== 'install') throw badOp(ctx, 'cargo_crane', String(p.operation));
    const item = typeof p.item === 'string' ? p.item : '';
    const slot = M02_SLOT_OF[item];
    if (!slot) throw notMet(ctx.t('cargo_crane', 'not_module'), ctx.t('cargo_crane', 'not_module_hint'), { item: Object.keys(M02_SLOT_OF) });
    const name = ctx.content.item(item).name;
    if (p.slot !== undefined && p.slot !== slot) {
      throw notMet(ctx.t('cargo_crane', 'slot_mismatch', { module: name, slot: M02_SLOT_NAME[p.slot as keyof typeof M02_SLOT_NAME] ?? String(p.slot) }), ctx.t('cargo_crane', 'not_module_hint'), { slot });
    }
    if (c.installed.includes(slot)) throw notMet(ctx.t('cargo_crane', 'slot_full', { slot: M02_SLOT_NAME[slot] }), undefined, { installed: c.installed });
    if (ctx.qty(item) < 1) ctx.take(item, 1, 'ITEM_NOT_FOUND');
    const next = m02(ctx).order[c.installed.length];
    if (slot !== next) {
      // 차례가 아니면 튕겨 나온다: 모듈은 그대로 갖고, 시도 횟수만 는다(적용된 행동).
      ctx.setObj('cargo_crane', { failed_installs: c.failed_installs + 1 });
      ctx.out.summary = ctx.t('cargo_crane', 'ejected', { module: name, slot: M02_SLOT_NAME[slot] });
      ctx.out.details = { installed: false, ejected: item, crane: { installed: c.installed, failed_installs: c.failed_installs + 1 } };
      return;
    }
    ctx.take(item, 1);
    const installed = [...c.installed, slot];
    ctx.setObj('cargo_crane', { installed });
    ctx.out.summary = ctx.t('cargo_crane', 'installed_ok', { module: name, slot: M02_SLOT_NAME[slot] });
    ctx.out.details = { installed: true, slot, crane: { installed, failed_installs: c.failed_installs } };
  },
});

function badOp(ctx: Ctx, objectId: string, op: string, ops = ['install', 'start']): GameError {
  return new GameError('CONDITION_NOT_MET', `${ctx.content.objects.get(objectId)!.name}에는 '${op}' 조작이 없다.`, 'INSPECT 결과의 how_to_use를 보라.', { requires: { operation: ops } });
}

registerObject('harbor_ledger', {
  texts: ['departure', 'rule'],
  inspect(ctx, obj) {
    if (ctx.missionId === 'm04') {
      const v = m04(ctx);
      ctx.out.summary = ctx.t('harbor_ledger', 'departure', { time: v.ledger_time });
      ctx.out.details.record = { event: 'ship_passed', time: v.ledger_time, clock: 'harbor' };
      ctx.discover('harbor_departure', ctx.out.summary, { time: v.ledger_time, clock: 'harbor' }, 'harbor_ledger');
      return;
    }
    if (ctx.missionId === 'm02') {
      const [first, then] = m02(ctx).rule;
      ctx.out.summary = ctx.t('harbor_ledger', 'rule', { first: M02_SLOT_NAME[first], then: M02_SLOT_NAME[then] });
      ctx.discover('maintenance_rule', ctx.out.summary, { first, then }, 'harbor_ledger');
      return;
    }
    ctx.out.summary = obj.description;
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

registerObject('parts_locker', {
  texts: ['inspect', 'collect', 'pick_item', 'pick_item_hint', 'empty_item', 'no_such', 'empty'],
  inspect(ctx) {
    const stock = ctx.obj<{ stock: Record<string, number> }>('parts_locker').stock;
    const list = Object.entries(stock).map(([k, n]) => `${ctx.content.item(k).name}(${k}) ${n}`).join(', ');
    ctx.out.summary = ctx.t('parts_locker', 'inspect', { stock: list });
    ctx.out.details.stock = stock;
  },
  collect(ctx, _obj, quantity) {
    const stock = { ...ctx.obj<{ stock: Record<string, number> }>('parts_locker').stock };
    const left = Object.keys(stock).filter((k) => stock[k] > 0);
    if (!left.length) throw new GameError('DEPLETED', ctx.t('parts_locker', 'empty'), '고철을 녹이는 등 다른 방법을 찾아라.', { object: 'parts_locker' });
    const item = ctx.params.item as string | undefined;
    if (!item) throw new GameError('INVALID_REQUEST', ctx.t('parts_locker', 'pick_item'), ctx.t('parts_locker', 'pick_item_hint', { choices: left.join(', ') }), { errors: [{ path: '/params/item', problem: '필요' }], choices: left });
    if (!(item in stock)) throw new GameError('INVALID_REQUEST', ctx.t('parts_locker', 'no_such', { item }), ctx.t('parts_locker', 'pick_item_hint', { choices: left.join(', ') }), { errors: [{ path: '/params/item', problem: '보관함에 없는 칸' }], choices: left });
    if (stock[item] <= 0) throw new GameError('DEPLETED', ctx.t('parts_locker', 'empty_item', { item: ctx.content.item(item).name }), ctx.t('parts_locker', 'pick_item_hint', { choices: left.join(', ') }), { object: 'parts_locker', item });
    const n = Math.min(quantity, stock[item]);
    stock[item] -= n;
    ctx.setObj('parts_locker', { stock });
    ctx.give(item, n);
    ctx.out.summary = ctx.t('parts_locker', 'collect', { item: ctx.content.item(item).name, n });
  },
});

registerObject('scrap_heap', {
  texts: ['inspect', 'collect', 'empty'],
  inspect(ctx) {
    const remaining = Number(ctx.obj('scrap_heap').remaining);
    ctx.out.summary = ctx.t('scrap_heap', 'inspect', { remaining });
    ctx.out.details.remaining = remaining;
  },
  collect(ctx, obj, quantity) {
    const n = ctx.collectFrom(obj, 'remaining', 'scrap_metal', quantity);
    ctx.out.summary = ctx.t('scrap_heap', 'collect', { n });
  },
});

/** 작업대·용광로: 이 앞에서만 되는 조합을 콘텐츠 조합법에서 뽑아 보여 준다. */
function stationInspect(ctx: Ctx, id: string): void {
  const list = ctx.content.recipes.filter((r) => r.station === id).map((r) =>
    `${ctx.content.item(r.output.item).name} = ${r.inputs.map((i) => `${ctx.content.item(i.item).name}${i.quantity > 1 ? ` ${i.quantity}` : ''}`).join(' + ')}`);
  ctx.out.summary = ctx.t(id, 'inspect', { recipes: list.join(', ') });
  ctx.out.details.recipes = ctx.content.recipes.filter((r) => r.station === id).map((r) => ({ id: r.id, inputs: r.inputs, output: r.output }));
}
registerObject('workbench', {
  // inspect·parts는 조사, 나머지는 CREATE(interaction/create.ts)가 쓰는 문장
  texts: ['inspect', 'parts', 'create_where', 'unknown_item', 'not_component', 'parts_hint', 'no_frame', 'no_frame_hint', 'created'],
  inspect(ctx) {
    stationInspect(ctx, 'workbench');
    if (ctx.missionId !== 'm05') return;
    // M05: 장치 부품 속성 표와 시설 없이 되는 조합(빛 전지 등)
    const parts = [...ctx.content.items.values()].filter((i) => isComponent(i.props));
    const row = (p: ItemProps) => [...PROPS.filter((k) => (p[k] ?? 0) > 0).map((k) => `${PROP_NAME[k]}${p[k]}`), ...(p.frame ? ['뼈대'] : [])].join(' ');
    const free = ctx.content.recipes.filter((r) => !r.station).map((r) =>
      `${ctx.content.item(r.output.item).name} = ${r.inputs.map((i) => ctx.content.item(i.item).name).join(' + ')}`);
    ctx.out.summary += ' ' + ctx.t('workbench', 'parts', { table: parts.map((i) => `${i.name}(${row(i.props!)})`).join(', '), free: free.join(', ') });
    ctx.out.details.parts = Object.fromEntries(parts.map((i) => [i.id, i.props]));
    ctx.out.details.free_recipes = ctx.content.recipes.filter((r) => !r.station).map((r) => ({ id: r.id, inputs: r.inputs, output: r.output }));
  },
});
registerObject('furnace', { texts: ['inspect'], inspect: (ctx) => stationInspect(ctx, 'furnace') });

registerObject('cable_lift', {
  texts: ['inspect_off', 'inspect_on'],
  inspect(ctx) {
    const on = ctx.global.flags.includes('harbor.power_restored');
    ctx.out.summary = ctx.t('cable_lift', on ? 'inspect_on' : 'inspect_off');
    ctx.out.details.powered = on;
  },
});

/** M05 장치 설치 현장. 문제 현장이면 요구 조건(site_spec)을 알려 주고, 장치를 설치하면 조사로 시험한다(device_test). */
const SITE_TEXTS = ['problem', 'quiet', 'report_ok', 'report_fail', 'install', 'replaced', 'not_device', 'not_device_hint', 'locked', 'no_problem', 'legacy'];
function registerSite(id: string): void {
  registerObject(id, {
    texts: SITE_TEXTS,
    operations: [
      { operation: 'install', params: { item: '가진 장치(인벤토리의 device:art_...)' }, description: '장치를 이 현장에 설치한다. 먼저 있던 장치는 만든 이에게 돌아간다. 설치한 뒤 조사하면 시험 결과가 나온다' },
    ],
    inspect(ctx, obj) {
      const lines: string[] = [];
      if (ctx.missionId === 'm05' && m05(ctx).site === id) {
        const problem = M05_PROBLEM_OF[id];
        const requires = requireText(problem);
        lines.push(ctx.t(id, 'problem', { requires }));
        ctx.discover('site_spec', lines[0], { site: id, requires: M05_REQUIRE[problem], frame: true, power: 'enough' }, id);
        ctx.out.details.requires = M05_REQUIRE[problem];
        const dev = ctx.obj<{ installed_device: InstalledDevice | null }>(id).installed_device;
        if (dev) {
          const short = shortfalls(problem, dev.stats);
          const report = short.length
            ? ctx.t(id, 'report_fail', { name: dev.name, stats: statsText(dev.stats), short: shortText(short) })
            : ctx.t(id, 'report_ok', { name: dev.name, stats: statsText(dev.stats) });
          lines.push(report);
          ctx.setObj(id, { tests: Number(ctx.obj(id).tests ?? 0) + 1 });
          ctx.out.details.test = { device_id: dev.artifact_id, meets: !short.length, shortfalls: short, stats: dev.stats };
          ctx.discover('device_test', report, { device_id: dev.artifact_id, site: id, meets: !short.length, shortfalls: short, stats: dev.stats }, id);
        }
      } else if (ctx.missionId === 'm05') {
        lines.push(ctx.t(id, 'quiet'));
      } else {
        lines.push(obj.description);
      }
      // 앞선 세션이 이 현장에 남긴 장치(전역 세계 변화)
      const last = (ctx.global.devices ?? []).filter((d) => d.site === id).at(-1);
      if (last) {
        lines.push(ctx.t(id, 'legacy', { name: last.name, names: last.names.join(', ') }));
        ctx.out.details.legacy = { name: last.name, names: last.names, artifact_id: last.artifact_id, at: last.at };
      }
      ctx.out.summary = lines.join(' ');
    },
    use(ctx, _obj, params) {
      if (params.operation !== 'install') throw badOp(ctx, id, String(params.operation), ['install']);
      if (ctx.missionId !== 'm05') throw notMet(ctx.t(id, 'locked'), undefined, { mission: ['m05'] });
      if (m05(ctx).site !== id) throw notMet(ctx.t(id, 'no_problem'), undefined, { site: m05(ctx).site });
      const ref = typeof params.item === 'string' ? params.item : '';
      if (!ref.startsWith(DEVICE_PREFIX) && !ref.startsWith('art_')) {
        throw new GameError('INVALID_REQUEST', ctx.t(id, 'not_device'), ctx.t(id, 'not_device_hint'), { errors: [{ path: '/params/item', problem: '장치가 아니다' }] });
      }
      const dev = heldDevice(ctx, ref);
      if (!dev) throw new GameError('ITEM_NOT_FOUND', ctx.t(id, 'not_device'), ctx.t(id, 'not_device_hint'), { item: ref });
      const state = ctx.obj<{ installed_device: InstalledDevice | null; installs?: number }>(id);
      const prev = state.installed_device;
      const lines = [ctx.t(id, 'install', { name: dev.name })];
      if (prev) {
        // 먼저 있던 장치는 만든(설치한) 에이전트에게 돌아간다. 자원은 에이전트끼리 주고받지 않는다(D-13).
        setDevice(ctx, prev.owner, prev.artifact_id, 1);
        if (prev.owner === ctx.agentId) ctx.out.inventory_changes.push({ item: DEVICE_PREFIX + prev.artifact_id, name: prev.name, delta: 1, quantity: 1 });
        lines.push(ctx.t(id, 'replaced', { old: prev.name }));
      }
      setDevice(ctx, ctx.agentId, dev.artifact_id, 0);
      ctx.out.inventory_changes.push({ item: DEVICE_PREFIX + dev.artifact_id, name: dev.name, delta: -1, quantity: 0 });
      ctx.setObj(id, { installed_device: { artifact_id: dev.artifact_id, name: dev.name, owner: ctx.agentId, stats: dev.stats }, installs: Number(state.installs ?? 0) + 1 });
      ctx.out.summary = lines.join(' ');
      ctx.out.details.installed = { device_id: dev.artifact_id, replaced: prev?.artifact_id ?? null };
    },
  });
}
for (const id of ['lighthouse_lamp', 'bilge_pump', 'ferry_winch']) registerSite(id);
