// 서버, 실행기, 대시보드가 함께 쓰는 타입.

export const AGENT_STATUSES = ['DISCONNECTED', 'CONNECTING', 'IDLE', 'EXPLORING', 'COLLABORATING', 'COMPLETED', 'ERROR'] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];

export const MISSION_STATES = ['AVAILABLE', 'ACCEPTED', 'IN_PROGRESS', 'SUBMITTED', 'COMPLETED', 'ABORTED'] as const;
export type MissionState = (typeof MISSION_STATES)[number];

export const ROLES = ['explorer', 'analyst', 'architect'] as const;
export type Role = (typeof ROLES)[number];

export const ACTIONS = ['MOVE', 'INSPECT', 'COLLECT', 'COMBINE', 'CREATE', 'USE', 'PROPOSE'] as const;
export type ActionName = (typeof ACTIONS)[number];
/** MESSAGE와 SUBMIT는 별도 엔드포인트(/message, /submit)로 받는다. */
export type ObjectAction = 'INSPECT' | 'COLLECT' | 'USE' | 'PROPOSE';

export const LIGHT_PHASES = ['dawn', 'noon', 'dusk', 'night'] as const;
export type LightPhase = (typeof LIGHT_PHASES)[number];

// ---------- 콘텐츠 정의 (content/*.json) ----------

export interface AreaDef {
  id: string;
  name: string;
  theme: string;
  description: string;
  center: { x: number; y: number };
}

export interface LocationDef {
  id: string;
  area: string;
  name: string;
  description: string;
  x: number;
  y: number;
  neighbors: string[];
}

export interface RouteDef {
  id: string;
  name: string;
  from: string;
  to: string;
  /** 이 전역 플래그가 켜져야 열린다. 없으면 늘 열림. */
  requires_flag?: string;
  closed_message?: string;
  closed_hint?: string;
}

export interface WorldContent {
  areas: AreaDef[];
  locations: LocationDef[];
  routes: RouteDef[];
}

export interface ObjectDef {
  id: string;
  name: string;
  location: string;
  actions: ObjectAction[];
  /** 고유 역할(콘텐츠 품질 검사에 쓰는 설명) */
  role: string;
  summary: string;
  description: string;
  /** 세션을 만들 때 objects.state의 처음 값 */
  initial_state?: Record<string, unknown>;
  /** 이 조건일 때만 world 응답에 보인다 */
  visible_when?: Condition;
  /** 행동 결과 문장. 코드의 오브젝트 처리기가 키로 꺼내 쓴다. `{이름}`은 값으로 바뀐다. */
  texts?: Record<string, string>;
}

export interface ItemProps {
  light?: number;
  power?: number;
  pump?: number;
  pull?: number;
  seal?: number;
  weight?: number;
  /** 장치 뼈대가 될 수 있는가 (M05) */
  frame?: boolean;
}

export interface ItemDef {
  id: string;
  name: string;
  category: 'material' | 'part';
  description: string;
  props?: ItemProps;
}

export interface RecipeDef {
  id: string;
  inputs: { item: string; quantity: number }[];
  output: { item: string; quantity: number };
  /** 이 시설 오브젝트가 있는 장소에서만 된다 */
  station: 'workbench' | 'furnace' | null;
  description: string;
}

export interface ClueDef {
  id: string;
  title: string;
  description: string;
  missions: string[];
  /** 조합으로 만들어지는 단서의 문장 틀 */
  text?: string;
}

/** 조건식. 모든 키를 만족해야 참. */
export interface Condition {
  phase?: LightPhase[];
  flags_all?: string[];
  flags_none?: string[];
  global_all?: string[];
  global_none?: string[];
  mission?: string[];
}

export interface StageDef {
  id: string;
  title: string;
  description: string;
}

export interface SlotDef {
  slot: number;
  role?: string;
  allowed_areas: string[];
  start_location: string;
}

export interface MissionDef {
  id: string;
  title: string;
  structure: string;
  description: string;
  objective: string;
  areas: string[];
  allowed_areas: string[];
  start_location: string;
  min_agents: number;
  max_agents: number;
  /** 인원별 자리 구성. 없으면 모든 참가자가 allowed_areas, start_location을 쓴다. */
  slot_configs?: Record<string, SlotDef[]>;
  available_actions: string[];
  constraints: string[];
  success_conditions: string[];
  failure_conditions: string[];
  stages: StageDef[];
  limits: { actions_max: number; submissions_max: number; proposals_max: number };
  initial_info: { common: string[]; by_role?: Partial<Record<Role, string[]>> };
  submission_schema: Record<string, unknown>;
  world_change: { flag: string; description: string };
}

export interface ContentBundle {
  world: WorldContent;
  objects: ObjectDef[];
  missions: MissionDef[];
  hash: string;
}
