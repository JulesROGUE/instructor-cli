import fs from 'node:fs';
import path from 'node:path';
import * as p from '@clack/prompts';
import pc from 'picocolors';
import { bail } from '../config.js';
import { parseTasksTolerant, removeTasks, taskNames } from '../parser.js';
import { LOCAL_DIR, LOCK_FILE, configDir, findProjectRoot, prettyPath, readJson, writeJson } from '../paths.js';
import { printTasks } from '../preview.js';
import { forgetAnswers } from '../saved-answers.js';
import { taskSources } from '../tasks.js';

const SCOPES = ['project', 'installed', 'global'];

/** Every task declared in the task files (valid or not), in priority order. */
export function findDeclaredTasks(root) {
  const out = [];
  for (const { scope, files } of taskSources(root)) {
    for (const file of files) {
      if (!fs.existsSync(file)) continue;
      const source = fs.readFileSync(file, 'utf8');
      const { tasks } = parseTasksTolerant(source, path.basename(file));
      for (const name of taskNames(source)) {
        out.push({ name, scope, file, task: tasks.find((t) => t.name === name) });
      }
    }
  }
  return out;
}

const lockFor = (scope, root) =>
  scope === 'installed' ? path.join(root, LOCAL_DIR, LOCK_FILE) : scope === 'global' ? path.join(configDir(), LOCK_FILE) : null;

/** Removes tasks from their files; deletes files left empty; keeps lockfiles in sync. */
export function applyRemoval(root, targets) {
  const byFile = new Map();
  for (const t of targets) byFile.set(t.file, { scope: t.scope, names: [...(byFile.get(t.file)?.names ?? []), t.name] });

  const changes = [];
  for (const [file, { scope, names }] of byFile) {
    const rest = removeTasks(fs.readFileSync(file, 'utf8'), names);
    const deleted = taskNames(rest).length === 0 && (scope !== 'project' || !rest.trim());
    if (deleted) fs.rmSync(file);
    else fs.writeFileSync(file, rest);
    changes.push({ file, scope, names, deleted });

    // Installed / global tasks: update the lockfile so `instructor install` doesn't bring them back.
    const lockPath = lockFor(scope, root);
    if (!lockPath || !fs.existsSync(lockPath)) continue;
    const lock = readJson(lockPath, { version: 1, sources: {} });
    for (const [url, source] of Object.entries(lock.sources ?? {})) {
      const entry = source.files?.find((f) => f.file === path.basename(file));
      if (!entry) continue;
      if (deleted) source.files = source.files.filter((f) => f !== entry);
      else entry.tasks = entry.tasks.filter((n) => !names.includes(n));
      source.removed = [...new Set([...(source.removed ?? []), ...names])];
      if (!source.files.length) delete lock.sources[url];
    }
    writeJson(lockPath, lock);
  }
  for (const t of targets) forgetAnswers(root, t.name);
  return changes;
}

export async function removeCommand(names, opts) {
  if (opts.scope && !SCOPES.includes(opts.scope)) throw new Error(`--scope must be one of: ${SCOPES.join(', ')}`);
  const root = findProjectRoot();
  const all = findDeclaredTasks(root).filter((t) => !opts.scope || t.scope === opts.scope);
  if (!all.length) throw new Error('no task to remove (instructor list)');

  p.intro(pc.bgRed(pc.white(' instructor remove ')));

  let targets;
  if (!names.length) {
    if (!process.stdin.isTTY) throw new Error('specify the tasks to remove: instructor remove <task...>');
    const picked = bail(
      await p.multiselect({
        message: 'Tasks to remove (space to select, enter to confirm)',
        options: all.map((t, i) => ({
          value: i,
          label: t.name,
          hint: `${t.scope} · ${prettyPath(t.file)}${t.task ? '' : ' · invalid'}`,
        })),
        required: true,
      }),
    );
    targets = picked.map((i) => all[i]);
  } else {
    targets = [];
    for (const name of names) {
      const matches = all.filter((t) => t.name === name);
      if (!matches.length) throw new Error(`task "${name}" not found${opts.scope ? ` in ${opts.scope} tasks` : ''} (instructor list)`);
      if (matches.length > 1) {
        if (!process.stdin.isTTY || opts.yes) {
          throw new Error(`"${name}" exists in several places (${matches.map((m) => m.scope).join(', ')}): add --scope <${SCOPES.join('|')}>`);
        }
        const i = bail(
          await p.select({
            message: `"${name}" exists in several places. Which one?`,
            options: matches.map((m, idx) => ({ value: idx, label: m.scope, hint: prettyPath(m.file) })),
          }),
        );
        targets.push(matches[i]);
      } else targets.push(matches[0]);
    }
  }

  // What will disappear.
  const valid = targets.filter((t) => t.task).map((t) => t.task);
  if (valid.length) printTasks(valid, { title: pc.red(`To remove · ${valid.length} task${valid.length > 1 ? 's' : ''}`) });
  for (const t of targets.filter((x) => !x.task)) p.log.warn(`${t.name} ${pc.dim(`(invalid task, ${prettyPath(t.file)})`)}`);

  if (!opts.yes) {
    const n = targets.length;
    const ok = bail(await p.confirm({ message: `Remove ${n} task${n > 1 ? 's' : ''}? This cannot be undone.`, initialValue: false }));
    if (!ok) return p.cancel('Nothing removed.');
  }

  const changes = applyRemoval(root, targets);
  for (const c of changes) {
    const what = c.names.map((n) => pc.cyan(n)).join(', ');
    p.log.success(`${what} ${pc.dim('←')} ${prettyPath(c.file)}${c.deleted ? pc.dim(' (file deleted, now empty)') : ''}`);
  }
  p.outro(`Removed ${targets.length} task${targets.length > 1 ? 's' : ''}.`);
}
