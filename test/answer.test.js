import assert from 'node:assert/strict';
import test from 'node:test';
import { aiQuestions, buildAnswerPrompt, parseAiAnswers } from '../src/ai-answers.js';
import { askQuestions } from '../src/form.js';
import { parseTasks, serializeTask } from '../src/parser.js';

const SOURCE = `---
task: demo
questions:
  - id: name
    type: text
    message: Component name?
  - id: style
    type: select
    message: Styling approach?
    choices: [css, tailwind]
    answer: ai
  - id: tests
    type: confirm
    message: Tests?
    answer: ai
  - id: langs
    type: multiselect
    message: Languages?
    choices: [ts, js]
    answer: ai
  - id: license
    type: select
    message: License?
    choices: [MIT, ISC]
    default: MIT
    answer: default
---

{{name}} {{style}} {{tests}} {{join langs}} {{license}}
`;

const [task] = parseTasks(SOURCE);

test('parser: answer defaults to user, keeps ai/default, round-trips', () => {
  assert.deepEqual(task.questions.map((q) => q.answer), ['user', 'ai', 'ai', 'ai', 'default']);
  const again = parseTasks(serializeTask(task))[0];
  assert.deepEqual(again.questions.map((q) => q.answer), ['user', 'ai', 'ai', 'ai', 'default']);
  assert.ok(!serializeTask(task).includes('answer: user'));
});

test('parser: rejects unknown answer and "default" without a default value', () => {
  const bad = (q) => () => parseTasks(`---\ntask: x\nquestions:\n  - { id: a, message: A, ${q} }\n---\n\nx\n`);
  assert.throws(bad('answer: robot'), /unknown answer "robot"/);
  assert.throws(bad('answer: default'), /needs a "default" value/);
});

test('askQuestions: skips ai questions, forces default ones without asking', async () => {
  const answers = await askQuestions(task.questions, { name: 'Card' });
  assert.deepEqual(answers, { name: 'Card', license: 'MIT' });
  assert.deepEqual(aiQuestions(task.questions, answers).map((q) => q.id), ['style', 'tests', 'langs']);
});

test('aiQuestions: --set overrides the AI', () => {
  assert.deepEqual(aiQuestions(task.questions, { style: 'css' }).map((q) => q.id), ['tests', 'langs']);
});

test('parseAiAnswers: extracts and coerces the JSON answer', () => {
  const qs = aiQuestions(task.questions, {});
  const out = parseAiAnswers('Sure!\n```json\n{"style": "tailwind", "tests": "yes", "langs": ["ts"]}\n```', qs);
  assert.deepEqual(out, { style: 'tailwind', tests: true, langs: ['ts'] });
});

test('parseAiAnswers: rejects missing or invalid answers', () => {
  const qs = aiQuestions(task.questions, {});
  assert.throws(() => parseAiAnswers('no json here', qs), /no JSON object/);
  assert.throws(() => parseAiAnswers('{"style": "tailwind", "tests": true}', qs), /no answer for "langs"/);
  assert.throws(() => parseAiAnswers('{"style": "bootstrap", "tests": true, "langs": []}', qs), /must be one of/);
});

test('buildAnswerPrompt: lists questions, constraints and user answers', () => {
  const prompt = buildAnswerPrompt(task, aiQuestions(task.questions, {}), { name: 'Card' }, process.cwd());
  assert.match(prompt, /"style" \(exactly one of: "css", "tailwind"\)/);
  assert.match(prompt, /"tests" \(true or false\)/);
  assert.match(prompt, /"name":"Card"/);
});
