import fs from 'node:fs';
import path from 'node:path';
import { parseTasks } from './parser.js';
import { LOCAL_DIR, LOCAL_FILES, findProjectRoot, globalTasksDir } from './paths.js';

function mdFiles(dir) {
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith('.md'))
      .sort()
      .map((f) => path.join(dir, f));
  } catch {
    return [];
  }
}

/** Where to look for tasks, in priority order. */
export function taskSources(root) {
  return [
    { scope: 'project', files: LOCAL_FILES.map((f) => path.join(root, f)) },
    { scope: 'installed', files: mdFiles(path.join(root, LOCAL_DIR)) },
    { scope: 'global', files: mdFiles(globalTasksDir()) },
  ];
}

/**
 * Loads every task visible from `cwd`.
 * On duplicates, the first one found wins (project > installed > global).
 */
export function loadAllTasks(cwd = process.cwd()) {
  const root = findProjectRoot(cwd);
  const tasks = [];
  const errors = [];
  const shadowed = [];

  for (const { scope, files } of taskSources(root)) {
    for (const file of files) {
      if (!fs.existsSync(file)) continue;
      try {
        const rel = path.relative(root, file) || file;
        for (const task of parseTasks(fs.readFileSync(file, 'utf8'), rel.startsWith('..') ? file : rel)) {
          const existing = tasks.find((t) => t.name === task.name);
          if (existing) shadowed.push({ task, by: existing });
          else tasks.push({ ...task, scope, file });
        }
      } catch (err) {
        errors.push(err);
      }
    }
  }
  return { root, tasks, errors, shadowed };
}
