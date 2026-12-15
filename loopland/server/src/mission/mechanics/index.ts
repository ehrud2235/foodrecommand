// 미션별 규칙 플러그인 목록. Phase 2부터 m01~m05를 채운다.
import type { LightPhase, MissionDef } from '../../../../shared/types.ts';
import { createRng } from '../../../../shared/rng.ts';

export interface MissionSetup {
  /** 에이전트에게 직접 보이지 않는 변형 값 */
  variant: Record<string, unknown>;
  light_phase: LightPhase;
  /** 세션 세계 상태에 더할 값 */
  world: Record<string, unknown>;
  /** 오브젝트 처음 상태 덮어쓰기 */
  objects: Record<string, Record<string, unknown>>;
}

export interface Mechanic {
  setup(def: MissionDef, seed: number, globalFlags: string[]): MissionSetup;
}

const registry = new Map<string, Mechanic>();

export function registerMechanic(missionId: string, m: Mechanic): void {
  registry.set(missionId, m);
}

export function mechanicFor(missionId: string): Mechanic | undefined {
  return registry.get(missionId);
}

/** 메커닉이 없는 미션의 기본 준비: 시드로 빛의 위상만 정한다. */
export function defaultSetup(def: MissionDef, seed: number): MissionSetup {
  const rng = createRng(seed, `${def.id}:light`);
  return { variant: {}, light_phase: rng.pick(['dawn', 'noon', 'night'] as const), world: {}, objects: {} };
}

export function setupFor(def: MissionDef, seed: number, globalFlags: string[]): MissionSetup {
  const m = registry.get(def.id);
  return m ? m.setup(def, seed, globalFlags) : defaultSetup(def, seed);
}
