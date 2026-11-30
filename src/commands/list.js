import pc from 'picocolors';
import { loadAllTasks } from '../tasks.js';

const SCOPE_TITLES = { project: 'Project', installed: 'Installed', global: 'Global' };

export function reportProblems(errors = [], shadowed = []) {
  for (const err of errors) console.error(pc.red(`✖ ${err.message}`));
  for (const { task, by } of shadowed) {
    console.error(pc.yellow(`⚠ "${task.name}" (${task.origin}) is shadowed by ${by.origin}`));
  }
}

export function listCommand(opts) {
  const { root, tasks, errors, shadowed } = loadAllTasks();

  if (opts.json && opts.details) {
    // Machine-readable view for tools (VS Code extension…): tasks, structured errors and shadowed tasks.
    console.log(
      JSON.stringify(
        {
          version: 1,
          root,
          tasks,
          errors: errors.map((e) => ({ file: e.file, line: e.line, task: e.task, message: e.message, messages: e.messages ?? [e.message] })),
          shadowed: shadowed.map(({ task, by }) => ({ name: task.name, file: task.file, line: task.line, by: by.file })),
        },
        null,
        2,
      ),
    );
    return;
  }
  if (opts.json) {
    console.log(JSON.stringify(tasks.map(({ prompt, ...t }) => t), null, 2));
    reportProblems(errors, shadowed);
    return;
  }

  if (!tasks.length) {
    console.log(`No tasks yet. Run ${pc.cyan('instructor init')} or ${pc.cyan('instructor create')}.`);
  }

  const width = Math.max(0, ...tasks.map((t) => t.name.length));
  for (const scope of Object.keys(SCOPE_TITLES)) {
    const group = tasks.filter((t) => t.scope === scope);
    if (!group.length) continue;
    console.log(`\n${pc.bold(SCOPE_TITLES[scope])}`);
    for (const t of group) {
      const n = t.questions.length;
      const extra = [t.agent && `agent: ${t.agent}`, n && `${n} question${n > 1 ? 's' : ''}`].filter(Boolean).join(', ');
      console.log(`  ${pc.cyan(t.name.padEnd(width))}  ${t.description}${extra ? pc.dim(`  (${extra})`) : ''}`);
      for (const w of t.warnings) console.log(pc.yellow(`  ${' '.repeat(width)}  ⚠ ${w}`));
    }
  }
  console.log();
  reportProblems(errors, shadowed);
  if (errors.length) process.exitCode = 1;
}
