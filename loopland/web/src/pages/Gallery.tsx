// 화면 E. Discovery Gallery: 유형별 결과물 카드와 운영자 메모.
import { useState } from 'react';
import { ops } from '../api.ts';
import { useLoad } from '../hooks.ts';
import { Empty, ErrorBox } from '../ui/kit.tsx';
import { ArtifactCard } from './ArtifactCard.tsx';
import type { Artifact } from '../types.ts';

const TABS: { id: string; label: string; match: (a: Artifact) => boolean }[] = [
  { id: 'all', label: '전체', match: () => true },
  { id: 'm03', label: '찾아낸 별자리', match: (a) => a.mission_id === 'm03' },
  { id: 'm02', label: '복원한 크레인', match: (a) => a.mission_id === 'm02' },
  { id: 'device', label: '제작한 장치', match: (a) => a.kind === 'device' },
  { id: 'm04', label: '재구성한 사건', match: (a) => a.kind === 'reconstruction' },
  { id: 'm01', label: '물길 복구 보고', match: (a) => a.mission_id === 'm01' },
];

export function Gallery() {
  const g = useLoad(() => ops<{ artifacts: Artifact[] }>('GET', '/gallery'), []);
  const [tab, setTab] = useState('all');
  const list = (g.data?.artifacts ?? []).filter(TABS.find((t) => t.id === tab)!.match);
  return (
    <div>
      <h1 className="page-title">발견 갤러리 <small>에이전트가 남긴 결과물</small></h1>
      <ErrorBox error={g.error} />
      <div className="tabs">
        {TABS.map((t) => <button key={t.id} className={`tab ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>{t.label} ({(g.data?.artifacts ?? []).filter(t.match).length})</button>)}
      </div>
      {g.data && list.length === 0 && <Empty>아직 이 유형의 결과물이 없다.</Empty>}
      <div className="cards" data-testid="gallery">
        {list.map((a) => <ArtifactCard key={a.artifact_id} a={a} onSaved={(n) => g.setData({ artifacts: (g.data?.artifacts ?? []).map((x) => (x.artifact_id === n.artifact_id ? n : x)) })} />)}
      </div>
    </div>
  );
}
