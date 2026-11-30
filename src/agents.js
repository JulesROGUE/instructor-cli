import fs from 'node:fs';
import path from 'node:path';
import spawn from 'cross-spawn';

/**
 * Adapters: each one only knows how to hand a prompt to its CLI.
 *  - interactive: the agent starts with the prompt and you keep chatting with it.
 *  - headless:    the agent runs and exits (useful for CI and for `generate`).
 * Vendors change these flags often: double-check them regularly.
 */
export const AGENTS = {
  claude: {
    label: 'Claude Code',
    bin: 'claude',
    npm: '@anthropic-ai/claude-code',
    args: (prompt, mode) => (mode === 'headless' ? ['-p', prompt] : [prompt]),
  },
  codex: {
    label: 'Codex',
    bin: 'codex',
    npm: '@openai/codex',
    args: (prompt, mode) => (mode === 'headless' ? ['exec', prompt] : [prompt]),
  },
  gemini: {
    label: 'Gemini CLI',
    bin: 'gemini',
    npm: '@google/gemini-cli',
    args: (prompt, mode) => (mode === 'headless' ? ['-p', prompt] : ['-i', prompt]),
  },
};

/** Finds an executable on the PATH (handles PATHEXT on Windows). */
export function which(bin) {
  const exts = process.platform === 'win32' ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';') : [''];
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const full = path.join(dir, bin + ext);
      try {
        if (fs.statSync(full).isFile()) return full;
      } catch {
        /* not there */
      }
    }
  }
  return null;
}

export function detectAgents() {
  return Object.entries(AGENTS).map(([id, a]) => ({ id, ...a, path: which(a.bin) }));
}

/**
 * Resolves the agent to use: a built-in one, or a "custom" agent declared in the config:
 *   "custom": { "my-agent": { "command": "my-agent", "args": ["--prompt", "{{prompt}}"],
 *                             "headlessArgs": ["--print", "{{prompt}}"] } }
 */
export function resolveAgent(id, config = {}) {
  if (AGENTS[id]) return { id, ...AGENTS[id] };
  const custom = config.custom?.[id];
  if (custom) {
    const fill = (list, prompt) => (list ?? ['{{prompt}}']).map((a) => a.split('{{prompt}}').join(prompt));
    return {
      id,
      label: custom.label ?? id,
      bin: custom.command,
      args: (prompt, mode) => fill(mode === 'headless' ? (custom.headlessArgs ?? custom.args) : custom.args, prompt),
    };
  }
  const known = [...Object.keys(AGENTS), ...Object.keys(config.custom ?? {})].join(', ');
  throw new Error(`unknown agent "${id}" (available: ${known})`);
}

/**
 * Starts the agent. Arguments are passed without a shell (cross-spawn handles escaping
 * on Windows), so the prompt's content cannot inject a command.
 */
export function runAgent(agent, prompt, { mode = 'interactive', capture = false, cwd = process.cwd() } = {}) {
  if (!which(agent.bin) && !fs.existsSync(agent.bin)) {
    const hint = agent.npm ? ` — install it with: npm i -g ${agent.npm}` : '';
    return Promise.reject(new Error(`"${agent.bin}" not found on the PATH${hint}`));
  }
  return new Promise((resolve, reject) => {
    const child = spawn(agent.bin, agent.args(prompt, mode), {
      cwd,
      stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    });
    let stdout = '';
    child.stdout?.on('data', (d) => (stdout += d));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, stdout }));
  });
}

/** Installs an agent's CLI with npm (after the user confirmed). */
export function installAgent(agent) {
  return new Promise((resolve, reject) => {
    const child = spawn('npm', ['install', '-g', agent.npm], { stdio: 'inherit' });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`npm failed (exit code ${code})`))));
  });
}
