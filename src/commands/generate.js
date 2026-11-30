import * as p from '@clack/prompts';
import pc from 'picocolors';
import { resolveAgent, runAgent } from '../agents.js';
import { bail, ensureConfig } from '../config.js';
import { projectSummary } from '../context.js';
import { RESERVED_NAMES, parseTasks, serializeTask } from '../parser.js';
import { findProjectRoot, prettyPath } from '../paths.js';
import { FORMAT_SPEC } from '../spec.js';
import { printTasks } from '../preview.js';
import { saveTask } from './create.js';

/** Extracts the task from the agent's answer (drops chatter and surrounding ``` fences). */
export function extractTask(output) {
  const text = output.replace(/\r\n?/g, '\n');
  const start = text.search(/^---\s*\n\s*task\s*:/m);
  if (start === -1) return null;
  let md = text.slice(start);
  const fence = md.search(/^```\s*$/m);
  if (fence !== -1) md = md.slice(0, fence);
  return `${md.trim()}\n`;
}

function buildPrompt(request, root, previousError) {
  return [
    'You are writing a "task" for the Instructor CLI. Reply ONLY with the content of the Markdown file,',
    'with no explanation before or after, no code fence around it, and without modifying any project file.',
    '',
    FORMAT_SPEC,
    '',
    'Project context (to tailor the questions and the prompt to the stack):',
    projectSummary(root) || '(none)',
    '',
    `Forbidden task names: ${RESERVED_NAMES.join(', ')}.`,
    '',
    `User request: ${request}`,
    ...(previousError ? ['', `Your previous answer was invalid: ${previousError}. Fix it.`] : []),
  ].join('\n');
}

export async function generateCommand(words, opts) {
  const request = words.join(' ').trim();
  if (!request) throw new Error('describe the task to generate: instructor generate "…"');

  p.intro(pc.bgCyan(pc.black(' instructor generate ')));
  const config = await ensureConfig();
  const agent = resolveAgent(opts.agent ?? config.defaultAgent ?? 'claude', config);
  const root = findProjectRoot();

  let task;
  let error;
  for (let attempt = 1; attempt <= 2 && !task; attempt++) {
    const spin = p.spinner();
    spin.start(attempt === 1 ? `${agent.label} is writing the task…` : 'Invalid answer, retrying…');
    const { code, stdout } = await runAgent(agent, buildPrompt(request, root, error), { mode: 'headless', capture: true, cwd: root });
    const md = extractTask(stdout);
    try {
      if (code !== 0) throw new Error(`${agent.bin} exited with code ${code}`);
      if (!md) throw new Error('no "task:" frontmatter found in the answer');
      const tasks = parseTasks(md);
      if (tasks.length !== 1) throw new Error(`expected exactly one task, got ${tasks.length}`);
      task = tasks[0];
      spin.stop(`Task ${pc.cyan(task.name)} generated`);
    } catch (err) {
      error = err.message;
      spin.stop(pc.red(error), 1);
    }
  }
  if (!task) throw new Error(`generation failed: ${error}`);

  const markdown = serializeTask(task);
  printTasks([task], { title: 'Preview' });
  for (const w of task.warnings) p.log.warn(w);

  if (opts.print) {
    p.outro('Not saved (--print).');
    return;
  }
  if (!bail(await p.confirm({ message: 'Save this task?' }))) return p.cancel('Cancelled.');
  const file = await saveTask(markdown, task.name);
  p.outro(`Saved to ${pc.cyan(prettyPath(file))}. Try it: ${pc.cyan(`instructor ${task.name} --dry-run`)}`);
}
