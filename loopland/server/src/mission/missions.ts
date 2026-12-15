// E. Mission Engine (정의, 자리, 단계). 미션별 규칙은 mechanics/ 플러그인.
import type { MissionDef, MissionState, Role, SlotDef } from '../../../shared/types.ts';
import { ROLES } from '../../../shared/types.ts';
import { GameError } from '../../../shared/errors.ts';
import { json, type Store } from '../data/store.ts';
import type { Content } from '../content/loader.ts';

export interface StageStatus {
  id: string;
  title: string;
  status: 'locked' | 'active' | 'done';
}

export interface MissionOverrides {
  title?: string;
  description?: string;
  limits?: Partial<MissionDef['limits']>;
}

/** 세션 상태 전이표 (설계 7-3). */
export const MISSION_TRANSITIONS: Record<MissionState, MissionState[]> = {
  AVAILABLE: ['ACCEPTED', 'ABORTED'],
  ACCEPTED: ['IN_PROGRESS', 'ABORTED'],
  IN_PROGRESS: ['SUBMITTED', 'ABORTED'],
  SUBMITTED: ['COMPLETED', 'IN_PROGRESS', 'ABORTED'],
  COMPLETED: [],
  ABORTED: [],
};

export function canTransition(from: MissionState, to: MissionState): boolean {
  return MISSION_TRANSITIONS[from].includes(to);
}

export class MissionCatalog {
  constructor(private store: Store, private content: Content) {}

  /** 서버 시작 때 콘텐츠 파일을 missions 표에 맞춘다. 운영자가 바꾼 값(overrides, enabled)은 유지. */
  sync(): void {
    for (const m of this.content.missions.values()) {
      const exists = this.store.get('SELECT mission_id FROM missions WHERE mission_id = ?', m.id);
      const cols = [m.title, m.description, m.objective,
        json.str({ min_agents: m.min_agents, max_agents: m.max_agents, slot_configs: m.slot_configs ?? null }),
        json.str(m.available_actions), json.str({ areas: m.areas, allowed_areas: m.allowed_areas }),
        json.str(m.success_conditions), json.str(m.failure_conditions), json.str(m.limits), this.content.hash];
      if (exists) {
        this.store.run(`UPDATE missions SET title=?, description=?, objective=?, prerequisites=?, available_actions=?, resource_rules=?,
          completion_conditions=?, failure_conditions=?, limits=?, content_version=? WHERE mission_id=?`, ...cols, m.id);
      } else {
        this.store.run(`INSERT INTO missions (title, description, objective, prerequisites, available_actions, resource_rules,
          completion_conditions, failure_conditions, limits, content_version, mission_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)`, ...cols, m.id);
      }
    }
  }

  /** 운영자 수정이 반영된 정의. */
  def(missionId: string): MissionDef & { enabled: boolean } {
    const base = this.content.missions.get(missionId);
    const row = this.store.get('SELECT enabled, overrides FROM missions WHERE mission_id = ?', missionId);
    if (!base || !row) throw new GameError('MISSION_NOT_FOUND', `없는 미션: ${missionId}`);
    const o = json.parse<MissionOverrides>(row.overrides, {});
    return {
      ...base,
      title: o.title ?? base.title,
      description: o.description ?? base.description,
      limits: { ...base.limits, ...(o.limits ?? {}) },
      enabled: row.enabled === 1,
    };
  }

  list(): (MissionDef & { enabled: boolean })[] {
    return [...this.content.missions.keys()].sort().map((id) => this.def(id));
  }

  patch(missionId: string, p: { enabled?: boolean } & MissionOverrides): MissionDef & { enabled: boolean } {
    this.def(missionId);
    const row = this.store.get('SELECT overrides FROM missions WHERE mission_id = ?', missionId)!;
    const o = json.parse<MissionOverrides>(row.overrides, {});
    if (p.title !== undefined) o.title = p.title;
    if (p.description !== undefined) o.description = p.description;
    if (p.limits) o.limits = { ...(o.limits ?? {}), ...p.limits };
    this.store.run('UPDATE missions SET overrides = ? WHERE mission_id = ?', json.str(o), missionId);
    if (p.enabled !== undefined) this.store.run('UPDATE missions SET enabled = ? WHERE mission_id = ?', p.enabled ? 1 : 0, missionId);
    return this.def(missionId);
  }

  /** 인원에 맞는 자리 구성. */
  slots(def: MissionDef, count: number, roles: (Role | undefined)[]): (SlotDef & { role: Role })[] {
    const cfg = def.slot_configs?.[String(count)];
    return Array.from({ length: count }, (_, i) => {
      const base: SlotDef = cfg?.[i] ?? { slot: i + 1, allowed_areas: def.allowed_areas, start_location: def.start_location };
      const role = (roles[i] ?? base.role ?? ROLES[i % ROLES.length]) as Role;
      return { ...base, slot: i + 1, role };
    });
  }

  initialStages(def: MissionDef): StageStatus[] {
    return def.stages.map((s, i) => ({ id: s.id, title: s.title, status: i === 0 ? 'active' : 'locked' }));
  }
}
