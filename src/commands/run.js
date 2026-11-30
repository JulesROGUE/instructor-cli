import * as p from '@clack/prompts';
import pc from 'picocolors';
import { resolveAgent, runAgent } from '../agents.js';
import { aiQuestions, answerWithAi } from '../ai-answers.js';
import { bail, ensureConfig, loadConfig } from '../config.js';
import { buildContext } from '../context.js';
import { askQuestions, parseSets } from '../form.js';
import { renderPrompt } from '../render.js';
import { forgetAnswers, loadSaved, saveAnswers } from '../saved-answers.js';
import { loadAllTasks } from '../tasks.js';
import { reportProblems } from './list.js';

export async function runCommand(name, opts) {
  const { root, tasks, errors } = loadAllTasks();

  let task;
  if (!name) {
    if (!tasks.length) {
      reportProblems(errors);
      console.log(`No tasks found. Create one with ${pc.cyan('instructor create')} or ${pc.cyan('instructor init')}.`);
      return;
    }
    if (!process.stdin.isTTY) throw new Error('specify the task name: instructor <task>');
    p.intro(pc.bgCyan(pc.black(' instructor ')));
    const picked = bail(
      await p.select({
        message: 'Which task do you want to run?',
        options: tasks.map((t) => ({ value: t.name, label: t.name, hint: t.description || t.scope })),
      }),
    );
    task = tasks.find((t) => t.name === picked);
  } else {
    task = tasks.find((t) => t.name === name);
    if (!task) {
      reportProblems(errors);
      const close = tasks.filter((t) => t.name.includes(name) || name.includes(t.name)).map((t) => t.name);
      throw new Error(`task "${name}" not found.${close.length ? ` Did you mean: ${close.join(', ')}?` : ''} (instructor list)`);
    }
    p.intro(`${pc.bgCyan(pc.black(' instructor '))} ${pc.bold(task.name)}`);
  }

  if (task.description) p.log.message(pc.dim(task.description));
  for (const w of task.warnings) p.log.warn(w);

  if (opts.forget && forgetAnswers(root, task.name)) p.log.info('Saved answers forgotten.');
  const saved = opts.forget ? null : loadSaved(root, task);
  const sets = parseSets(opts.set);

  let answers;
  if (saved?.mode === 'skip' && !opts.ask) {
    // "Skip the form": saved answers are used directly; only new questions are asked.
    p.log.info(`Using your saved answers ${pc.dim(`(--ask to change them, --forget to clear them)`)}`);
    answers = await askQuestions(task.questions, { ...saved.answers, ...sets }, { useDefaults: opts.yes });
  } else {
    answers = await askQuestions(task.questions, sets, { useDefaults: opts.yes, prefill: saved?.answers });
  }

  // End of the form: offer to remember the answers the user just typed.
  const asked = task.questions.filter((q) => q.answer === 'user' && !(q.id in sets) && !(saved?.mode === 'skip' && !opts.ask && q.id in saved.answers));
  if (asked.length && process.stdin.isTTY && !opts.yes && !opts.dryRun) {
    const mode = bail(
      await p.select({
        message: 'Save these answers for next time?',
        options: [
          { value: 'no', label: saved ? 'No (keep the previous ones)' : 'No' },
          { value: 'prefill', label: 'Yes, pre-fill the form', hint: 'questions are asked again, already filled in' },
          { value: 'skip', label: 'Yes, skip the form', hint: 'no questions next time (--ask to change)' },
        ],
        initialValue: saved?.mode ?? 'no',
      }),
    );
    if (mode !== 'no') saveAnswers(root, task, answers, mode);
  }

  const config = opts.dryRun ? (loadConfig() ?? {}) : await ensureConfig();
  const agentId = opts.agent ?? task.agent ?? config.defaultAgent ?? 'claude';

  // Questions marked `answer: ai`: the agent answers them, never the user.
  const forAi = aiQuestions(task.questions, answers);
  if (forAi.length && opts.dryRun) {
    for (const q of forAi) answers[q.id] = `«AI answer: ${q.message}»`;
  } else if (forAi.length) {
    const agent = resolveAgent(agentId, config);
    Object.assign(answers, await answerWithAi({ task, questions: forAi, answers, agent, root }));
  }

  const prompt = renderPrompt(task, answers, buildContext(root, agentId));

  if (opts.dryRun) {
    p.outro(pc.dim('--dry-run: prompt generated, no agent started'));
    console.log(prompt);
    return;
  }

  const agent = resolveAgent(agentId, config);
  const mode = opts.headless ? 'headless' : opts.interactive ? 'interactive' : (task.mode ?? 'interactive');

  // A task that came from elsewhere (gist): show what will be sent before starting.
  if (task.scope !== 'project' && !opts.yes && process.stdin.isTTY) {
    p.note(prompt, 'Prompt to be sent');
    const ok = bail(await p.confirm({ message: `Start ${agent.label} with this prompt?` }));
    if (!ok) return p.cancel('Cancelled.');
  }

  p.outro(`→ ${pc.cyan(agent.label)} ${pc.dim(`(${mode})`)}`);
  const { code } = await runAgent(agent, prompt, { mode, cwd: root });
  process.exitCode = code;
}
