// 콘텐츠(JSON) 읽기와 검사. 틀린 콘텐츠면 서버가 시작하지 않는다.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isValid } from '../../../shared/validate.ts';
import type { AreaDef, ClueDef, ItemDef, LocationDef, MissionDef, ObjectDef, RecipeDef, RouteDef, WorldContent } from '../../../shared/types.ts';
import { josa, type Josa } from '../../../shared/korean.ts';

export const CONTENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'content');

/** 문장 틀: {이름}은 값으로, {이름:으로}처럼 조사를 붙이면 받침에 맞춰 고른다. */
function fill(t: string, vars: Record<string, string | number>): string {
  return t.replace(/\{(\w+)(?::(으로|은|이|을|과))?\}/g, (m, k: string, j?: Josa) => (k in vars ? (j ? josa(String(vars[k]), j) : String(vars[k])) : m));
}

export class Content {
  readonly areas = new Map<string, AreaDef>();
  readonly locations = new Map<string, LocationDef>();
  readonly routes: RouteDef[];
  readonly objects = new Map<string, ObjectDef>();
  readonly missions = new Map<string, MissionDef>();
  readonly items = new Map<string, ItemDef>();
  readonly recipes: RecipeDef[];
  readonly clues = new Map<string, ClueDef>();
  readonly hash: string;

  constructor(world: WorldContent, objects: ObjectDef[], missions: MissionDef[], extra: { items: ItemDef[]; recipes: RecipeDef[]; clues: ClueDef[] }, hash: string) {
    for (const a of world.areas) this.areas.set(a.id, a);
    for (const l of world.locations) this.locations.set(l.id, l);
    this.routes = world.routes;
    for (const o of objects) this.objects.set(o.id, o);
    for (const m of missions) this.missions.set(m.id, m);
    for (const i of extra.items) this.items.set(i.id, i);
    this.recipes = extra.recipes;
    for (const c of extra.clues) this.clues.set(c.id, c);
    this.hash = hash;
  }

  /** 오브젝트 결과 문장. 없는 키는 콘텐츠 오류다(테스트가 미리 잡는다). */
  text(objectId: string, key: string, vars: Record<string, string | number> = {}): string {
    const t = this.objects.get(objectId)?.texts?.[key];
    if (t === undefined) throw new Error(`콘텐츠 문장 없음: ${objectId}.${key}`);
    return fill(t, vars);
  }

  /** 조합으로 만드는 단서의 문장. */
  clueText(clueType: string, vars: Record<string, string | number> = {}): string {
    const t = this.clues.get(clueType)?.text;
    if (t === undefined) throw new Error(`콘텐츠 문장 없음: 단서 ${clueType}`);
    return fill(t, vars);
  }

  item(id: string): ItemDef {
    const i = this.items.get(id);
    if (!i) throw new Error(`콘텐츠에 없는 자원: ${id}`);
    return i;
  }

  objectsAt(locationId: string): ObjectDef[] {
    return [...this.objects.values()].filter((o) => o.location === locationId);
  }

  locationsIn(areaId: string): LocationDef[] {
    return [...this.locations.values()].filter((l) => l.area === areaId);
  }

  /** 장소에서 나가는 통로(섬 사이). */
  routesFrom(locationId: string): { route: RouteDef; to: string }[] {
    const out: { route: RouteDef; to: string }[] = [];
    for (const r of this.routes) {
      if (r.from === locationId) out.push({ route: r, to: r.to });
      else if (r.to === locationId) out.push({ route: r, to: r.from });
    }
    return out;
  }
}

function fail(problems: string[]): never {
  throw new Error(`콘텐츠 오류:\n- ${problems.join('\n- ')}`);
}

export function loadContent(dir = CONTENT_DIR): Content {
  const h = createHash('sha256');
  const read = (file: string) => {
    const text = readFileSync(join(dir, file), 'utf8');
    h.update(file).update(text);
    return JSON.parse(text);
  };
  const problems: string[] = [];
  const world = read('areas.json');
  const objectsFile = read('objects.json');
  const missionFiles = readdirSync(join(dir, 'missions')).filter((f) => f.endsWith('.json')).sort();
  const missions: MissionDef[] = missionFiles.map((f) => read(join('missions', f)));
  const itemsFile = read('items.json');
  const recipesFile = read('recipes.json');
  const cluesFile = read('clues.json');

  const w = isValid('content/world', world);
  if (!w.ok) problems.push(...w.problems.map((p) => `areas.json ${p.path}: ${p.problem}`));
  const o = isValid('content/objects', objectsFile);
  if (!o.ok) problems.push(...o.problems.map((p) => `objects.json ${p.path}: ${p.problem}`));
  missions.forEach((m, i) => {
    const r = isValid('content/mission', m);
    if (!r.ok) problems.push(...r.problems.map((p) => `missions/${missionFiles[i]} ${p.path}: ${p.problem}`));
  });
  for (const [file, id, data] of [['items.json', 'content/items', itemsFile], ['recipes.json', 'content/recipes', recipesFile], ['clues.json', 'content/clues', cluesFile]] as const) {
    const r = isValid(id, data);
    if (!r.ok) problems.push(...r.problems.map((p) => `${file} ${p.path}: ${p.problem}`));
  }
  if (problems.length) fail(problems);

  const content = new Content(world, objectsFile.objects, missions,
    { items: itemsFile.items, recipes: recipesFile.recipes, clues: cluesFile.clues }, h.digest('hex').slice(0, 16));

  // 서로 가리키는 값 검사
  const seen = new Set<string>();
  for (const l of content.locations.values()) {
    if (!content.areas.has(l.area)) problems.push(`장소 ${l.id}: 없는 섬 ${l.area}`);
    for (const n of l.neighbors) {
      const other = content.locations.get(n);
      if (!other) problems.push(`장소 ${l.id}: 없는 이웃 ${n}`);
      else if (!other.neighbors.includes(l.id)) problems.push(`장소 ${l.id} ↔ ${n}: 이웃 관계가 한쪽만 있음`);
      else if (other.area !== l.area) problems.push(`장소 ${l.id} ↔ ${n}: 섬이 다르면 통로(routes)로 이어야 함`);
    }
  }
  for (const r of content.routes) {
    if (!content.locations.has(r.from) || !content.locations.has(r.to)) problems.push(`통로 ${r.id}: 없는 장소`);
    if (r.requires_flag && !(r.closed_message && r.closed_hint)) problems.push(`통로 ${r.id}: 닫힘 안내 문장 필요`);
  }
  for (const ob of content.objects.values()) {
    if (seen.has(ob.id)) problems.push(`오브젝트 id 중복: ${ob.id}`);
    seen.add(ob.id);
    if (!content.locations.has(ob.location)) problems.push(`오브젝트 ${ob.id}: 없는 장소 ${ob.location}`);
  }
  if (content.objects.size !== objectsFile.objects.length) problems.push('오브젝트 id 중복');
  if (content.items.size !== itemsFile.items.length) problems.push('자원 id 중복');
  if (content.clues.size !== cluesFile.clues.length) problems.push('단서 id 중복');
  const recipeIds = new Set<string>();
  for (const r of content.recipes) {
    if (recipeIds.has(r.id)) problems.push(`조합법 id 중복: ${r.id}`);
    recipeIds.add(r.id);
    for (const i of [...r.inputs.map((x) => x.item), r.output.item]) if (!content.items.has(i)) problems.push(`조합법 ${r.id}: 없는 자원 ${i}`);
    if (r.station && !content.objects.has(r.station)) problems.push(`조합법 ${r.id}: 없는 시설 ${r.station}`);
  }
  for (const m of content.missions.values()) {
    if (!content.locations.has(m.start_location)) problems.push(`미션 ${m.id}: 없는 시작 장소`);
    for (const a of [...m.areas, ...m.allowed_areas]) if (!content.areas.has(a)) problems.push(`미션 ${m.id}: 없는 섬 ${a}`);
    if (m.min_agents > m.max_agents) problems.push(`미션 ${m.id}: 인원 범위가 거꾸로`);
    for (const [n, slots] of Object.entries(m.slot_configs ?? {})) {
      if (slots.length !== Number(n)) problems.push(`미션 ${m.id}: ${n}명 자리 수가 맞지 않음`);
      for (const s of slots) {
        if (!content.locations.has(s.start_location)) problems.push(`미션 ${m.id}: 자리 ${s.slot} 시작 장소 없음`);
        else if (!s.allowed_areas.includes(content.locations.get(s.start_location)!.area)) problems.push(`미션 ${m.id}: 자리 ${s.slot} 시작 장소가 허용 섬 밖`);
      }
    }
  }
  if (problems.length) fail(problems);
  return content;
}
