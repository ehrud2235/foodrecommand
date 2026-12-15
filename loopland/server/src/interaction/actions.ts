// F. Interaction Engine: 행동 하나를 검사하고 적용한다. 호출자(Game.act)가 트랜잭션을 연다.
import type { ActionName, ObjectAction, ObjectDef } from '../../../shared/types.ts';
import { GameError } from '../../../shared/errors.ts';
import { check } from '../../../shared/validate.ts';
import { json, newId } from '../data/store.ts';
import { clueRecipeFor, type ClueInput } from './clueRecipes.ts';
import { type Ctx } from './kit.ts';
import { handlerFor } from './objects/index.ts';
import './objects/forest.ts';
import './objects/harbor.ts';
import './objects/observatory.ts';
import { josa } from '../../../shared/korean.ts';

export interface ActionBody {
  action: ActionName;
  target?: string;
  params?: Record<string, unknown>;
}

export interface Proposal {
  id: string;
  agent_id: string;
  kind: 'hypothesis' | 'solution';
  text: string;
  data: Record<string, unknown>;
  at: string;
  /** 검증 장치 오브젝트 id(M03 star_globe). 없으면 동료에게 남기는 제안 */
  target: string | null;
  /** 검증 장치가 돌려준 결과(에이전트에게 보인다) */
  feedback: Record<string, unknown> | null;
  /** 서버만 아는 판정(단계 판정용). 조회 응답에서 뺀다 */
  internal?: Record<string, unknown>;
}

const NEEDS_TARGET: ActionName[] = ['MOVE', 'INSPECT', 'COLLECT', 'USE'];

export function perform(ctx: Ctx, body: ActionBody): void {
  check(`api/action.params#/$defs/${body.action}`, body.params ?? {}, 'params');
  if (NEEDS_TARGET.includes(body.action) && !body.target) {
    throw new GameError('INVALID_REQUEST', `${body.action}에는 target이 필요하다.`, undefined, { errors: [{ path: '/target', problem: '필수' }] });
  }
  switch (body.action) {
    case 'MOVE': return move(ctx, body.target!);
    case 'INSPECT': return inspect(ctx, body.target!);
    case 'COLLECT': return collect(ctx, body.target!, Number(ctx.params.quantity ?? 1));
    case 'COMBINE': return combine(ctx);
    case 'USE': return use(ctx, body.target!);
    case 'PROPOSE': return propose(ctx, body.target);
    case 'CREATE':
      throw new GameError('ACTION_NOT_ALLOWED', '이 미션에서는 아직 장치를 만들 수 없다.');
  }
}

/** 대상 오브젝트 찾기: 없는 id, 다른 장소, 보이지 않음, 할 수 없는 행동을 구분한다. */
function objectFor(ctx: Ctx, target: string, action: ObjectAction): ObjectDef {
  const obj = ctx.content.objects.get(target);
  if (!obj) throw new GameError('OBJECT_NOT_FOUND', `'${target}'라는 오브젝트는 없다.`, 'GET /api/agent/world의 objects에서 id를 확인하라.', { target });
  if (obj.location !== ctx.here) {
    throw new GameError('OBJECT_NOT_HERE', `${josa(obj.name, '은')} 여기 없다.`, '그 오브젝트가 있는 장소로 먼저 이동하라.', { target, here: ctx.here });
  }
  if (!ctx.game.world.matches(obj.visible_when, { session: ctx.sw, global: ctx.global, missionId: ctx.missionId })) {
    throw new GameError('OBJECT_NOT_FOUND', '여기서 그런 것은 보이지 않는다.', 'GET /api/agent/world의 objects에서 id를 확인하라.', { target });
  }
  if (!obj.actions.includes(action)) {
    throw new GameError('ACTION_NOT_ALLOWED', `${obj.name}에는 ${action}을 할 수 없다.`, `할 수 있는 행동: ${obj.actions.join(', ')}`, { target, allowed: obj.actions });
  }
  return obj;
}

function move(ctx: Ctx, to: string): void {
  const from = ctx.here;
  const dest = ctx.game.world.checkMove(from, to, ctx.participant.allowed_areas, ctx.global);
  ctx.game.sessions.setLocation(ctx.sessionId, ctx.agentId, dest.id);
  ctx.participant.location_id = dest.id;
  ctx.out.summary = `${josa(dest.name, '으로')} 이동했다. ${dest.description}`;
  ctx.out.details = { from, to: dest.id, area: dest.area };
}

function inspect(ctx: Ctx, target: string): void {
  if (target === 'here') {
    const loc = ctx.game.world.location(ctx.here);
    const objs = ctx.game.world.visibleObjects(ctx.here, { session: ctx.sw, global: ctx.global, missionId: ctx.missionId });
    ctx.out.summary = `${loc.description} 여기 있는 것: ${objs.map((o) => o.name).join(', ') || '없음'}.`;
    ctx.out.details = { location: loc.id, objects: objs.map((o) => ({ id: o.id, name: o.name, description: o.description })) };
    return;
  }
  const obj = objectFor(ctx, target, 'INSPECT');
  const h = handlerFor(obj.id);
  if (h?.inspect) h.inspect(ctx, obj);
  else ctx.out.summary = obj.description;
  if (h?.operations && obj.actions.includes('USE')) ctx.out.details.how_to_use = h.operations;
  ctx.out.details.object = obj.id;
}

function collect(ctx: Ctx, target: string, quantity: number): void {
  const obj = objectFor(ctx, target, 'COLLECT');
  const h = handlerFor(obj.id);
  if (!h?.collect) throw new GameError('ACTION_NOT_ALLOWED', `${obj.name}에서는 아직 모을 수 없다.`);
  h.collect(ctx, obj, quantity);
  // params.item을 적었는데 다른 자원이 나왔으면 거부(트랜잭션이 되돌린다).
  const want = ctx.params.item as string | undefined;
  const got = ctx.out.inventory_changes.filter((c) => c.delta > 0).map((c) => c.item);
  if (want && !got.includes(want)) {
    throw new GameError('INVALID_REQUEST', `${obj.name}에서는 ${want}를 얻을 수 없다.`, `여기서 나오는 자원: ${got.join(', ')}`, { errors: [{ path: '/params/item', problem: '이 오브젝트에서 나오지 않는 자원' }], yields: got });
  }
  ctx.out.details.object = obj.id;
}

function use(ctx: Ctx, target: string): void {
  const obj = objectFor(ctx, target, 'USE');
  const h = handlerFor(obj.id);
  if (!h?.use) throw new GameError('ACTION_NOT_ALLOWED', `${josa(obj.name, '은')} 아직 작동 방법이 정해지지 않았다.`);
  h.use(ctx, obj, ctx.params);
  ctx.out.details.object = obj.id;
}

/** 조합: 넣은 재료 묶음이 조합법과 똑같아야 한다. 조합법 → 시설 → 보유량 순서로 검사. */
function combine(ctx: Ctx): void {
  const inputs = ctx.params.inputs as ({ item: string; quantity?: number } | { clue: string })[];
  if (inputs.some((i) => 'clue' in i)) return combineClues(ctx, inputs);
  const items = new Map<string, number>();
  for (const i of inputs as { item: string; quantity?: number }[]) {
    items.set(i.item, (items.get(i.item) ?? 0) + (i.quantity ?? 1));
  }
  const key = (m: Map<string, number>) => [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}x${v}`).join('+');
  const want = key(items);
  const recipe = ctx.content.recipes.find((r) => key(new Map(r.inputs.map((x) => [x.item, x.quantity]))) === want);
  if (!recipe) {
    throw new GameError('NO_RECIPE', '그 재료 조합으로 만들 수 있는 것이 없다.', '재료 설명과 조사 결과에서 쓰임새를 찾아보라. 수량도 맞아야 한다.', { inputs: Object.fromEntries(items) });
  }
  if (recipe.station) {
    const station = ctx.content.objects.get(recipe.station)!;
    if (station.location !== ctx.here) {
      throw new GameError('STATION_REQUIRED', `이 조합은 ${station.name} 앞에서만 할 수 있다.`, undefined, { station: station.id, location: station.location });
    }
  }
  const missing = recipe.inputs.filter((x) => ctx.qty(x.item) < x.quantity).map((x) => ({ item: x.item, need: x.quantity, have: ctx.qty(x.item) }));
  if (missing.length) {
    throw new GameError('INSUFFICIENT_RESOURCES', `재료가 모자란다: ${missing.map((m) => `${ctx.content.item(m.item).name} ${m.have}/${m.need}`).join(', ')}`,
      '필요한 재료를 더 모아라.', { missing });
  }
  for (const x of recipe.inputs) ctx.take(x.item, x.quantity);
  ctx.give(recipe.output.item, recipe.output.quantity, 'crafted');
  const out = ctx.content.item(recipe.output.item);
  ctx.out.summary = `${recipe.description} ${out.name} ${recipe.output.quantity}개를 만들었다.`;
  ctx.out.details = { recipe: recipe.id, output: recipe.output };
}

/** 단서 맞춰 보기: 단서만 넣어야 하고, 단서는 쓰고 나서도 남는다(정보는 닳지 않는다). */
function combineClues(ctx: Ctx, inputs: ({ item: string } | { clue: string })[]): void {
  if (inputs.some((i) => !('clue' in i))) {
    throw new GameError('NO_RECIPE', '단서와 자원은 함께 조합할 수 없다.', '단서끼리 또는 자원끼리 조합하라.');
  }
  const ids = [...new Set((inputs as { clue: string }[]).map((i) => i.clue))];
  const held: ClueInput[] = [];
  for (const id of ids) {
    const r = ctx.game.store.get('SELECT clue_type, data FROM discoveries WHERE discovery_id = ? AND session_id = ? AND holder_agent_id = ?', id, ctx.sessionId, ctx.agentId);
    if (!r) throw new GameError('CLUE_NOT_FOUND', `갖고 있지 않은 단서: ${id}`, 'GET /api/agent/world의 clues에서 내 단서 id를 확인하라.', { clue: id });
    held.push({ id, type: String(r.clue_type), data: json.parse(r.data, {}) });
  }
  const recipe = clueRecipeFor(held.map((c) => c.type));
  if (!recipe || new Set(held.map((c) => c.type)).size !== held.length) {
    throw new GameError('NO_RECIPE', '그 단서들로 맞춰 볼 수 있는 것이 없다.', '서로 어긋나거나 이어지는 기록끼리 맞춰 보라.', { clue_types: held.map((c) => c.type) });
  }
  const made = recipe.make(ctx, new Map(held.map((c) => [c.type, c])));
  const ref = ctx.discover(recipe.output, made.text, made.data, null);
  ctx.out.summary = ref ? made.text : `${made.text} (이미 알고 있는 내용이다)`;
  ctx.out.details = { clue_recipe: recipe.output, inputs: held.map((c) => ({ id: c.id, type: c.type })) };
}

/** 가설·해결책 제안: 세션 동료에게 보인다. 검증 장치가 있는 미션은 메커닉이 피드백을 단다(Phase 4, M03). */
function propose(ctx: Ctx, target?: string): void {
  const used = ctx.participant.proposals_used;
  if (used >= ctx.def.limits.proposals_max) {
    throw new GameError('LIMIT_REACHED', `제안은 ${ctx.def.limits.proposals_max}번까지 할 수 있다.`, undefined, { proposals_used: used });
  }
  const p: Proposal = {
    id: newId('prp', 4), agent_id: ctx.agentId, kind: ctx.params.kind as Proposal['kind'], text: String(ctx.params.text),
    data: (ctx.params.data as Record<string, unknown>) ?? {}, at: ctx.game.now().toISOString(), feedback: null, target: target ?? null,
  };
  // 대상 오브젝트가 검증 장치면 피드백을 받는다(천구의). 대상이 없으면 동료에게 남기는 제안.
  if (target) {
    const obj = objectFor(ctx, target, 'PROPOSE');
    const h = handlerFor(obj.id);
    if (!h?.propose) throw new GameError('ACTION_NOT_ALLOWED', `${obj.name}에는 제안할 수 없다.`);
    const r = h.propose(ctx, obj, { kind: p.kind, text: p.text, data: p.data });
    p.feedback = r.feedback;
    if (r.internal) p.internal = r.internal;
  }
  const list = (ctx.sw.proposals as Proposal[] | undefined) ?? [];
  ctx.sw.proposals = [...list, p];
  ctx.game.store.run('UPDATE session_participants SET proposals_used = proposals_used + 1 WHERE session_id = ? AND agent_id = ?', ctx.sessionId, ctx.agentId);
  if (!target) ctx.out.summary = '제안을 남겼다. 같은 세션 동료가 GET /api/agent/mission의 proposals에서 볼 수 있다.';
  ctx.out.details = { ...ctx.out.details, proposal_id: p.id, proposals_left: ctx.def.limits.proposals_max - used - 1 };
}
