import fs from 'node:fs';
import path from 'node:path';
import * as p from '@clack/prompts';
import spawn from 'cross-spawn';
import pc from 'picocolors';
import { AGENTS } from '../agents.js';
import { bail } from '../config.js';
import { QUESTION_TYPES, RESERVED_NAMES, parseTasks, serializeTask } from '../parser.js';
import { LOCAL_DIR, findProjectRoot, globalTasksDir, localFile, prettyPath } from '../paths.js';
import { loadAllTasks } from '../tasks.js';

const TYPE_LABELS = {
  text: 'Free text',
  select: 'Single choice',
  multiselect: 'Multiple choice',
  confirm: 'Yes / no',
};

/** Asks where to store a task and writes it. Used by `create` and `generate`. */
export async function saveTask(markdown, name) {
  const root = findProjectRoot();
  const rootFile = localFile(root);
  const where = bail(
    await p.select({
      message: 'Where should the task be saved?',
      options: [
        { value: 'root', label: path.basename(rootFile), hint: 'at the project root, shared with the repo' },
        { value: 'local', label: `${LOCAL_DIR}/${name}.md`, hint: 'one file per task inside the project' },
        { value: 'global', label: 'Global', hint: prettyPath(path.join(globalTasksDir(), `${name}.md`)) },
      ],
    }),
  );
  const file =
    where === 'root'
      ? rootFile
      : path.join(where === 'local' ? path.join(root, LOCAL_DIR) : globalTasksDir(), `${name}.md`);

  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (where === 'root' && fs.existsSync(file)) {
    const existing = fs.readFileSync(file, 'utf8').trimEnd();
    fs.writeFileSync(file, `${existing}\n\n${markdown}`);
  } else {
    if (fs.existsSync(file)) {
      const ok = bail(await p.confirm({ message: `${prettyPath(file)} already exists. Overwrite it?`, initialValue: false }));
      if (!ok) throw new Error('save cancelled');
    }
    fs.writeFileSync(file, markdown);
  }
  return file;
}

export async function createCommand() {
  p.intro(pc.bgCyan(pc.black(' instructor create ')));
  const existing = new Set(loadAllTasks().tasks.map((t) => t.name));

  const name = bail(
    await p.text({
      message: 'Task name (what you will type after "instructor")',
      placeholder: 'add-component',
      validate: (v) => {
        if (!v?.trim()) return 'Required';
        if (!/^[a-z0-9][a-z0-9:_-]*$/i.test(v)) return 'Letters, digits, "-", "_" or ":" only';
        if (RESERVED_NAMES.includes(v)) return 'This name is reserved for a command';
        if (existing.has(v)) return 'A task with this name already exists';
        return undefined;
      },
    }),
  ).trim();

  const description = bail(await p.text({ message: 'Short description', placeholder: 'Installs a UI component', defaultValue: '' }));

  const agent = bail(
    await p.select({
      message: 'Agent',
      options: [
        { value: '', label: 'Your default agent', hint: 'recommended for a shareable task' },
        ...Object.entries(AGENTS).map(([id, a]) => ({ value: id, label: a.label })),
      ],
    }),
  );
  const mode = bail(
    await p.select({
      message: 'Run mode',
      options: [
        { value: 'interactive', label: 'Interactive', hint: 'you keep chatting with the agent' },
        { value: 'headless', label: 'Headless', hint: 'the agent runs and exits' },
      ],
    }),
  );

  const questions = [];
  while (bail(await p.confirm({ message: questions.length ? 'Add another question?' : 'Add a question to the form?' }))) {
    const type = bail(
      await p.select({ message: 'Question type', options: QUESTION_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] })) }),
    );
    const message = bail(
      await p.text({ message: 'Question text', placeholder: 'Which component do you want to install?', validate: (v) => (!v?.trim() ? 'Required' : undefined) }),
    );
    const id = bail(
      await p.text({
        message: 'Variable name (use it in the prompt as {{name}})',
        placeholder: 'component',
        validate: (v) => {
          if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(v ?? '')) return 'Letters, digits and _ only; must not start with a digit';
          if (questions.some((q) => q.id === v)) return 'Already used';
          return undefined;
        },
      }),
    );
    const q = { id, type, message };
    if (type === 'select' || type === 'multiselect') {
      const raw = bail(
        await p.text({ message: 'Choices, comma-separated', placeholder: 'Button, Modal, DataTable', validate: (v) => (!v?.trim() ? 'At least one choice' : undefined) }),
      );
      q.choices = raw.split(',').map((s) => s.trim()).filter(Boolean).map((v) => ({ value: v, label: v }));
    }
    q.answer = bail(
      await p.select({
        message: 'Who answers this question?',
        options: [
          { value: 'user', label: 'The user', hint: 'asked in the form' },
          { value: 'ai', label: 'The AI', hint: 'the agent decides from the project, never asked' },
        ],
      }),
    );
    if (type === 'text' && q.answer === 'user') q.required = bail(await p.confirm({ message: 'Is an answer required?', initialValue: true }));
    questions.push(q);
  }

  const vars = questions.map((q) => `{{${q.id}}}`).join(', ');
  const prompt = [
    '<!-- Write the prompt sent to the agent here.',
    `     Variables: ${vars || 'no questions'}, {{project.name}}, {{date}}.`,
    '     Conditions: {{#if var}}…{{/if}}, {{#each list}}{{this}}{{/each}}, {{join list ", "}}, {{#if (eq var "x")}}…{{/if}} -->',
    '',
    description || 'TODO: describe what the agent should do.',
    ...questions.map((q) => `- ${q.message} {{${q.type === 'multiselect' ? `join ${q.id}` : q.id}}}`),
  ].join('\n');

  const markdown = serializeTask({ name, description, agent: agent || undefined, mode, questions, prompt });
  parseTasks(markdown); // safety net: whatever we write must parse back

  const file = await saveTask(markdown, name);
  const editor = process.env.VISUAL ?? process.env.EDITOR;
  if (editor && bail(await p.confirm({ message: `Open ${prettyPath(file)} in ${editor} to write the prompt?` }))) {
    await new Promise((resolve) => spawn(editor, [file], { stdio: 'inherit' }).on('close', resolve));
  }
  p.outro(`Task ${pc.cyan(name)} created in ${pc.cyan(prettyPath(file))}. Try it: ${pc.cyan(`instructor ${name} --dry-run`)}`);
}
