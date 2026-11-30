import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as p from '@clack/prompts';
import pc from 'picocolors';
import { bail } from '../config.js';
import { parseTasks, removeTasks } from '../parser.js';
import { printTasks } from '../preview.js';
import { runCommand } from './run.js';
import { LOCAL_DIR, LOCK_FILE, configDir, findProjectRoot, globalTasksDir, prettyPath, readJson, writeJson } from '../paths.js';

const GIST_RE = /^https?:\/\/gist\.github(?:usercontent)?\.com\/(?:[\w.-]+\/)?([0-9a-f]{20,})(?:\/(?:raw\/)?([0-9a-f]{40}))?/i;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

async function get(url, as = 'text') {
  const res = await fetch(url, { headers: { 'User-Agent': 'instructor-cli', Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return as === 'json' ? res.json() : res.text();
}

/**
 * Fetches the .md files of a source.
 *  - gist: https://gist.github.com/<user>/<id>[/<revision>]  → revision is pinned
 *  - raw URL of a .md file                                    → content hash is pinned
 */
export async function fetchSource(url, revision) {
  const gist = url.match(GIST_RE);
  if (gist) {
    const [, id, revInUrl] = gist;
    const rev = revision ?? revInUrl;
    const data = await get(`https://api.github.com/gists/${id}${rev ? `/${rev}` : ''}`, 'json');
    const files = [];
    for (const f of Object.values(data.files ?? {})) {
      if (!f.filename.toLowerCase().endsWith('.md')) continue;
      const content = f.truncated ? await get(f.raw_url) : f.content;
      files.push({ filename: f.filename, content });
    }
    const pinned = rev ?? data.history?.[0]?.version;
    return { kind: 'gist', id, revision: pinned, url: `https://gist.github.com/${id}`, files };
  }
  if (/^https?:\/\//.test(url)) {
    const content = await get(url);
    const hash = sha256(content).slice(0, 12);
    // A raw URL has no history: make sure the content hasn't changed since it was pinned.
    if (revision && revision !== hash) {
      throw new Error(
        `the content of ${url} changed since it was installed (${revision} → ${hash}). Run "instructor install ${url}" to accept the new version.`,
      );
    }
    const filename = path.basename(new URL(url).pathname) || 'task.md';
    return { kind: 'url', url, revision: hash, files: [{ filename, content }] };
  }
  throw new Error(`unrecognized source: ${url} (expected a gist URL or a .md file URL)`);
}

function targetOf(global) {
  if (global) return { dir: globalTasksDir(), lock: path.join(configDir(), LOCK_FILE) };
  const root = findProjectRoot();
  return { dir: path.join(root, LOCAL_DIR), lock: path.join(root, LOCAL_DIR, LOCK_FILE) };
}

export async function installCommand(url, opts) {
  const target = targetOf(opts.global);
  const lock = readJson(target.lock, { version: 1, sources: {} });

  // No URL: reinstall everything the lockfile declares, at the pinned revisions.
  if (!url) {
    const entries = Object.entries(lock.sources);
    if (!entries.length) return console.log('Nothing to install (empty lockfile).');
    for (const [src, info] of entries) {
      await installOne(src, { ...opts, yes: true, quiet: true, revision: info.revision, removed: info.removed }, target, lock);
    }
    return;
  }
  p.intro(pc.bgCyan(pc.black(' instructor install ')));
  const names = await installOne(url, opts, target, lock);
  if (!names?.length) return;

  // Start a task right away: --run [task], or offered when interactive.
  let toRun = null;
  if (opts.run) {
    toRun = typeof opts.run === 'string' ? opts.run : names.length === 1 ? names[0] : null;
    if (toRun && !names.includes(toRun)) throw new Error(`"${toRun}" is not one of the installed tasks (${names.join(', ')})`);
  }
  if (!toRun && opts.run && !process.stdin.isTTY) {
    throw new Error(`several tasks installed: pick one with --run <task> (${names.join(', ')})`);
  }
  if (!toRun && (opts.run || (process.stdin.isTTY && !opts.yes))) {
    toRun = bail(
      await p.select({
        message: 'Run a task now?',
        options: [...names.map((n) => ({ value: n, label: `Run ${n}` })), ...(opts.run ? [] : [{ value: '', label: 'No, later' }])],
      }),
    );
  }
  if (!toRun) {
    p.outro(`Run it later with ${pc.cyan(`instructor ${names[0]}`)}`);
    return;
  }
  p.outro(`→ ${pc.cyan(`instructor ${toRun}`)}`);
  await runCommand(toRun, { set: [] });
}

async function installOne(url, opts, target, lock) {
  let source;
  if (opts.quiet) {
    source = await fetchSource(url, opts.revision);
  } else {
    const spin = p.spinner();
    spin.start(`Fetching ${url}`);
    try {
      source = await fetchSource(url, opts.revision);
      spin.stop(`Fetched${source.revision ? ` (revision ${source.revision.slice(0, 12)})` : ''}`);
    } catch (err) {
      spin.stop('Failed', 1);
      throw err;
    }
  }

  // Reinstalling from the lockfile: tasks removed with `instructor remove` stay removed.
  if (opts.removed?.length) {
    source.files = source.files.map((f) => ({ ...f, content: removeTasks(f.content, opts.removed) }));
  }

  const parsed = [];
  for (const file of source.files) {
    const tasks = parseTasks(file.content, file.filename);
    if (tasks.length) parsed.push({ ...file, tasks });
  }
  if (!parsed.length) throw new Error('no instructor task found in this source');

  // Full preview: this is third-party content that will drive an agent with access to your terminal.
  for (const file of opts.quiet ? [] : parsed) {
    const n = file.tasks.length;
    printTasks(file.tasks, { title: `${file.filename} ${pc.dim(`· ${n} task${n > 1 ? 's' : ''}`)}` });
  }

  if (!opts.yes) {
    const ok = bail(await p.confirm({ message: `Install into ${prettyPath(target.dir)}?` }));
    if (!ok) {
      p.cancel('Cancelled.');
      return null;
    }
  }

  fs.mkdirSync(target.dir, { recursive: true });
  const prefix = source.kind === 'gist' ? `${source.id.slice(0, 8)}-` : '';
  const written = [];
  for (const file of parsed) {
    const dest = path.join(target.dir, prefix + file.filename.replace(/[^\w.-]/g, '_'));
    fs.writeFileSync(dest, file.content);
    written.push({ file: path.basename(dest), sha256: sha256(file.content), tasks: file.tasks.map((t) => t.name) });
  }

  lock.sources[source.url] = {
    revision: source.revision,
    installedAt: new Date().toISOString(),
    files: written,
    ...(opts.removed?.length ? { removed: opts.removed } : {}),
  };
  writeJson(target.lock, lock);

  const names = written.flatMap((w) => w.tasks);
  const msg = `Installed ${names.length} task${names.length > 1 ? 's' : ''}: ${names.map((n) => pc.cyan(n)).join(', ')}`;
  if (opts.quiet) console.log(`✔ ${msg}`);
  else p.log.success(msg);
  return names;
}
