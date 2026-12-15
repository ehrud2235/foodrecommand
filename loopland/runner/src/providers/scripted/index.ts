// 스크립트 공급자: 미션별 풀이 규칙으로 움직인다. 키가 필요 없고, API 경로 검증과 시연에 쓴다.
import type { LooplandClient } from '../../client.ts';
import { ScriptedAgent, type Log } from './agent.ts';
import { solveM01 } from './m01.ts';

const SOLVERS: Record<string, (a: ScriptedAgent) => Promise<Record<string, unknown>>> = {
  m01: solveM01,
};

export interface RunResult {
  mission_id: string;
  passed: boolean;
  state: string;
  actions: number;
  submissions: number;
  evaluation: unknown;
}

/** 배정된 미션을 끝까지 진행하고 제출한다. 통과 못 하면 남은 제출 수만큼 다시 살핀 뒤 제출. */
export async function runScripted(api: LooplandClient, log: Log = () => {}): Promise<RunResult> {
  const m = await api.mission();
  if (!m.body.ok) throw new Error(`미션 조회 실패: ${m.body.error.code} ${m.body.error.message}`);
  const missionId: string = m.body.data.mission.id;
  const solve = SOLVERS[missionId];
  if (!solve) throw new Error(`스크립트 공급자가 아직 풀 수 없는 미션: ${missionId}`);
  log(`미션 ${missionId} "${m.body.data.mission.title}" 시작 (시드 ${m.body.data.seed})`);
  const agent = new ScriptedAgent(api, log);
  const answer = await solve(agent);
  const r = await api.submit(answer);
  const ev = r.body.ok ? r.body.data.evaluation : r.body.error.details?.evaluation;
  log(`제출 → ${r.status} ${r.body.ok ? r.body.data.state : r.body.error.code}`);
  return {
    mission_id: missionId, passed: r.body.ok, state: r.body.ok ? r.body.data.state : String(r.body.error.details?.state ?? r.body.error.code),
    actions: agent.actions, submissions: 1, evaluation: ev,
  };
}
