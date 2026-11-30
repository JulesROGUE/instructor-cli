import fs from 'node:fs';
import path from 'node:path';
import { readJson } from './paths.js';

/** Context variables available in every prompt: {{project.name}}, {{cwd}}, {{date}}, {{agent}}. */
export function buildContext(root, agentId) {
  const pkg = readJson(path.join(root, 'package.json'), {});
  return {
    project: { name: pkg.name ?? path.basename(root), version: pkg.version ?? '', root },
    cwd: process.cwd(),
    date: new Date().toISOString().slice(0, 10),
    agent: agentId ?? '',
  };
}

/** Short project summary, given to the AI by `instructor generate` so the task fits the stack. */
export function projectSummary(root) {
  const lines = [];
  const pkg = readJson(path.join(root, 'package.json'), null);
  if (pkg) {
    lines.push(`package.json: ${pkg.name ?? '(unnamed)'}${pkg.type ? ` (type: ${pkg.type})` : ''}`);
    const deps = Object.keys({ ...pkg.dependencies });
    const dev = Object.keys({ ...pkg.devDependencies });
    if (deps.length) lines.push(`dependencies: ${deps.join(', ')}`);
    if (dev.length) lines.push(`devDependencies: ${dev.join(', ')}`);
    if (pkg.scripts) lines.push(`scripts: ${Object.keys(pkg.scripts).join(', ')}`);
  }
  try {
    const entries = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((e) => !e.name.startsWith('.') && e.name !== 'node_modules')
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
    lines.push(`root: ${entries.slice(0, 40).join(', ')}`);
    for (const dir of ['src', 'app', 'lib', 'components']) {
      const full = path.join(root, dir);
      if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
        lines.push(`${dir}/: ${fs.readdirSync(full).slice(0, 30).join(', ')}`);
      }
    }
  } catch {
    /* ignore */
  }
  return lines.join('\n');
}
