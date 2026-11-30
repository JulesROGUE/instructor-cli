import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { findProjectRoot, localFile } from '../src/paths.js';
import { loadAllTasks } from '../src/tasks.js';

const task = (name) => `---\ntask: ${name}\n---\n\nDo ${name}.\n`;

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'instructor-proj-'));
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
  return dir;
}

test('localFile: INSTRUCTOR.md by default', () => {
  const dir = project({});
  assert.equal(localFile(dir), path.join(dir, 'INSTRUCTOR.md'));
});

test('localFile: reuses an existing INSTRUCTION.md', () => {
  const dir = project({ 'INSTRUCTION.md': task('a') });
  assert.equal(localFile(dir), path.join(dir, 'INSTRUCTION.md'));
});

test('INSTRUCTION.md marks the project root and its tasks are loaded', () => {
  const dir = project({ 'INSTRUCTION.md': task('from-instruction') });
  const sub = path.join(dir, 'sub');
  fs.mkdirSync(sub);
  assert.equal(findProjectRoot(sub), dir);
  const { tasks } = loadAllTasks(sub);
  assert.deepEqual(tasks.map((t) => [t.name, t.scope]), [['from-instruction', 'project']]);
});

test('both files are loaded, INSTRUCTOR.md wins on duplicate names', () => {
  const dir = project({ 'INSTRUCTOR.md': task('a') + '\n' + task('b'), 'INSTRUCTION.md': task('a') + '\n' + task('c') });
  const { tasks, shadowed } = loadAllTasks(dir);
  assert.deepEqual(tasks.map((t) => [t.name, path.basename(t.file)]), [
    ['a', 'INSTRUCTOR.md'],
    ['b', 'INSTRUCTOR.md'],
    ['c', 'INSTRUCTION.md'],
  ]);
  assert.equal(shadowed.length, 1);
});

test('findProjectRoot never climbs to the home folder', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'instructor-fakehome-'));
  fs.mkdirSync(path.join(home, '.git'));
  fs.mkdirSync(path.join(home, '.instructor'));
  const proj = path.join(home, 'Downloads', 'site');
  fs.mkdirSync(path.join(proj, 'css'), { recursive: true });
  assert.equal(findProjectRoot(proj, home), proj, 'no marker: the folder itself, not ~');
  assert.equal(findProjectRoot(path.join(proj, 'css'), home), path.join(proj, 'css'));
  fs.writeFileSync(path.join(proj, 'package.json'), '{}');
  assert.equal(findProjectRoot(path.join(proj, 'css'), home), proj, 'markers below home still work');
  assert.equal(findProjectRoot(home, home), home, 'started in ~ itself: ~');
});
