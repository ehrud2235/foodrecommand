// G. Evaluation Engine: 제출 검사 → 항목별 평가 → 완료(결과물, 세계 변화) 또는 반려(남은 제출 수, 다 쓰면 중단).
// 평가는 결정론 규칙만 쓴다. 종합 점수는 없다(설계 9-5, CONTENT_DESIGN M05).
import { GameError } from '../../../shared/errors.ts';
import { check, checkWith } from '../../../shared/validate.ts';
import { json, newId } from '../data/store.ts';
import type { Game, WriteResult } from '../game.ts';
import { usageStatsOf } from '../interaction/kit.ts';
import { mechanicFor, type Criterion, type Evaluation } from '../mission/mechanics/index.ts';
import { advanceStages, missionViewOf } from '../mission/progress.ts';

/** 답 안의 단서 id(evidence, test_evidence 필드). */
function evidenceIds(answer: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const k of ['evidence', 'test_evidence']) {
    const v = answer[k];
    if (Array.isArray(v)) out.push(...v.filter((x): x is string => typeof x === 'string'));
  }
  return [...new Set(out)];
}


export function submit(game: Game, agentId: string, raw: unknown): WriteResult {
  const body = check<{ answer: Record<string, unknown> }>('api/submit.request', raw);
  const cur = game.sessions.current(agentId);
  if (!cur) throw new GameError('NO_ACTIVE_SESSION', '배정된 탐험 세션이 없다.', '운영자가 세션을 시작할 때까지 기다려라.');
  if (cur.session.state === 'COMPLETED') throw new GameError('ALREADY_COMPLETED', '이 미션은 이미 완료됐다.', 'GET /api/agent/mission의 last_evaluation을 보라.');
  const { session } = game.sessions.requireOpen(agentId);
  const def = game.missions.def(session.mission_id);
  const mech = mechanicFor(def.id);
  if (!mech) throw new GameError('ACTION_NOT_ALLOWED', '이 미션은 아직 제출을 받을 수 없다.');
  if (session.submissions_used >= def.limits.submissions_max) {
    throw new GameError('LIMIT_REACHED', `제출은 ${def.limits.submissions_max}번까지다.`, undefined, { submissions_used: session.submissions_used });
  }
  const answer = checkWith<Record<string, unknown>>(def.submission_schema, body.answer);
  const evidenceTypes = new Map<string, string>();
  const evidenceOrigins = new Map<string, string>();
  for (const id of evidenceIds(answer)) {
    const r = game.store.get('SELECT clue_type, origin_agent_id FROM discoveries WHERE discovery_id = ? AND session_id = ? AND holder_agent_id = ?', id, session.session_id, agentId);
    if (!r) throw new GameError('CLUE_NOT_FOUND', `갖고 있지 않은 단서: ${id}`, 'GET /api/agent/world의 clues에서 내 단서 id를 확인하라.', { clue: id });
    evidenceTypes.set(id, String(r.clue_type));
    evidenceOrigins.set(id, String(r.origin_agent_id));
  }
  const input = { answer, submitterId: agentId, evidenceTypes, evidenceOrigins };

  game.sessions.markInProgress(session);
  game.sessions.setState(game.sessions.get(session.session_id), 'SUBMITTED');
  const view = missionViewOf(game, game.sessions.get(session.session_id), def);
  const criteria: Criterion[] = mech.evaluate(view, input);
  const stats = usageStatsOf(view.sw);
  const fmt = (m: Record<string, number>) => Object.entries(m).map(([k, v]) => `${game.content.items.get(k)?.name ?? k} ${v}`).join(', ') || '없음';
  criteria.push({ id: 'resources', label: '자원 활용', result: 'info', note: `수집: ${fmt(stats.collected)} / 제작: ${fmt(stats.crafted)} / 사용: ${fmt(stats.used)}` });
  const parts = game.sessions.participants(session.session_id);
  const msgCount = Number(game.store.get('SELECT COUNT(*) AS n FROM messages WHERE session_id = ?', session.session_id)?.n ?? 0);
  const shared = Number(game.store.get('SELECT COUNT(*) AS n FROM discoveries WHERE session_id = ? AND received_from IS NOT NULL', session.session_id)?.n ?? 0);
  criteria.push({ id: 'exchange', label: '정보 교환', result: 'info', note: parts.length > 1 ? `메시지 ${msgCount}개, 공유된 단서 ${shared}개` : `공유 ${shared}회 (1인 세션)` });
  if (!criteria.some((c) => c.id === 'artifact')) criteria.push({ id: 'artifact', label: '결과물 조건', result: 'n/a' });
  const evaluation: Evaluation = { passed: criteria.every((c) => c.result !== 'fail'), criteria };

  const at = game.now().toISOString();
  const used = session.submissions_used + 1;
  game.store.run('UPDATE sessions SET submissions_used = ? WHERE session_id = ?', used, session.session_id);
  const sw = game.world.session(session.session_id);
  sw.last_evaluation = { at, by: agentId, passed: evaluation.passed, criteria };
  game.world.saveSession(session.session_id, sw);
  const tick = session.tick;

  if (!evaluation.passed) {
    const left = def.limits.submissions_max - used;
    game.logger.log({ type: 'submit', session_id: session.session_id, agent_id: agentId, ok: false, code: 'SUBMISSION_REJECTED', action: 'SUBMIT',
      summary: `제출 반려 (남은 제출 ${left})`, payload: { answer, evaluation }, tick });
    let state = 'IN_PROGRESS';
    if (left <= 0) state = game.sessions.abort(session.session_id, `제출 ${def.limits.submissions_max}회를 모두 통과하지 못했다`).state;
    else game.sessions.setState(game.sessions.get(session.session_id), 'IN_PROGRESS');
    game.noteRequest(agentId, { ok: false, action: 'SUBMIT' });
    return {
      ok: false, tick,
      error: new GameError('SUBMISSION_REJECTED', left > 0 ? `제출이 통과하지 못했다. 남은 제출 ${left}번.` : '마지막 제출도 통과하지 못해 세션이 중단됐다.',
        '항목별 결과(details.evaluation)를 보고 빠진 것을 채워라.', { evaluation, submissions_left: left, state }),
    };
  }

  // 통과: 결과물(미션이 정하지 않으면 탐험 기록), 전역 세계 변화(처음 한 번), 미션별 전역 갱신, 마지막 단계 완료
  const art = mech.artifact?.(view, input) ?? {
    kind: 'expedition_record', title: `${def.title} 탐험 기록`, content: { mission_id: def.id, seed: session.seed, answer, submitted_by: agentId },
  };
  let artifactId: string;
  if ('existing' in art) {
    // 이미 만든 결과물(M05 장치)에 평가를 붙인다. 같은 세션의 결과물만.
    artifactId = art.existing;
    game.store.run('UPDATE artifacts SET content = ?, evaluation = ? WHERE artifact_id = ? AND session_id = ?', json.str(art.content), json.str(evaluation), artifactId, session.session_id);
  } else {
    artifactId = newId('art', 4);
    game.store.run(`INSERT INTO artifacts (artifact_id, session_id, kind, title, creator_ids, content, evaluation, created_at) VALUES (?,?,?,?,?,?,?,?)`,
      artifactId, session.session_id, art.kind, art.title, json.str(parts.map((p) => p.agent_id)), json.str(art.content), json.str(evaluation), at);
  }
  const worldChanges: string[] = [];
  const g = game.world.global();
  if (!g.flags.includes(def.world_change.flag)) {
    g.flags.push(def.world_change.flag);
    g.chronicle.push({ flag: def.world_change.flag, mission_id: def.id, session_id: session.session_id, at, note: def.world_change.description });
    worldChanges.push(def.world_change.flag);
    game.logger.log({ type: 'world_change', session_id: session.session_id, agent_id: agentId, ok: true, action: 'global', target: def.world_change.flag, summary: def.world_change.description, tick });
  }
  mech.afterPass?.(view, input, { global: g, sessionId: session.session_id, at, participantNames: parts.map((p) => game.agents.get(p.agent_id).display_name) });
  game.world.saveGlobal(g);
  // 통과는 미션 전체 완료: 남은 단계도 모두 완료로 표시한다.
  const stageChanges = advanceStages(game, session.session_id, def.stages.map((s) => s.id));
  game.logger.log({ type: 'submit', session_id: session.session_id, agent_id: agentId, ok: true, action: 'SUBMIT', summary: `제출 통과: ${def.title} 완료`, payload: { answer, evaluation, artifact_id: artifactId }, tick });
  game.sessions.complete(session.session_id);
  game.noteRequest(agentId, { ok: true, action: 'SUBMIT' });
  return {
    ok: true, status: 200, tick,
    data: { state: 'COMPLETED', evaluation, artifact_id: artifactId, world_changes: worldChanges, stage_changes: stageChanges, submissions_used: used },
  };
}
