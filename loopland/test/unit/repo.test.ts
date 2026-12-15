// 소스 파일이 .gitignore에 걸려 저장소에서 빠지지 않았는지 본다.
// 2026-12-15: ignore 규칙 "data"가 server/src/data까지 빼서 내려받은 사본이 실행되지 않았다(USER-WIN 1차 확인).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const SOURCES = [
  'server', 'runner', 'shared', 'content', 'test', 'docs', 'web/src', 'web/index.html', 'web/vite.config.ts', 'web/tsconfig.json',
  'package.json', 'package-lock.json', 'tsconfig.json', 'README.md', 'Dockerfile', '.dockerignore', 'windows-start.bat',
];

let inGit = true;
try { execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { stdio: 'ignore' }); } catch { inGit = false; }

test('소스 파일이 .gitignore로 빠지지 않는다', { skip: inGit ? false : 'git 저장소가 아니다(ZIP으로 받은 사본 등)' }, () => {
  const out = execFileSync('git', ['ls-files', '--others', '--ignored', '--exclude-standard', '--', ...SOURCES], { encoding: 'utf8' }).trim();
  assert.equal(out, '', `무시되어 저장소에 들어가지 않는 파일:\n${out}`);
});
