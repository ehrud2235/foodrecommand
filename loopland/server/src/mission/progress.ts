// 단계 진행: 행동·제출이 적용된 뒤 메커닉의 판정으로 단계를 순서대로 완료한다.
import type { MissionDef } from '../../../shared/types.ts';
import type { Game } from '../game.ts';
import type { SessionRow } from '../session/sessions.ts';
import { mechanicFor, type MissionView } from './mechanics/index.ts';
import type { StageStatus } from './missions.ts';

export function missionViewOf(game: Game, session: SessionRow, def: MissionDef): MissionView {
  const teamClues = new Set(game.store.all<{ clue_type: string }>('SELECT DISTINCT clue_type FROM discoveries WHERE session_id = ?', session.session_id).map((r) => r.clue_type));
  return { store: game.store, session, def, sw: game.world.session(session.session_id), global: game.world.global(), teamClues, content: game.content };
}

/** 활성 단계의 조건이 맞으면 완료하고 다음 단계를 연다. 바뀐 단계 목록을 돌려준다. extraDone은 판정 밖에서 완료된 단계(보고). */
export function advanceStages(game: Game, sessionId: string, extraDone: string[] = []): StageStatus[] {
  const session = game.sessions.get(sessionId);
  const def = game.missions.def(session.mission_id);
  const mech = mechanicFor(def.id);
  const met = mech ? mech.stagesMet(missionViewOf(game, session, def)) : new Set<string>();
  for (const id of extraDone) met.add(id);
  const stages = session.stages.map((s) => ({ ...s }));
  const changed: StageStatus[] = [];
  for (let i = 0; i < stages.length; i++) {
    const s = stages[i];
    if (s.status === 'done') continue;
    if (s.status !== 'active' || !met.has(s.id)) break;
    s.status = 'done';
    changed.push({ ...s });
    game.logger.log({ type: 'stage', session_id: sessionId, ok: true, action: 'STAGE_DONE', target: s.id, summary: `단계 완료: ${s.title}`, tick: session.tick });
    const next = stages[i + 1];
    if (next && next.status === 'locked') {
      next.status = 'active';
      changed.push({ ...next });
    }
  }
  if (changed.length) game.sessions.saveStages(sessionId, stages);
  return changed;
}
