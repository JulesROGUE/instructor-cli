import path from 'node:path';
import { coerceAnswer } from './form.js';
import { configDir, readJson, writeJson } from './paths.js';

/**
 * Answers saved at the end of a form, per project and per task, in the user's config folder
 * (not in the repo: answers are personal). Two modes:
 *  - prefill: the form is asked again, pre-filled with the saved answers
 *  - skip:    the form is not shown, the saved answers are used directly
 */
const file = () => path.join(configDir(), 'answers.json');
const keyOf = (root) => path.resolve(root);

/** Saved entry for this task, keeping only answers that are still valid (the task may have changed). */
export function loadSaved(root, task) {
  const entry = readJson(file(), {})[keyOf(root)]?.[task.name];
  if (!entry?.answers) return null;
  const answers = {};
  for (const q of task.questions) {
    if (q.answer !== 'user' || !(q.id in entry.answers)) continue;
    try {
      answers[q.id] = coerceAnswer(q, entry.answers[q.id]);
    } catch {
      /* no longer valid (choices changed): ask it again */
    }
  }
  return { mode: entry.mode === 'skip' ? 'skip' : 'prefill', answers };
}

export function saveAnswers(root, task, answers, mode) {
  const all = readJson(file(), {});
  const kept = Object.fromEntries(task.questions.filter((q) => q.answer === 'user' && q.id in answers).map((q) => [q.id, answers[q.id]]));
  all[keyOf(root)] = { ...all[keyOf(root)], [task.name]: { mode, answers: kept, savedAt: new Date().toISOString() } };
  writeJson(file(), all);
}

export function forgetAnswers(root, taskName) {
  const all = readJson(file(), {});
  const project = all[keyOf(root)];
  if (!project?.[taskName]) return false;
  delete project[taskName];
  if (!Object.keys(project).length) delete all[keyOf(root)];
  writeJson(file(), all);
  return true;
}
