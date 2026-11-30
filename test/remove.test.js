import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { applyRemoval, findDeclaredTasks } from '../src/commands/remove.js';
import { parseTasks, removeTasks, taskNames } from '../src/parser.js';

process.env.INSTRUCTOR_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'instructor-home-'));

const task = (name, body = `Do ${name}.`) => `---\ntask: ${name}\n---\n\n${body}\n`;

test('removeTasks: drops only the named blocks, keeps the header', () => {
  const src = `# My tasks\n\nIntro text.\n\n${task('a')}\n${task('b', 'Line 1\n\nLine 2')}\n${task('c')}`;
  const out = removeTasks(src, ['b']);
  assert.deepEqual(taskNames(out), ['a', 'c']);
  assert.match(out, /^# My tasks\n\nIntro text\./);
  assert.ok(!out.includes('Line 1'));
  assert.deepEqual(parseTasks(out).map((t) => t.prompt), ['Do a.', 'Do c.']);
  assert.equal(removeTasks(task('a'), ['a']), '');
});

test('removeTasks / taskNames also handle invalid tasks', () => {
  const src = `${task('good')}\n---\ntask: broken\nquestions:\n  - { id: x, type: wat, message: X }\n---\n\nko\n`;
  assert.deepEqual(taskNames(src), ['good', 'broken']);
  assert.deepEqual(parseTasks(removeTasks(src, ['broken'])).map((t) => t.name), ['good']);
});

function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'instructor-rm-'));
  fs.writeFileSync(path.join(root, 'package.json'), '{}');
  return root;
}

test('project file: task removed, file kept while it has other content', () => {
  const root = project();
  const file = path.join(root, 'INSTRUCTOR.md');
  fs.writeFileSync(file, `# Tasks\n\n${task('a')}\n${task('b')}`);
  const targets = findDeclaredTasks(root).filter((t) => t.name === 'a');
  const [change] = applyRemoval(root, targets);
  assert.equal(change.deleted, false);
  assert.deepEqual(taskNames(fs.readFileSync(file, 'utf8')), ['b']);

  applyRemoval(root, findDeclaredTasks(root));
  assert.ok(fs.existsSync(file), 'the "# Tasks" header is kept');
});

test('project file with nothing left is deleted', () => {
  const root = project();
  const file = path.join(root, 'INSTRUCTION.md');
  fs.writeFileSync(file, task('only'));
  const [change] = applyRemoval(root, findDeclaredTasks(root));
  assert.equal(change.deleted, true);
  assert.ok(!fs.existsSync(file));
});

test('installed tasks: lockfile updated so a reinstall does not bring them back', () => {
  const root = project();
  const dir = path.join(root, '.instructor');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'abc-tasks.md'), `${task('x')}\n${task('y')}`);
  fs.writeFileSync(path.join(dir, 'abc-solo.md'), task('z'));
  const url = 'https://gist.github.com/abc';
  fs.writeFileSync(
    path.join(dir, 'instructor.lock.json'),
    JSON.stringify({ version: 1, sources: { [url]: { revision: 'r1', files: [{ file: 'abc-tasks.md', tasks: ['x', 'y'] }, { file: 'abc-solo.md', tasks: ['z'] }] } } }),
  );

  applyRemoval(root, findDeclaredTasks(root).filter((t) => t.name === 'x' || t.name === 'z'));
  const lock = JSON.parse(fs.readFileSync(path.join(dir, 'instructor.lock.json'), 'utf8'));
  assert.deepEqual(lock.sources[url].files, [{ file: 'abc-tasks.md', tasks: ['y'] }]);
  assert.deepEqual(lock.sources[url].removed.sort(), ['x', 'z']);
  assert.ok(!fs.existsSync(path.join(dir, 'abc-solo.md')));

  applyRemoval(root, findDeclaredTasks(root).filter((t) => t.name === 'y'));
  const after = JSON.parse(fs.readFileSync(path.join(dir, 'instructor.lock.json'), 'utf8'));
  assert.deepEqual(after.sources, {}, 'source dropped once all its files are gone');
});
