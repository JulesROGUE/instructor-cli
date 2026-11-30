import * as p from '@clack/prompts';
import { bail } from './config.js';

const TRUE = ['true', '1', 'yes', 'y', 'on'];
const FALSE = ['false', '0', 'no', 'n', 'off'];

/** Converts a value passed as a flag (--set id=value) to the question's type. */
export function coerceAnswer(question, raw) {
  const value = String(raw);
  switch (question.type) {
    case 'confirm': {
      const v = value.toLowerCase();
      if (TRUE.includes(v)) return true;
      if (FALSE.includes(v)) return false;
      throw new Error(`"${question.id}" expects yes/no, got "${value}"`);
    }
    case 'select': {
      const values = question.choices.map((c) => c.value);
      if (!values.includes(value)) throw new Error(`"${question.id}" must be one of: ${values.join(', ')}`);
      return value;
    }
    case 'multiselect': {
      const values = question.choices.map((c) => c.value);
      const picked = value.split(',').map((s) => s.trim()).filter(Boolean);
      const bad = picked.filter((v) => !values.includes(v));
      if (bad.length) throw new Error(`"${question.id}": ${bad.join(', ')} not in choices (${values.join(', ')})`);
      return picked;
    }
    default:
      return value;
  }
}

/** Parses --set id=value flags. */
export function parseSets(list = []) {
  const out = {};
  for (const item of list) {
    const idx = item.indexOf('=');
    if (idx <= 0) throw new Error(`--set expects id=value, got "${item}"`);
    out[item.slice(0, idx)] = item.slice(idx + 1);
  }
  return out;
}

/**
 * Asks a task's questions. Answers already given as flags are not asked again.
 * Questions with `answer: default` get their default value without being shown;
 * questions with `answer: ai` are skipped here (see ai-answers.js).
 */
export async function askQuestions(questions, preset = {}, { useDefaults = false, prefill = {} } = {}) {
  // Saved answers replace the defaults: pre-selected in the form, used as-is with -y / without a TTY.
  questions = questions.map((q) => (q.id in prefill ? { ...q, default: prefill[q.id], prefilled: true } : q));
  const answers = {};
  const unknown = Object.keys(preset).filter((k) => !questions.some((q) => q.id === k));
  if (unknown.length) throw new Error(`unknown question(s): ${unknown.join(', ')}`);

  for (const q of questions) {
    if (q.id in preset) {
      answers[q.id] = coerceAnswer(q, preset[q.id]);
      continue;
    }
    if (q.answer === 'ai') continue;
    if (q.answer === 'default') {
      answers[q.id] = q.default;
      continue;
    }
    if (useDefaults || !process.stdin.isTTY) {
      if (q.default !== undefined) answers[q.id] = q.default;
      else if (q.type === 'confirm') answers[q.id] = false;
      else if (q.type === 'multiselect') answers[q.id] = [];
      else if (q.required || q.type === 'select') {
        throw new Error(`missing answer for "${q.id}" — add --set ${q.id}=…`);
      } else answers[q.id] = '';
      continue;
    }
    answers[q.id] = bail(await ask(q));
  }
  return answers;
}

function ask(q) {
  switch (q.type) {
    case 'confirm':
      return p.confirm({ message: q.message, initialValue: q.default ?? true });
    case 'select':
      return p.select({ message: q.message, options: q.choices, initialValue: q.default });
    case 'multiselect':
      return p.multiselect({
        message: `${q.message} (space to select)`,
        options: q.choices,
        initialValues: [].concat(q.default ?? []),
        required: q.required,
      });
    default:
      return p.text({
        message: q.message,
        initialValue: q.prefilled ? String(q.default) : undefined,
        placeholder: q.placeholder ?? (q.default !== undefined ? String(q.default) : undefined),
        defaultValue: q.default !== undefined ? String(q.default) : undefined,
        validate: (v) => (q.required && q.default === undefined && !v?.trim() ? 'An answer is required' : undefined),
      });
  }
}
