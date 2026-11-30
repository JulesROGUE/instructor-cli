import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractTask } from '../src/commands/generate.js';
import { coerceAnswer, parseSets } from '../src/form.js';
import { TaskFormatError, parseTasks, serializeTask } from '../src/parser.js';
import { renderPrompt, templateVariables } from '../src/render.js';

const MULTI = `# Free-form title

Some intro text, and a horizontal rule:

---

---
task: one
description: First
questions:
  - id: component
    type: select
    message: Which component?
    choices: [Button, Modal]
---
Install {{component}}.

---
task: two
---
Nothing to ask, {{project.name}}.
`;

test('several tasks in one file; a horizontal rule does not get in the way', () => {
  const tasks = parseTasks(MULTI, 'INSTRUCTOR.md');
  assert.deepEqual(tasks.map((t) => t.name), ['one', 'two']);
  assert.equal(tasks[0].prompt, 'Install {{component}}.');
  assert.deepEqual(tasks[0].questions[0].choices, [
    { value: 'Button', label: 'Button' },
    { value: 'Modal', label: 'Modal' },
  ]);
  assert.equal(tasks[1].questions.length, 0);
});

test('validation errors are grouped', () => {
  const src = `---\ntask: list\nquestions:\n  - id: 1bad\n    type: select\n    message: x\n---\n`;
  assert.throws(() => parseTasks(src), (err) => {
    assert.ok(err instanceof TaskFormatError);
    assert.ok(err.messages.some((m) => m.includes('reserved')));
    assert.ok(err.messages.some((m) => m.includes('"id"')));
    assert.ok(err.messages.some((m) => m.includes('choices')));
    assert.ok(err.messages.some((m) => m.includes('empty')));
    return true;
  });
});

test('warns about an unknown variable', () => {
  const [t] = parseTasks(`---\ntask: t\n---\nHello {{unknown}} {{project.name}} {{#each x as |item|}}{{item}}{{/each}}`);
  assert.deepEqual(t.warnings.map((w) => w.match(/\{\{(\w+)\}\}/)[1]).sort(), ['unknown', 'x']);
});

test('rendering with conditions and helpers', () => {
  const [t] = parseTasks(
    `---\ntask: t\nquestions:\n  - {id: tests, type: confirm, message: "?"}\n  - {id: libs, type: multiselect, message: "?", choices: [a, b]}\n---\n` +
      `A{{#if tests}} with tests{{/if}}.\n\n\n\nLibs: {{join libs " + "}}{{#if (includes libs "b")}} (b!){{/if}}`,
  );
  const out = renderPrompt(t, { tests: true, libs: ['a', 'b'] }, {});
  assert.equal(out, 'A with tests.\n\nLibs: a + b (b!)');
});

test('templateVariables ignores helpers and @data', () => {
  assert.deepEqual([...templateVariables('{{a}} {{#if (eq b "x")}}{{c.d}}{{/if}} {{#each e}}{{@index}}{{this}}{{/each}}')].sort(), ['a', 'b', 'c', 'e']);
});

test('--set parsing and answer coercion', () => {
  assert.deepEqual(parseSets(['a=1', 'b=x=y']), { a: '1', b: 'x=y' });
  assert.equal(coerceAnswer({ id: 'c', type: 'confirm' }, 'yes'), true);
  const q = { id: 'm', type: 'multiselect', choices: [{ value: 'a' }, { value: 'b' }] };
  assert.deepEqual(coerceAnswer(q, 'a, b'), ['a', 'b']);
  assert.throws(() => coerceAnswer(q, 'z'));
});

test('serializeTask round-trips', () => {
  const [t] = parseTasks(MULTI.split('\n---\ntask: two')[0]);
  const [again] = parseTasks(serializeTask(t));
  assert.equal(again.name, t.name);
  assert.deepEqual(again.questions, t.questions);
  assert.equal(again.prompt, t.prompt);
});

test('extractTask cleans up an agent answer', () => {
  const out = 'Here is the task:\n\n```markdown\n---\ntask: x\n---\nDo something.\n```\nHave a nice day!';
  assert.equal(extractTask(out), '---\ntask: x\n---\nDo something.\n');
  assert.equal(extractTask('nothing'), null);
});

test('parseTasksTolerant: an invalid task does not hide the valid ones', async () => {
  const { parseTasksTolerant } = await import('../src/parser.js');
  const src = '---\ntask: good\n---\n\nok\n\n---\ntask: bad\nquestions:\n  - { id: x, type: wat, message: X }\n---\n\nko\n';
  const { tasks, errors } = parseTasksTolerant(src, 'F.md');
  assert.deepEqual(tasks.map((t) => [t.name, t.line]), [['good', 1]]);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].line, 7);
  assert.equal(errors[0].task, 'bad');
  assert.throws(() => parseTasks(src), /unknown type "wat"/);
});
