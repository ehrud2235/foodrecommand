// M01 사라진 물길 풀이 스크립트. 관찰 → 원인 좁히기 → 복구 → 제출. 정답을 미리 알지 않는다.
import { ScriptedAgent } from './agent.ts';

export async function solveM01(a: ScriptedAgent): Promise<Record<string, unknown>> {
  await a.refresh();
  // 1. 흐름 추적: 샘은 정상인가, 물은 어디서 끊기는가
  await a.moveTo('forest.spring');
  await a.inspect('dew_spring');
  await a.moveTo('forest.channel');
  await a.inspect('channel_bed');
  const stop = a.clues('flow_stop_point')[0]?.data.stop;
  if (!stop) throw new Error('물이 끊긴 지점을 찾지 못했다');

  // 2~3. 원인 규명과 복구
  let cause: string;
  let evidence: string[];
  if (stop === 'channel') {
    cause = 'shard_pile';
    await a.inspect('shard_pile');
    for (let i = 0; i < 5; i++) {
      const r = await a.act('COLLECT', 'shard_pile', { quantity: 3 }, false);
      if (!r.body.ok) break;
    }
    evidence = a.clues('pooling_mark').map((c) => c.id);
  } else {
    await a.moveTo('forest.sluice');
    const gate = await a.inspect('sluice_gate');
    if (gate.body.data.result.details.open === false) {
      cause = 'mirror_misaligned';
      await a.ensurePhase(['dawn', 'noon']);
      await a.moveTo('forest.sluice');
      await a.inspect('sluice_gate');
      await a.moveTo('forest.grove');
      // 빛줄기가 빗나가는 패널을 바른 방향으로 돌린다. 아직 틀린 채로 있는 패널의 단서만 쓴다.
      for (let i = 0; i < 4; i++) {
        const panels: string[] = (await a.inspect('mirror_array')).body.data.result.details.panels;
        const wrong = a.clues('beam_path').find((c) => panels[c.data.panel - 1] === c.data.facing);
        if (!wrong) break;
        await a.act('USE', 'mirror_array', { operation: 'set_panel', panel: wrong.data.panel, facing: wrong.data.should_face });
      }
      evidence = [...a.clues('dark_sensor'), ...a.clues('beam_path')].map((c) => c.id);
    } else {
      cause = 'root_knot';
      // 연화제: 수지(아무 때나) + 새벽 이슬
      await a.moveTo('forest.spring');
      if (!a.has('amber_resin')) await a.act('COLLECT', 'resin_tree');
      await a.ensurePhase(['dawn']);
      await a.moveTo('forest.spring');
      await a.act('COLLECT', 'dew_spring');
      await a.act('COMBINE', undefined, { inputs: [{ item: 'amber_resin', quantity: 1 }, { item: 'dew_water', quantity: 1 }] });
      await a.ensurePhase(['dusk']);
      await a.moveTo('forest.sluice');
      await a.inspect('sluice_gate');
      await a.act('USE', 'root_knot', { operation: 'apply', item: 'softening_tonic' });
      evidence = a.clues('root_trace').map((c) => c.id);
    }
  }

  // 복구 확인
  await a.moveTo('forest.channel');
  await a.inspect('channel_bed');
  // 4. 보고
  return {
    cause,
    evidence: [...new Set(evidence)],
    fix_summary: `물이 끊긴 지점(${stop === 'channel' ? '수로 중간' : '수문'})을 따라가 원인을 찾았고 ${cause}를 해결했다.`,
  };
}
