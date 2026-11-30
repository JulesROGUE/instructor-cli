import * as p from '@clack/prompts';
import pc from 'picocolors';
import { AGENTS, detectAgents, installAgent } from './agents.js';
import { banner } from './banner.js';
import { configFile, prettyPath, readJson, writeJson } from './paths.js';

export function loadConfig() {
  return readJson(configFile(), null);
}

export function saveConfig(config) {
  writeJson(configFile(), config);
}

export function bail(value) {
  if (p.isCancel(value)) {
    p.cancel('Cancelled.');
    process.exit(130);
  }
  return value;
}

/** Setup wizard: detects agents, offers to install missing ones, picks the default. */
export async function setupWizard({ firstRun = false } = {}) {
  const previous = loadConfig() ?? {};
  console.log(banner());
  p.intro(pc.bgCyan(pc.black(' instructor · setup ')));
  if (firstRun) p.log.info('First run: let’s pick the AI agent Instructor will use.');

  let agents = detectAgents();
  p.note(
    agents
      .map((a) => `${a.path ? pc.green('●') : pc.dim('○')} ${a.label.padEnd(12)} ${a.path ? pc.dim(a.bin) : pc.dim('not installed')}`)
      .join('\n'),
    'Detected agents',
  );

  const missing = agents.filter((a) => !a.path);
  if (missing.length) {
    const toInstall = bail(
      await p.multiselect({
        message: 'Install missing agents? (space to select, enter to confirm)',
        options: missing.map((a) => ({ value: a.id, label: a.label, hint: `npm i -g ${a.npm}` })),
        required: false,
      }),
    );
    for (const id of toInstall) {
      p.log.step(`Installing ${AGENTS[id].label}…`);
      try {
        await installAgent(AGENTS[id]);
        p.log.success(`${AGENTS[id].label} installed.`);
      } catch (err) {
        p.log.error(`${AGENTS[id].label}: ${err.message}`);
      }
    }
    agents = detectAgents();
  }

  const customIds = Object.keys(previous.custom ?? {});
  const options = [
    ...agents.map((a) => ({ value: a.id, label: a.label, hint: a.path ? undefined : 'not installed' })),
    ...customIds.map((id) => ({ value: id, label: previous.custom[id].label ?? id, hint: 'custom' })),
    { value: '__custom__', label: 'Other command…', hint: 'any CLI' },
  ];
  const installed = agents.find((a) => a.path);
  let defaultAgent = bail(
    await p.select({
      message: 'Default agent',
      options,
      initialValue: previous.defaultAgent ?? installed?.id ?? 'claude',
    }),
  );

  const config = { ...previous };
  if (defaultAgent === '__custom__') {
    const id = bail(await p.text({ message: 'Name of this agent', placeholder: 'my-agent', validate: (v) => (!v?.trim() ? 'Required' : undefined) })).trim();
    const command = bail(await p.text({ message: 'Command to run', placeholder: id, defaultValue: id }));
    const args = bail(
      await p.text({
        message: 'Arguments (interactive mode) — {{prompt}} is replaced by the prompt',
        placeholder: '{{prompt}}',
        defaultValue: '{{prompt}}',
      }),
    );
    const headless = bail(await p.text({ message: 'Arguments (headless mode)', placeholder: args, defaultValue: args }));
    config.custom = { ...config.custom, [id]: { command, args: splitArgs(args), headlessArgs: splitArgs(headless) } };
    defaultAgent = id;
  }
  config.defaultAgent = defaultAgent;

  saveConfig(config);
  p.outro(`Configuration saved to ${pc.cyan(prettyPath(configFile()))}`);
  return config;
}

/** Splits an argument line, honoring single and double quotes. */
function splitArgs(line) {
  return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
}

/** Returns the config, running the wizard on first use. */
export async function ensureConfig() {
  const config = loadConfig();
  if (config?.defaultAgent) return config;
  if (!process.stdin.isTTY) return { defaultAgent: 'claude' };
  return setupWizard({ firstRun: true });
}
