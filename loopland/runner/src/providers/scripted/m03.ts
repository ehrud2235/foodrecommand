// M03 사라진 별자리 풀이 스크립트. 캐비닛(기록 5개) → 일지(렌즈가 깨진 해) → 망원경(빈자리) → 명판(별 개수)
// → 깨진 해를 뺀 기록의 합집합을 가설로 천구의에 넣어 확인 → 제출.
// 여럿이 배정되면 자리 1만 풀고 나머지는 세션이 끝날 때까지 기다린다(스크립트 기준선).
import { ScriptedAgent } from './agent.ts';
import { waitForEnd, type WaitOptions } from './wait.ts';

type Star = [number, number];

/** 믿을 수 있는 기록(깨진 해 제외)의 합집합. 기록마다 구름에 가린 별이 빠져 있으니 합쳐야 전체가 된다. */
export function unionOf(records: { year: number; stars: Star[] }[], excludedYear: number): Star[] {
  const seen = new Map<string, Star>();
  for (const r of records) if (r.year !== excludedYear) for (const s of r.stars) seen.set(`${s[0]},${s[1]}`, [s[0], s[1]]);
  return [...seen.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

export async function solveM03(a: ScriptedAgent, opts: WaitOptions = {}): Promise<Record<string, unknown> | null> {
  const mission = (await a.api.mission()).body.data;
  if (mission.slot.index !== 1) return waitForEnd(a, opts);
  await a.refresh();

  // 1. 조사와 수집(리프트 → 보관실 → 돔 → 회랑 순서로 한 바퀴)
  await a.travel('observatory.archive');
  await a.act('COLLECT', 'record_cabinet', { quantity: 5 });
  await a.inspect('observer_logbook');
  await a.moveTo('observatory.dome');
  await a.inspect('great_telescope');
  await a.moveTo('observatory.gallery');
  await a.inspect('constellation_plaque');

  const cracked = a.clues('cracked_lens_year')[0];
  const count = a.clues('star_count')[0];
  const records = a.clues('star_record').map((c) => c.data as { year: number; stars: Star[] });
  if (!cracked || !count || records.length < 5) throw new Error('별 기록이나 판별 단서를 다 모으지 못했다');
  const excluded = Number(cracked.data.year);
  const stars = unionOf(records, excluded);
  a.log(`가설: ${excluded}년 기록을 뺀 합집합 ${stars.length}개 (명판 ${count.data.count}개)`);

  // 2. 천구의로 확인(정상 기록 4개와 모순이 없고 개수가 맞아야 한다)
  await a.moveTo('observatory.dome');
  const r = await a.act('PROPOSE', 'star_globe', { kind: 'hypothesis', text: `${excluded}년 기록을 뺀 합집합`, data: { stars } });
  const fb = r.body.data.result.details.feedback as { consistent_records: number; total_records: number; count_matches: boolean };
  if (!fb.count_matches || fb.consistent_records < fb.total_records - 1) throw new Error(`천구의가 가설을 받아들이지 않았다: ${JSON.stringify(fb)}`);

  return { stars, excluded_year: excluded, evidence: [cracked.id, count.id] };
}
