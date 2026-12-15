import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONTENT_DIR, loadContent } from '../../server/src/content/loader.ts';

test('콘텐츠: 섬 3, 장소 13, 오브젝트 29, 미션 5를 스키마 검사와 함께 읽는다', () => {
  const c = loadContent();
  assert.equal(c.areas.size, 3);
  assert.equal(c.locations.size, 13);
  assert.equal(c.objects.size, 29);
  assert.deepEqual([...c.missions.keys()].sort(), ['m01', 'm02', 'm03', 'm04', 'm05']);
  assert.match(c.hash, /^[0-9a-f]{16}$/, '콘텐츠 버전(해시 앞 16자)');
  for (const m of c.missions.values()) {
    assert.ok(m.stages.length >= 3, `${m.id} 단계가 3개 이상`);
    assert.ok(c.locations.has(m.start_location), `${m.id} 시작 장소`);
  }
});

function brokenCopy(edit: (dir: string) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'loopland-content-'));
  cpSync(CONTENT_DIR, dir, { recursive: true });
  edit(dir);
  return dir;
}

function editJson(file: string, fn: (j: any) => void) {
  const j = JSON.parse(readFileSync(file, 'utf8'));
  fn(j);
  writeFileSync(file, JSON.stringify(j));
}

test('틀린 콘텐츠는 서버 시작 전에 거부된다: 한쪽 방향 이웃', () => {
  const dir = brokenCopy((d) => editJson(join(d, 'areas.json'), (j) => {
    const l = j.locations.find((x: any) => x.id === 'forest.landing');
    l.neighbors.push('forest.spring');
  }));
  try {
    assert.throws(() => loadContent(dir), /콘텐츠 오류[\s\S]*forest\.spring/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('틀린 콘텐츠는 서버 시작 전에 거부된다: 없는 장소에 놓인 오브젝트', () => {
  const dir = brokenCopy((d) => editJson(join(d, 'objects.json'), (j) => { j.objects[0].location = 'forest.nowhere'; }));
  try {
    assert.throws(() => loadContent(dir), /콘텐츠 오류[\s\S]*forest\.nowhere/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('틀린 콘텐츠는 서버 시작 전에 거부된다: 스키마 위반', () => {
  const dir = brokenCopy((d) => editJson(join(d, 'missions', 'm01.json'), (j) => { j.limits.actions_max = 'many'; }));
  try {
    assert.throws(() => loadContent(dir), /콘텐츠 오류[\s\S]*m01\.json \/limits\/actions_max/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
