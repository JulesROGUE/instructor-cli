import YAML from 'yaml';
import { templateVariables } from './render.js';

export const QUESTION_TYPES = ['text', 'select', 'multiselect', 'confirm'];
export const MODES = ['interactive', 'headless'];
/** Who answers a question: the user in the form, the AI agent, or always the default value. */
export const ANSWER_SOURCES = ['user', 'ai', 'default'];
/** Reserved names: they would clash with instructor's own subcommands. */
export const RESERVED_NAMES = ['run', 'list', 'ls', 'install', 'config', 'create', 'generate', 'init', 'help', 'publish', 'login', 'logout', 'remove', 'rm'];
/** Variables always available in a prompt, on top of the answers. */
export const CONTEXT_VARIABLES = ['project', 'cwd', 'date', 'agent'];

export class TaskFormatError extends Error {
  constructor(messages, origin = '') {
    const list = Array.isArray(messages) ? messages : [messages];
    super(`${origin ? `${origin}: ` : ''}${list.join('; ')}`);
    this.messages = list;
    this.origin = origin;
  }
}

/**
 * Splits a Markdown file into tasks.
 * A task starts with a `---` frontmatter block whose first key is `task:`
 * and ends where the next task starts (or at the end of the file).
 * A single file (INSTRUCTOR.md, a gist…) can therefore hold several tasks.
 */
export function parseTasks(source, origin = '') {
  const { tasks, errors } = parseTasksTolerant(source, origin);
  if (errors.length) throw errors[0];
  return tasks;
}

/**
 * Same as parseTasks, but an invalid task doesn't hide the valid ones:
 * returns { tasks, errors }, each error carrying `line` (1-based) and `task` (name, if readable).
 */
/** Task blocks of a file: { open, close, name } (0-based lines of the frontmatter fences). */
function findBlocks(lines, origin, errors) {
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() !== '---') continue;
    let j = i + 1;
    while (j < lines.length && lines[j].trim() === '') j++;
    if (j >= lines.length || !/^task\s*:/.test(lines[j])) continue;

    let k = j;
    while (k < lines.length && lines[k].trim() !== '---') k++;
    if (k >= lines.length) {
      const err = new TaskFormatError(`unclosed frontmatter (line ${i + 1})`, origin);
      err.line = i + 1;
      errors?.push(err);
      break;
    }
    blocks.push({ open: i, close: k, name: lines[j].replace(/^task\s*:/, '').trim().replace(/^(['"])(.*)\1$/, '$2') });
    i = k;
  }
  return blocks;
}

/** Names of the tasks declared in a file, valid or not (used to delete broken tasks too). */
export function taskNames(source) {
  return findBlocks(source.replace(/\r\n?/g, '\n').split('\n')).map((b) => b.name);
}

/**
 * Removes tasks from a file's content: each task's block, from its `---` to the next task
 * (or the end of the file). Other content (title, notes before the first task) is kept.
 */
export function removeTasks(source, names) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks = findBlocks(lines);
  const drop = new Set();
  blocks.forEach((b, idx) => {
    if (!names.includes(b.name)) return;
    const end = idx + 1 < blocks.length ? blocks[idx + 1].open : lines.length;
    for (let l = b.open; l < end; l++) drop.add(l);
  });
  const kept = lines.filter((_, l) => !drop.has(l)).join('\n');
  const text = kept.replace(/\n{3,}/g, '\n\n').trim();
  return text ? `${text}\n` : '';
}

export function parseTasksTolerant(source, origin = '') {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const errors = [];
  const blocks = findBlocks(lines, origin, errors);

  const tasks = [];
  blocks.forEach((block, idx) => {
    const end = idx + 1 < blocks.length ? blocks[idx + 1].open : lines.length;
    const where = `${origin}${origin ? ':' : 'line '}${block.open + 1}`;
    try {
      let meta;
      try {
        meta = YAML.parse(lines.slice(block.open + 1, block.close).join('\n')) ?? {};
      } catch (err) {
        throw new TaskFormatError(`invalid YAML — ${err.message.split('\n')[0]}`, where);
      }
      const body = lines.slice(block.close + 1, end).join('\n').trim();
      tasks.push({ ...normalizeTask(meta, body, where), line: block.open + 1 });
    } catch (err) {
      err.line = block.open + 1;
      err.task = block.name || undefined;
      errors.push(err);
    }
  });
  return { tasks, errors };
}

/** Validates and normalizes a task. Throws a TaskFormatError listing every problem found. */
export function normalizeTask(meta, body, origin = '') {
  const errors = [];
  const warnings = [];

  const name = String(meta.task ?? '').trim();
  if (!name) errors.push('missing "task" field');
  else if (!/^[a-z0-9][a-z0-9:_-]*$/i.test(name)) {
    errors.push(`invalid name "${name}" (letters, digits, "-", "_", ":")`);
  } else if (RESERVED_NAMES.includes(name)) {
    errors.push(`"${name}" is reserved for an instructor command`);
  }

  const mode = meta.mode ?? undefined;
  if (mode !== undefined && !MODES.includes(mode)) {
    errors.push(`unknown mode "${mode}" (expected: ${MODES.join(', ')})`);
  }

  const rawQuestions = meta.questions ?? [];
  if (!Array.isArray(rawQuestions)) errors.push('"questions" must be a list');

  const seen = new Set();
  const questions = (Array.isArray(rawQuestions) ? rawQuestions : []).map((q, i) => {
    const label = `question #${i + 1}`;
    if (!q || typeof q !== 'object') {
      errors.push(`${label}: must be an object`);
      return null;
    }
    const id = String(q.id ?? '').trim();
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(id)) errors.push(`${label}: missing or invalid "id"`);
    else if (seen.has(id)) errors.push(`${label}: duplicate id "${id}"`);
    else if (CONTEXT_VARIABLES.includes(id)) errors.push(`${label}: "${id}" is a reserved variable`);
    seen.add(id);

    const type = q.type ?? 'text';
    if (!QUESTION_TYPES.includes(type)) {
      errors.push(`${label}: unknown type "${type}" (expected: ${QUESTION_TYPES.join(', ')})`);
    }
    if (!q.message) errors.push(`${label}: missing "message"`);

    let choices;
    if (type === 'select' || type === 'multiselect') {
      if (!Array.isArray(q.choices) || q.choices.length === 0) {
        errors.push(`${label}: "choices" is required for type ${type}`);
        choices = [];
      } else {
        choices = q.choices.map((c) =>
          typeof c === 'object' && c !== null
            ? { value: String(c.value ?? c.label), label: String(c.label ?? c.value), hint: c.hint }
            : { value: String(c), label: String(c) },
        );
      }
      const values = choices.map((c) => c.value);
      const defaults = q.default === undefined ? [] : [].concat(q.default).map(String);
      for (const d of defaults) {
        if (!values.includes(d)) errors.push(`${label}: default value "${d}" is not one of the choices`);
      }
    }

    const answer = q.answer ?? 'user';
    if (!ANSWER_SOURCES.includes(answer)) {
      errors.push(`${label}: unknown answer "${answer}" (expected: ${ANSWER_SOURCES.join(', ')})`);
    } else if (answer === 'default' && q.default === undefined) {
      errors.push(`${label}: "answer: default" needs a "default" value`);
    }

    return {
      id,
      type,
      message: String(q.message ?? ''),
      choices,
      default: q.default,
      placeholder: q.placeholder,
      required: Boolean(q.required),
      answer,
    };
  }).filter(Boolean);

  if (!body) errors.push('the prompt (task body) is empty');

  if (errors.length) throw new TaskFormatError(errors, name ? `${origin} [${name}]` : origin);

  // Variables used in the prompt but never defined: warning only.
  try {
    const known = new Set([...questions.map((q) => q.id), ...CONTEXT_VARIABLES]);
    for (const v of templateVariables(body)) {
      if (!known.has(v)) warnings.push(`variable "{{${v}}}" is used but no question defines it`);
    }
  } catch (err) {
    throw new TaskFormatError(`invalid template — ${err.message.split('\n')[0]}`, `${origin} [${name}]`);
  }

  return {
    name,
    description: meta.description ? String(meta.description) : '',
    agent: meta.agent ? String(meta.agent) : undefined,
    mode,
    questions,
    prompt: body,
    origin,
    warnings,
  };
}

/** Serializes a task to instructor's Markdown format. */
export function serializeTask(task) {
  const meta = { task: task.name };
  if (task.description) meta.description = task.description;
  if (task.agent) meta.agent = task.agent;
  if (task.mode) meta.mode = task.mode;
  if (task.questions?.length) {
    meta.questions = task.questions.map((q) => {
      const out = { id: q.id, type: q.type, message: q.message };
      if (q.choices?.length) {
        out.choices = q.choices.map((c) =>
          c.hint || c.label !== c.value ? { value: c.value, label: c.label, ...(c.hint && { hint: c.hint }) } : c.value,
        );
      }
      if (q.default !== undefined) out.default = q.default;
      if (q.placeholder) out.placeholder = q.placeholder;
      if (q.required) out.required = true;
      if (q.answer && q.answer !== 'user') out.answer = q.answer;
      return out;
    });
  }
  return `---\n${YAML.stringify(meta).trimEnd()}\n---\n\n${task.prompt.trim()}\n`;
}
