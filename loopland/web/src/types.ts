// 대시보드가 받는 Operator API 응답 모양(필요한 필드만).
export interface Area { id: 'forest' | 'harbor' | 'observatory'; name: string; theme: string; description: string; center: { x: number; y: number } }
export interface Loc { id: string; area: Area['id']; name: string; description: string; x: number; y: number; neighbors: string[] }
export interface RouteDef { id: string; name: string; from: string; to: string; requires_flag?: string; closed_message?: string }
export interface Obj { id: string; name: string; location: string; area: Area['id']; actions: string[]; role: string; summary: string; description: string; initial_state?: Record<string, unknown>; visible_when?: Record<string, unknown>; texts?: Record<string, string> }
export interface ContentData { hash: string; areas: Area[]; locations: Loc[]; routes: RouteDef[]; objects: Obj[]; items: { id: string; name: string; category: string; props?: Record<string, number> }[]; recipes: { id: string; inputs: { item: string; quantity: number }[]; output: { item: string; quantity: number }; station?: string }[]; clues: { id: string; name?: string; title?: string }[] }

export interface Mission { id: string; title: string; structure: string; description: string; objective?: string; areas: string[]; enabled: boolean; min_agents: number; max_agents: number; limits: { actions_max: number; submissions_max: number; proposals_max: number }; slot_configs?: Record<string, unknown[]> }

export interface AgentRow { agent_id: string; display_name: string; provider: string; capability: string; role: string | null; session_id: string | null; status: string; enabled: boolean; last_active_at: string | null; last_action: string | null; consecutive_rejects: number; created_at: string }

export interface Participant { agent_id: string; name: string; provider?: string; slot: number; role: string; location: string; actions_used?: number; status: string }

export interface Stage { id: string; title: string; status: 'locked' | 'active' | 'done' }

export interface SessionRow { session_id: string; mission_id: string; seed: number; state: string; stages: Stage[]; tick: number; submissions_used: number; abort_reason: string | null; created_at: string; started_at: string | null; ended_at: string | null; participants?: { agent_id: string; slot: number; role: string; active: boolean }[] }

export interface Criterion { id: string; label: string; result: string; note?: string }

export interface Artifact { artifact_id: string; session_id: string; mission_id: string; mission_title: string; seed: number; kind: string; title: string; content: any; evaluation: { passed?: boolean; criteria?: Criterion[] } | null; passed: boolean | null; creators: { agent_id: string; name: string | null }[]; operator_note: string; created_at: string }

export interface SessionDetail {
  session: SessionRow;
  mission: { id: string; title: string; structure: string; objective: string };
  world: { light_phase: string; flags: string[]; last_evaluation?: { at: string; by: string; passed: boolean; criteria: Criterion[] }; [k: string]: unknown };
  objects: Record<string, Record<string, unknown>>;
  participants: { agent_id: string; slot: number; role: string; location_id: string; actions_used: number; active: boolean | number; agent: { id: string; name: string; role: string | null; status: string }; inventory: { item: string; category: string; quantity: number; data?: any }[]; clues: { id: string; type: string; title: string; from: string }[] }[];
  artifacts: Artifact[];
  discoveries: { id: string; agent_id: string; agent_name: string | null; type: string; title: string; source: string | null; at: string }[];
}

export interface GlobalWorld { flags: string[]; chronicle: { flag: string; mission_id: string; session_id: string; at: string; note: string }[]; memorial?: any; constellations?: { session_id: string; at: string; shape: string; name: string; stars: [number, number][]; names: string[] }[]; devices?: { site: string; artifact_id: string; name: string; session_id: string; at: string; names: string[]; stats: Record<string, number | boolean> }[] }

/** 대시보드에서 띄운 실행기(GET /api/ops/runs). */
export interface RunAgent { agent_id: string; name: string | null; pid: number | null; status: string; exit_code: number | null; result: Record<string, any> | null; log: string[] }
export interface Run { run_id: string; session_id: string; provider: string; status: string; started_at: string; ended_at: string | null; settings: Record<string, any>; agents: RunAgent[] }
export interface RunProvider { id: string; name: string; available: boolean; needs_model: boolean; default_model: string | null }
