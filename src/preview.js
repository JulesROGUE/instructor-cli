import { stripVTControlCharacters as strip } from 'node:util';
import pc from 'picocolors';

/**
 * Graphical "card" for a task (install / publish / generate previews):
 * header, form (questions, choices, who answers) and the highlighted prompt.
 */

const TYPE_LABELS = { text: 'text', select: 'one choice', multiselect: 'several choices', confirm: 'yes / no' };

const visible = (s) => strip(s).length;

/** Splits a plain line into pieces of at most `width` characters, preferring spaces. */
export function wrap(line, width) {
  if (line.length <= width) return [line];
  const out = [];
  let rest = line;
  while (rest.length > width) {
    let cut = rest.lastIndexOf(' ', width);
    if (cut <= width * 0.4) cut = width;
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).replace(/^ /, '');
  }
  if (rest) out.push(rest);
  return out;
}

/** Colors Handlebars and Markdown in one prompt line. */
export function highlight(line) {
  if (/^\s*#{1,6}\s/.test(line)) return pc.bold(highlightVars(line));
  if (/^\s*<!--.*-->\s*$/.test(line) || /^\s*(<!--|-->)/.test(line)) return pc.dim(line);
  return highlightVars(line).replace(/^(\s*)([-*]|\d+\.)(\s)/, (_, s, b, t) => `${s}${pc.dim(b)}${t}`);
}

function highlightVars(line) {
  return line.replace(/\{\{([#/]?)([^}]*)\}\}/g, (_, sigil, inner) =>
    sigil || /^else\b/.test(inner.trim()) ? pc.magenta(`{{${sigil}${inner}}}`) : pc.cyan(`{{${inner}}}`),
  );
}

function choiceLine(q) {
  const defaults = [].concat(q.default ?? []).map(String);
  const multi = q.type === 'multiselect';
  return q.choices
    .map((c) => {
      const on = defaults.includes(c.value);
      const mark = multi ? (on ? '◼' : '◻') : on ? '●' : '○';
      return on ? `${pc.green(mark)} ${c.label}` : `${pc.dim(mark)} ${c.label}`;
    })
    .join('   ');
}

function questionBlock(q, i) {
  const badge =
    q.answer === 'ai'
      ? pc.magenta(' ✦ answered by AI ')
      : q.answer === 'default'
        ? pc.yellow(' ■ fixed value ')
        : '';
  const meta = [TYPE_LABELS[q.type] ?? q.type, q.required && 'required'].filter(Boolean).join(' · ');
  const lines = [`${pc.cyan(pc.bold(String(i + 1).padStart(2)))}  ${pc.bold(q.message)}  ${pc.dim(meta)}${badge}`];
  const pad = '    ';
  if (q.choices?.length) lines.push(pad + choiceLine(q));
  else if (q.type === 'confirm' && q.default !== undefined) lines.push(`${pad}${pc.dim('default:')} ${q.default ? 'yes' : 'no'}`);
  else if (q.default !== undefined) lines.push(`${pad}${pc.dim('default:')} ${q.default}`);
  if (q.placeholder && q.default === undefined) lines.push(`${pad}${pc.dim(`e.g. ${q.placeholder}`)}`);
  lines.push(`${pad}${pc.dim(`→ {{${q.id}}}`)}`);
  return lines;
}

/** Card lines (without the left gutter). `width` is the outer width of the card. */
export function taskCard(task, { width = 80, source } = {}) {
  const inner = Math.max(30, width - 4);
  const rows = [];
  const text = (s = '') => rows.push({ s });
  const sep = (title) => rows.push({ sep: title });

  text(`${pc.bgCyan(pc.black(` ${task.name} `))}${source ? `  ${pc.dim(source)}` : ''}`);
  if (task.description) for (const l of wrap(task.description, inner)) text(l);
  const tags = [task.agent && `agent: ${task.agent}`, `mode: ${task.mode ?? 'interactive'}`].filter(Boolean);
  text(pc.dim(tags.join('   ·   ')));

  const n = task.questions.length;
  sep(n ? `Form · ${n} question${n > 1 ? 's' : ''}` : 'Form · no questions');
  task.questions.forEach((q, i) => {
    if (i) text();
    for (const l of questionBlock(q, i)) text(l);
  });

  sep('Prompt');
  for (const raw of task.prompt.trim().split('\n')) {
    // Hanging indent for wrapped list items.
    const indent = ' '.repeat(raw.match(/^\s*(?:[-*]|\d+\.)\s+/)?.[0].length ?? raw.match(/^\s*/)[0].length);
    const [first, ...more] = wrap(raw, inner);
    text(highlight(first));
    for (const piece of more.flatMap((m) => wrap(indent + m, inner))) text(highlightVars(piece));
  }

  const out = [pc.gray(`╭${'─'.repeat(inner + 2)}╮`)];
  for (const r of rows) {
    if (r.sep !== undefined) {
      const label = ` ${r.sep} `;
      out.push(pc.gray(`├─${label}${'─'.repeat(Math.max(0, inner - label.length + 1))}┤`));
      continue;
    }
    // Lines with colors may exceed the width once: truncate visible overflow conservatively.
    const s = visible(r.s) > inner ? strip(r.s).slice(0, inner - 1) + '…' : r.s;
    out.push(`${pc.gray('│')} ${s}${' '.repeat(inner - visible(s))} ${pc.gray('│')}`);
  }
  out.push(pc.gray(`╰${'─'.repeat(inner + 2)}╯`));
  return out;
}

/** Prints task cards inside the clack flow (with its "│" gutter). */
export function printTasks(tasks, { title, source } = {}) {
  const width = Math.min(Math.max((process.stdout.columns ?? 80) - 4, 40), 100);
  const lines = [pc.gray('│')];
  if (title) lines.push(`${pc.green('◇')}  ${title}`);
  for (const task of tasks) {
    for (const l of taskCard(task, { width, source })) lines.push(`${pc.gray('│')}  ${l}`);
    lines.push(pc.gray('│'));
  }
  process.stdout.write(`${lines.join('\n')}\n`);
}
