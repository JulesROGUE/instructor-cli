import { createRequire } from 'node:module';
import { Command } from 'commander';
import { ensureConfig, setupWizard } from './config.js';
import { createCommand } from './commands/create.js';
import { generateCommand } from './commands/generate.js';
import { initCommand } from './commands/init.js';
import { installCommand } from './commands/install.js';
import { listCommand } from './commands/list.js';
import { loginCommand, logoutCommand } from './commands/login.js';
import { publishCommand } from './commands/publish.js';
import { removeCommand } from './commands/remove.js';
import { runCommand } from './commands/run.js';

const { version } = createRequire(import.meta.url)('../package.json');
const collect = (value, list) => [...list, value];

export async function main(argv) {
  const program = new Command('instructor')
    .description('Shareable AI tasks in Markdown: a form, a prompt, the agent of your choice.')
    .version(version, '-v, --version')
    // First launch: run the setup wizard before any command (npm can't show it at install time).
    .hook('preAction', async (_program, action) => {
      if (action.name() === 'config' || action.opts().json) return;
      await ensureConfig();
    });

  program
    .command('run [task]', { isDefault: true })
    .description('run a task (shortcut: instructor <task>)')
    .option('-s, --set <id=value>', 'answer a question without asking it (repeatable)', collect, [])
    .option('-a, --agent <agent>', 'force the agent (claude, codex, gemini or a custom agent)')
    .option('--dry-run', 'print the generated prompt without starting the agent')
    .option('--headless', 'headless mode: the agent runs and exits')
    .option('--interactive', 'interactive mode, even if the task asks for headless')
    .option('-y, --yes', 'no confirmation; use defaults (or saved answers) for unanswered questions')
    .option('--ask', 'show the form even if answers were saved with "skip the form"')
    .option('--forget', 'forget the answers saved for this task')
    .action(runCommand);

  program
    .command('list')
    .alias('ls')
    .description('list project, installed and global tasks')
    .option('--json', 'JSON output')
    .option('--details', 'with --json: object with tasks (incl. prompt and line), structured errors and shadowed tasks')
    .action(listCommand);

  program
    .command('install [url]')
    .description('install tasks from a gist or a .md URL (no URL: reinstall from the lockfile)')
    .option('-g, --global', 'install outside the project, for all your sessions')
    .option('-y, --yes', 'install without asking for confirmation')
    .option('-r, --run [task]', 'run the installed task right after installing')
    .action(installCommand);

  program
    .command('remove [tasks...]')
    .alias('rm')
    .description('remove tasks (project, installed or global), even invalid ones')
    .option('--scope <scope>', 'only look in project, installed or global tasks')
    .option('-y, --yes', 'remove without asking for confirmation')
    .action(removeCommand);

  program
    .command('publish [tasks...]')
    .description('publish tasks to a GitHub gist (updates the same gist when republished)')
    .option('--public', 'public gist (default: secret, only visible with the link)')
    .option('-d, --description <text>', 'gist description')
    .option('--new', 'always create a new gist instead of updating the previous one')
    .option('-y, --yes', 'publish without asking for confirmation')
    .action(publishCommand);

  program
    .command('login')
    .description('connect to GitHub (not needed if the GitHub CLI "gh" is logged in)')
    .option('--token <token>', 'use this token instead of pasting it')
    .action(loginCommand);

  program
    .command('logout')
    .description('remove the GitHub token saved by "instructor login"')
    .action(logoutCommand);

  program
    .command('create')
    .description('create a task with an interactive wizard')
    .action(createCommand);

  program
    .command('generate <description...>')
    .description('ask the AI to write a task from a description')
    .option('-a, --agent <agent>', 'agent used for generation')
    .option('--print', 'print the task without saving it')
    .action(generateCommand);

  program
    .command('init')
    .description('create an example INSTRUCTOR.md at the project root')
    .action(initCommand);

  program
    .command('config')
    .description('pick the default AI agent and install missing ones')
    .action(() => setupWizard());

  await program.parseAsync(argv);
}
