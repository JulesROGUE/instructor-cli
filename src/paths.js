import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Config folder: $XDG_CONFIG_HOME/instructor, else ~/.config/instructor (or %APPDATA% on Windows). */
export function configDir() {
  if (process.env.INSTRUCTOR_HOME) return process.env.INSTRUCTOR_HOME;
  const base =
    process.env.XDG_CONFIG_HOME ??
    (process.platform === 'win32' && process.env.APPDATA ? process.env.APPDATA : path.join(os.homedir(), '.config'));
  return path.join(base, 'instructor');
}

export const configFile = () => path.join(configDir(), 'config.json');
export const globalTasksDir = () => path.join(configDir(), 'tasks');
export const LOCAL_DIR = '.instructor';
export const LOCAL_FILE = 'INSTRUCTOR.md';
export const LOCK_FILE = 'instructor.lock.json';

/** Walks up from `start` to the first folder containing INSTRUCTOR.md, .instructor/, package.json or .git. */
export function findProjectRoot(start = process.cwd()) {
  let dir = path.resolve(start);
  for (;;) {
    for (const marker of [LOCAL_FILE, LOCAL_DIR, 'package.json', '.git']) {
      if (fs.existsSync(path.join(dir, marker))) return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(start);
    dir = parent;
  }
}

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

/** Formats a path for display (relative to cwd, or with ~). */
export function prettyPath(p) {
  const rel = path.relative(process.cwd(), p);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel;
  const home = os.homedir();
  return p.startsWith(home) ? `~${p.slice(home.length)}` : p;
}
