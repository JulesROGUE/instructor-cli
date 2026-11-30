import assert from 'node:assert/strict';
import test from 'node:test';
import { gistFile, previousGist } from '../src/commands/publish.js';
import { findToken } from '../src/github.js';
import { parseTasks } from '../src/parser.js';

const [a, b] = parseTasks(`---
task: alpha
description: First
---

Do alpha.

---
task: beta
---

Do beta.
`);

test('gistFile: one task → <name>.md', () => {
  const f = gistFile([a]);
  assert.equal(f.filename, 'alpha.md');
  assert.deepEqual(parseTasks(f.content).map((t) => t.name), ['alpha']);
});

test('gistFile: several tasks → INSTRUCTOR.md, all re-parsable', () => {
  const f = gistFile([a, b]);
  assert.equal(f.filename, 'INSTRUCTOR.md');
  assert.deepEqual(parseTasks(f.content).map((t) => t.name), ['alpha', 'beta']);
});

test('previousGist: matches the same set of tasks, in any order', () => {
  const config = { published: { g1: { tasks: ['alpha'] }, g2: { tasks: ['beta', 'alpha'] } } };
  assert.equal(previousGist(config, ['alpha', 'beta']), 'g2');
  assert.equal(previousGist(config, ['alpha']), 'g1');
  assert.equal(previousGist(config, ['beta']), null);
  assert.equal(previousGist({}, ['alpha']), null);
});

test('findToken: env > instructor login > gh', () => {
  const gh = () => 'from-gh';
  const config = { github: { token: 'from-login' } };
  assert.equal(findToken({ env: { GH_TOKEN: 'e1', GITHUB_TOKEN: 'e2' }, config, ghToken: gh }).token, 'e1');
  assert.equal(findToken({ env: { GITHUB_TOKEN: 'e2' }, config, ghToken: gh }).token, 'e2');
  assert.equal(findToken({ env: {}, config, ghToken: gh }).token, 'from-login');
  assert.equal(findToken({ env: {}, config: {}, ghToken: gh }).token, 'from-gh');
  assert.equal(findToken({ env: {}, config: {}, ghToken: () => null }), null);
});
