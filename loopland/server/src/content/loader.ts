// 콘텐츠(JSON) 읽기와 검사. 틀린 콘텐츠면 서버가 시작하지 않는다.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isValid } from '../../../shared/validate.ts';
import type { AreaDef, LocationDef, MissionDef, ObjectDef, RouteDef, WorldContent } from '../../../shared/types.ts';

export const CONTENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'content');

export class Content {
  readonly areas = new Map<string, AreaDef>();
  readonly locations = new Map<string, LocationDef>();
  readonly routes: RouteDef[];
  readonly objects = new Map<string, ObjectDef>();
  readonly missions = new Map<string, MissionDef>();
  readonly hash: string;

  constructor(world: WorldContent, objects: ObjectDef[], missions: MissionDef[], hash: string) {
    for (const a of world.areas) this.areas.set(a.id, a);
    for (const l of world.locations) this.locations.set(l.id, l);
    this.routes = world.routes;
    for (const o of objects) this.objects.set(o.id, o);
    for (const m of missions) this.missions.set(m.id, m);
    this.hash = hash;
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

  const w = isValid('content/world', world);
  if (!w.ok) problems.push(...w.problems.map((p) => `areas.json ${p.path}: ${p.problem}`));
  const o = isValid('content/objects', objectsFile);
  if (!o.ok) problems.push(...o.problems.map((p) => `objects.json ${p.path}: ${p.problem}`));
  missions.forEach((m, i) => {
    const r = isValid('content/mission', m);
    if (!r.ok) problems.push(...r.problems.map((p) => `missions/${missionFiles[i]} ${p.path}: ${p.problem}`));
  });
  if (problems.length) fail(problems);

  const content = new Content(world, objectsFile.objects, missions, h.digest('hex').slice(0, 16));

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
