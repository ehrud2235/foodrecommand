// 7-5 Communication System: 같은 세션 참가자에게만 메시지와 발견 정보(단서)를 보낸다.
// 단서는 받는 쪽 지식에 복사되고, 처음 발견한 에이전트(origin)는 그대로 남는다(M04 협력 판정).
// 메시지는 행동 수에 들어가지 않는다(D-31). 받는 쪽에는 항상 신뢰할 수 없는 데이터로 표시된다.
import { GameError } from '../../../shared/errors.ts';
import { check } from '../../../shared/validate.ts';
import { json, newId } from '../data/store.ts';
import type { Game, WriteResult } from '../game.ts';
import { advanceStages } from '../mission/progress.ts';

interface MessageBody {
  to: string;
  type: 'text' | 'discovery';
  text?: string;
  clues?: string[];
  client_meta?: Record<string, unknown>;
}

interface ClueRow {
  discovery_id: string;
  clue_type: string;
  title: string;
  data: string;
  data_hash: string;
  origin_agent_id: string;
  source_object: string | null;
}

export function sendMessage(game: Game, agentId: string, raw: unknown): WriteResult {
  const body = check<MessageBody>('api/message.request', raw);
  const { session } = game.sessions.requireOpen(agentId);
  const sessionId = session.session_id;
  const parts = game.sessions.participants(sessionId);
  const others = parts.filter((p) => p.agent_id !== agentId).map((p) => p.agent_id);

  if (body.to === agentId) {
    throw new GameError('INVALID_REQUEST', '자기 자신에게는 메시지를 보낼 수 없다.', `받는 사람: ${[...others, 'all'].join(', ')}`,
      { errors: [{ path: '/to', problem: '자기 자신' }] });
  }
  if (body.to !== 'all' && !others.includes(body.to)) {
    // 다른 세션 에이전트와 없는 id를 구분하지 않는다(다른 세션의 존재를 알리지 않기 위해).
    throw new GameError('RECIPIENT_NOT_IN_SESSION', `${body.to}는 이 세션의 참가자가 아니다.`, `같은 세션 참가자: ${others.join(', ') || '없음'} 또는 all`,
      { to: body.to, participants: others });
  }
  const recipients = body.to === 'all' ? others : [body.to];

  const sent: ClueRow[] = [];
  for (const id of body.clues ?? []) {
    const r = game.store.get<ClueRow>(
      'SELECT discovery_id, clue_type, title, data, data_hash, origin_agent_id, source_object FROM discoveries WHERE discovery_id = ? AND session_id = ? AND holder_agent_id = ?',
      id, sessionId, agentId);
    if (!r) throw new GameError('CLUE_NOT_FOUND', `갖고 있지 않은 단서: ${id}`, 'GET /api/agent/world의 clues에서 내 단서 id를 확인하라.', { clue: id });
    sent.push(r);
  }

  const at = game.now().toISOString();
  const messageId = newId('msg', 4);
  game.store.run(
    'INSERT INTO messages (message_id, session_id, sender_id, recipient_id, message_type, content, clue_ids, timestamp) VALUES (?,?,?,?,?,?,?,?)',
    messageId, sessionId, agentId, body.to, body.type, body.text ?? '', json.str(sent.map((c) => c.discovery_id)), at);

  // 받는 사람마다 단서 복사. 이미 같은 내용을 가진 사람에게는 새로 만들지 않는다.
  const copied: Record<string, string[]> = {};
  for (const to of recipients) {
    copied[to] = [];
    for (const c of sent) {
      const has = game.store.get('SELECT 1 AS x FROM discoveries WHERE session_id = ? AND holder_agent_id = ? AND clue_type = ? AND data_hash = ?',
        sessionId, to, c.clue_type, c.data_hash);
      if (has) continue;
      const id = newId('clu', 4);
      game.store.run(
        `INSERT INTO discoveries (discovery_id, session_id, holder_agent_id, clue_type, title, data, data_hash, origin_agent_id, received_from, source_object, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        id, sessionId, to, c.clue_type, c.title, c.data, c.data_hash, c.origin_agent_id, agentId, c.source_object, at);
      copied[to].push(id);
    }
  }

  const newCopies = Object.values(copied).reduce((n, l) => n + l.length, 0);
  const toLabel = body.to === 'all' ? `전원(${recipients.length}명)` : body.to;
  game.logger.log({
    type: 'message', session_id: sessionId, agent_id: agentId, ok: true, action: 'MESSAGE', target: body.to,
    summary: sent.length ? `메시지 → ${toLabel}: 단서 ${sent.length}개${body.text ? ` · ${body.text.slice(0, 60)}` : ''}` : `메시지 → ${toLabel}: ${(body.text ?? '').slice(0, 80)}`,
    payload: {
      message_id: messageId, type: body.type, text: body.text ?? '', delivered_to: recipients,
      clues: sent.map((c) => ({ id: c.discovery_id, type: c.clue_type })), copies: copied, client_meta: body.client_meta ?? null,
    },
    tick: session.tick,
  });
  // 단서를 나누는 것이 단계 조건일 수 있다(M04 기록 교환).
  const stageChanges = sent.length ? advanceStages(game, sessionId) : [];
  game.store.afterCommit(() => game.logger.bus.emit('message', { session_id: sessionId, message_id: messageId, from: agentId, to: body.to }));
  game.noteRequest(agentId, { ok: true, action: 'MESSAGE' });
  // 받는 쪽도 협력 상태가 바뀔 수 있다(최근 메시지를 받음).
  for (const to of recipients) game.refreshStatus(to);
  return {
    ok: true, status: 200, tick: session.tick,
    data: { message_id: messageId, delivered_to: recipients, shared_clues: sent.map((c) => c.discovery_id), new_copies: newCopies, stage_changes: stageChanges },
  };
}
