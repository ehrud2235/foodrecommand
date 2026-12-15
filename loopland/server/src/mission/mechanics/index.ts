// 미션별 규칙 플러그인 목록: 시드 변형, 단계 판정, 제출 평가.
import type { LightPhase, MissionDef } from '../../../../shared/types.ts';
import { createRng } from '../../../../shared/rng.ts';
import type { Content } from '../../content/loader.ts';
import type { Store } from '../../data/store.ts';
import type { SessionRow } from '../../session/sessions.ts';
import type { GlobalState, SessionWorld } from '../../world/world.ts';

export interface MissionSetup {
  /** 에이전트에게 직접 보이지 않는 변형 값 */
  variant: Record<string, unknown>;
  light_phase: LightPhase;
  /** 세션 세계 상태에 더할 값 */
  world: Record<string, unknown>;
  /** 오브젝트 처음 상태 덮어쓰기 */
  objects: Record<string, Record<string, unknown>>;
  /** 참가자마다 받는 시작 자원(M05 시작 키트) */
  inventory?: { item: string; quantity: number }[];
}

/** 단계 판정·평가가 보는 세션 전체 모습(팀 기준). */
export interface MissionView {
  store: Store;
  session: SessionRow;
  def: MissionDef;
  sw: SessionWorld;
  global: GlobalState;
  /** 세션 참가자 누구라도 가진 단서 유형 */
  teamClues: Set<string>;
  /** 콘텐츠(자원 속성·이름) */
  content: Content;
}

export type CriterionResult = 'pass' | 'fail' | 'info' | 'n/a';

export interface Criterion {
  id: string;
  label: string;
  result: CriterionResult;
  note?: string;
}

export interface Evaluation {
  passed: boolean;
  criteria: Criterion[];
}

/** 제출 평가에 넘기는 값. evidence 단서는 이미 제출자 보유가 확인된 상태. */
export interface SubmissionInput {
  answer: Record<string, unknown>;
  submitterId: string;
  /** 제출 답에 적힌 단서 id → 유형 */
  evidenceTypes: Map<string, string>;
  /** 제출 답에 적힌 단서 id → 처음 발견한 에이전트 */
  evidenceOrigins: Map<string, string>;
}

/** 통과 뒤 전역 상태를 고칠 때 넘기는 값 */
export interface PassContext {
  global: GlobalState;
  sessionId: string;
  at: string;
  participantNames: string[];
}

export interface Mechanic {
  setup(def: MissionDef, seed: number, globalFlags: string[]): MissionSetup;
  /** 지금 조건을 만족하는 단계 id(마지막 보고 단계 제외). 순서대로 하나씩 완료 처리한다. */
  stagesMet(v: MissionView): Set<string>;
  /** 목표·증거·원인 등 미션 고유 항목. 자원·교환 항목은 공통 코드가 붙인다. */
  evaluate(v: MissionView, s: SubmissionInput): Criterion[];
  /** 통과했을 때 남길 결과물. 없으면 공통 탐험 기록(expedition_record). existing이면 이미 있는 결과물(M05 장치)에 평가를 붙이고 내용을 바꾼다. */
  artifact?(v: MissionView, s: SubmissionInput): { kind: string; title: string; content: Record<string, unknown> } | { existing: string; content: Record<string, unknown> };
  /** 통과했을 때 전역 상태에 더할 것(전역 플래그와 연대기는 공통 코드가 처음 한 번만 붙인다). */
  afterPass?(v: MissionView, s: SubmissionInput, ctx: PassContext): void;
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
