// CREATE: 작업대 앞에서 부품으로 장치를 만든다(M05). 장치는 결과물(artifacts, kind device)이자
// 만든 에이전트의 인벤토리 자원 `device:<결과물 id>`(DATA_MODEL resources). 성능은 부품 속성의 합.
import { GameError } from '../../../shared/errors.ts';
import { json, newId } from '../data/store.ts';
import { deviceStats, isComponent, statsText, type DeviceContent, type DeviceStats } from '../mission/mechanics/m05.ts';
import { notMet, type Ctx } from './kit.ts';

export const DEVICE_PREFIX = 'device:';

export function create(ctx: Ctx): void {
  const bench = ctx.content.objects.get('workbench')!;
  if (ctx.here !== bench.location) {
    throw notMet(ctx.t('workbench', 'create_where'), undefined, { station: bench.id, location: bench.location });
  }
  const p = ctx.params as { name: string; components: { item: string; quantity: number }[]; purpose: string; principle: string };
  const merged = new Map<string, number>();
  for (const c of p.components) merged.set(c.item, (merged.get(c.item) ?? 0) + c.quantity);
  const parts = [...ctx.content.items.values()].filter((i) => isComponent(i.props));
  const choices = parts.map((i) => i.id).join(', ');
  for (const item of merged.keys()) {
    const def = ctx.content.items.get(item);
    if (!def) {
      throw new GameError('ITEM_NOT_FOUND', ctx.t('workbench', 'unknown_item', { item }), ctx.t('workbench', 'parts_hint', { choices }),
        { errors: [{ path: '/params/components', problem: '없는 자원' }], item });
    }
    if (!isComponent(def.props)) {
      throw new GameError('INVALID_REQUEST', ctx.t('workbench', 'not_component', { item: def.name }), ctx.t('workbench', 'parts_hint', { choices }),
        { errors: [{ path: '/params/components', problem: '장치 부품이 아닌 자원' }], item, choices: parts.map((i) => i.id) });
    }
  }
  const components = [...merged.entries()].map(([item, quantity]) => ({ item, quantity }));
  const stats = deviceStats(ctx.content, components);
  if (!stats.frame) {
    const frames = parts.filter((i) => i.props?.frame).map((i) => i.id);
    throw notMet(ctx.t('workbench', 'no_frame'), ctx.t('workbench', 'no_frame_hint', { frames: frames.map((f) => ctx.content.item(f).name).join(', ') }), { frame: frames });
  }
  for (const c of components) ctx.take(c.item, c.quantity);

  const id = newId('art', 4);
  const at = ctx.game.now().toISOString();
  const content: DeviceContent = {
    name: p.name, components, stats, purpose: p.purpose, principle: p.principle, created_by: ctx.agentId, mission_id: ctx.missionId, created_at: at,
  };
  ctx.game.store.run(`INSERT INTO artifacts (artifact_id, session_id, kind, title, creator_ids, content, evaluation, created_at) VALUES (?,?,?,?,?,?,?,?)`,
    id, ctx.sessionId, 'device', p.name, json.str([ctx.agentId]), json.str(content), null, at);
  setDevice(ctx, ctx.agentId, id, 1, { artifact_id: id, name: p.name, stats });
  ctx.out.inventory_changes.push({ item: DEVICE_PREFIX + id, name: p.name, delta: 1, quantity: 1 });
  ctx.out.summary = ctx.t('workbench', 'created', { name: p.name, stats: statsText(stats) });
  ctx.out.details = { device_id: id, item: DEVICE_PREFIX + id, stats, components };
}

/** 장치 인벤토리 줄을 만들거나 수량을 바꾼다(장치는 하나씩이라 0 또는 1). */
export function setDevice(ctx: Ctx, owner: string, artifactId: string, quantity: 0 | 1, data?: { artifact_id: string; name: string; stats: DeviceStats }): void {
  const item = DEVICE_PREFIX + artifactId;
  if (data) {
    ctx.game.store.run(
      `INSERT INTO resources (resource_id, session_id, item, category, quantity, owner_agent_id, data) VALUES (?,?,?,?,?,?,?)
       ON CONFLICT(session_id, owner_agent_id, item) DO UPDATE SET quantity = excluded.quantity`,
      newId('res', 5), ctx.sessionId, item, 'device', quantity, owner, json.str(data));
  } else {
    ctx.game.store.run('UPDATE resources SET quantity = ? WHERE session_id = ? AND owner_agent_id = ? AND item = ?', quantity, ctx.sessionId, owner, item);
  }
}

/** 이 에이전트가 가진 장치(인벤토리 item 또는 결과물 id로 찾는다). 없으면 null. */
export function heldDevice(ctx: Ctx, ref: string): { artifact_id: string; name: string; stats: DeviceStats } | null {
  const item = ref.startsWith(DEVICE_PREFIX) ? ref : DEVICE_PREFIX + ref;
  const r = ctx.game.store.get<{ data: string }>('SELECT data FROM resources WHERE session_id = ? AND owner_agent_id = ? AND item = ? AND quantity > 0', ctx.sessionId, ctx.agentId, item);
  return r ? json.parse(r.data, null) : null;
}
