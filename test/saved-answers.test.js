import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { askQuestions } from '../src/form.js';
import { parseTasks } from '../src/parser.js';
import { forgetAnswers, loadSaved, saveAnswers } from '../src/saved-answers.js';

process.env.INSTRUCTOR_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'instructor-home-'));

const task = (choices = '[Button, Modal]') =>
  parseTasks(`---
task: add
questions:
  - { id: name, type: text, message: Name? }
  - { id: kind, type: select, message: Kind?, choices: ${choices} }
  - { id: tests, type: confirm, message: Tests? }
  - { id: langs, type: multiselect, message: Langs?, choices: [ts, js] }
  - { id: style, type: text, message: Style?, answer: ai }
---

x
`)[0];

const root = path.join(os.tmpdir(), 'some-project');
const answers = { name: 'Card', kind: 'Modal', tests: false, langs: ['ts'], style: 'tailwind' };

test('save then load: typed values back, AI answers not saved', () => {
  saveAnswers(root, task(), answers, 'skip');
  assert.deepEqual(loadSaved(root, task()), { mode: 'skip', answers: { name: 'Card', kind: 'Modal', tests: false, langs: ['ts'] } });
});

test('answers are per project', () => {
  assert.equal(loadSaved(path.join(os.tmpdir(), 'other-project'), task()), null);
});

test('an answer no longer valid (choices changed) is dropped', () => {
  saveAnswers(root, task(), answers, 'prefill');
  const saved = loadSaved(root, task('[Button, Card]'));
  assert.equal(saved.mode, 'prefill');
  assert.ok(!('kind' in saved.answers));
  assert.equal(saved.answers.name, 'Card');
});

test('prefill: saved answers are used as defaults when not interactive', async () => {
  const t = task();
  const got = await askQuestions(t.questions, {}, { useDefaults: true, prefill: loadSaved(root, t).answers });
  assert.deepEqual(got, { name: 'Card', kind: 'Modal', tests: false, langs: ['ts'] });
});

test('forget', () => {
  assert.equal(forgetAnswers(root, 'add'), true);
  assert.equal(loadSaved(root, task()), null);
  assert.equal(forgetAnswers(root, 'add'), false);
});
