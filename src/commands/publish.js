import * as p from '@clack/prompts';
import pc from 'picocolors';
import { bail, loadConfig, saveConfig } from '../config.js';
import { api, requireToken } from '../github.js';
import { serializeTask } from '../parser.js';
import { LOCAL_FILE } from '../paths.js';
import { printTasks } from '../preview.js';
import { loadAllTasks } from '../tasks.js';

/** Gist file for a set of tasks: <name>.md for one task, INSTRUCTOR.md for several. */
export function gistFile(tasks) {
  const filename = tasks.length === 1 ? `${tasks[0].name}.md` : LOCAL_FILE;
  return { filename, content: tasks.map(serializeTask).join('\n') };
}

const keyOf = (names) => [...names].sort().join(',');

/** Gist previously published for exactly this set of tasks, if any. */
export function previousGist(config, names) {
  const key = keyOf(names);
  return Object.entries(config.published ?? {}).find(([, g]) => keyOf(g.tasks) === key)?.[0] ?? null;
}

export async function publishCommand(names, opts) {
  const { tasks, errors } = loadAllTasks();
  for (const err of errors) p.log.error(err.message);
  if (!tasks.length) throw new Error('no task to publish. Create one with "instructor create" or "instructor init".');

  p.intro(pc.bgCyan(pc.black(' instructor publish ')));

  let selected;
  if (names.length) {
    const unknown = names.filter((n) => !tasks.some((t) => t.name === n));
    if (unknown.length) throw new Error(`task not found: ${unknown.join(', ')} (instructor list)`);
    selected = names.map((n) => tasks.find((t) => t.name === n));
  } else {
    if (!process.stdin.isTTY) throw new Error('specify the tasks to publish: instructor publish <task...>');
    const picked = bail(
      await p.multiselect({
        message: 'Tasks to publish (space to select, enter to confirm)',
        options: tasks.map((t) => ({ value: t.name, label: t.name, hint: t.description || t.scope })),
        initialValues: tasks.filter((t) => t.scope === 'project').map((t) => t.name),
        required: true,
      }),
    );
    selected = tasks.filter((t) => picked.includes(t.name));
  }

  const { token, source } = requireToken();
  const user = await api(token, 'GET', '/user');
  p.log.info(`GitHub: ${pc.cyan(user.login)} ${pc.dim(`(via ${source})`)}`);

  const config = loadConfig() ?? {};
  const file = gistFile(selected);
  const description = opts.description ?? `Instructor tasks: ${selected.map((t) => t.name).join(', ')}`;

  // Same set of tasks already published: update that gist (new revision) instead of creating another one.
  let gistId = opts.new ? null : previousGist(config, selected.map((t) => t.name));
  if (gistId) {
    const existing = await api(token, 'GET', `/gists/${gistId}`).catch(() => null);
    if (!existing || existing.owner?.login !== user.login) gistId = null;
  }

  let isPublic = Boolean(opts.public);
  if (!gistId && !opts.public && !opts.yes && process.stdin.isTTY) {
    isPublic = bail(
      await p.select({
        message: 'Visibility',
        options: [
          { value: false, label: 'Secret', hint: 'only people with the link can see it' },
          { value: true, label: 'Public', hint: 'listed on your GitHub profile and searchable' },
        ],
        initialValue: false,
      }),
    );
  }

  const n = selected.length;
  printTasks(selected, { title: `${file.filename} ${pc.dim(`· ${n} task${n > 1 ? 's' : ''} · ${gistId ? 'update' : isPublic ? 'public gist' : 'secret gist'}`)}` });
  if (!opts.yes) {
    const action = gistId ? `Update gist ${gistId.slice(0, 8)}` : `Create a ${isPublic ? 'public' : 'secret'} gist`;
    if (!bail(await p.confirm({ message: `${action} on ${user.login}'s GitHub?` }))) return p.cancel('Cancelled.');
  }

  const spin = p.spinner();
  spin.start(gistId ? 'Updating the gist…' : 'Creating the gist…');
  let gist;
  try {
    const files = { [file.filename]: { content: file.content } };
    gist = gistId
      ? await api(token, 'PATCH', `/gists/${gistId}`, { description, files })
      : await api(token, 'POST', '/gists', { description, public: isPublic, files });
    spin.stop(gistId ? 'Gist updated' : 'Gist created');
  } catch (err) {
    spin.stop('Failed', 1);
    throw err;
  }

  saveConfig({
    ...config,
    published: { ...config.published, [gist.id]: { tasks: selected.map((t) => t.name), url: gist.html_url } },
  });
  p.note(`${pc.cyan(gist.html_url)}\n\nInstall it with:\n${pc.cyan(`instructor install ${gist.html_url}`)}`, 'Published');
  p.outro('Done.');
}
