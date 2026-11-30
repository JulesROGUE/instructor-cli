import assert from 'node:assert/strict';
import { stripVTControlCharacters as strip } from 'node:util';
import test from 'node:test';
import { parseTasks } from '../src/parser.js';
import { highlight, taskCard, wrap } from '../src/preview.js';

const [task] = parseTasks(`---
task: add-component
description: Adds a UI component following the project's conventions, with a description long enough to wrap
questions:
  - { id: kind, type: select, message: Which one?, choices: [Button, Modal], default: Modal }
  - { id: style, type: text, message: Style?, answer: ai }
  - { id: lic, type: confirm, message: License?, default: true, answer: default }
---

# Title
- A list item that is long enough to be wrapped on several lines in a narrow card, {{kind}} included
{{#if lic}}Add a license.{{/if}}
`);

test('wrap: cuts on spaces, never exceeds the width', () => {
  const out = wrap('aaa bbb ccc ddd eee', 8);
  assert.deepEqual(out, ['aaa bbb', 'ccc ddd', 'eee']);
  assert.ok(wrap('x'.repeat(25), 10).every((l) => l.length <= 10));
});

test('taskCard: every line has the same visible width', () => {
  for (const width of [40, 60, 100]) {
    const lines = taskCard(task, { width }).map(strip);
    assert.ok(lines.every((l) => l.length === lines[0].length), `width ${width}`);
    assert.equal(lines[0].length, width);
  }
});

test('taskCard: shows questions, who answers and the prompt', () => {
  const text = taskCard(task, { width: 100 }).map(strip).join('\n');
  assert.match(text, /add-component/);
  assert.match(text, /○ Button {3}● Modal/);
  assert.match(text, /answered by AI/);
  assert.match(text, /fixed value/);
  assert.match(text, /→ \{\{kind\}\}/);
  assert.match(text, /\{\{#if lic\}\}Add a license\.\{\{\/if\}\}/);
});

test('highlight keeps the text intact', () => {
  for (const line of ['# Title {{x}}', '- item {{#if a}}b{{/if}}', '<!-- comment -->', 'plain']) {
    assert.equal(strip(highlight(line)), line);
  }
});
