import * as p from '@clack/prompts';
import pc from 'picocolors';
import { runAgent } from './agents.js';
import { projectSummary } from './context.js';
import { coerceAnswer } from './form.js';

/** Questions the AI must answer: `answer: ai` and not already set with --set. */
export const aiQuestions = (questions, answers) => questions.filter((q) => q.answer === 'ai' && !(q.id in answers));

function expected(q) {
  const values = (q.choices ?? []).map((c) => JSON.stringify(c.value)).join(', ');
  switch (q.type) {
    case 'confirm':
      return 'true or false';
    case 'select':
      return `exactly one of: ${values}`;
    case 'multiselect':
      return `a JSON array of values among: ${values}`;
    default:
      return 'a string';
  }
}

export function buildAnswerPrompt(task, questions, answers, root) {
  const example = Object.fromEntries(
    questions.map((q) => [q.id, q.type === 'confirm' ? true : q.type === 'multiselect' ? [q.choices[0].value] : q.type === 'select' ? q.choices[0].value : '…']),
  );
  return [
    `You are filling in a form on behalf of the user, before the task "${task.name}" runs${task.description ? ` (${task.description})` : ''}.`,
    'Look at the project in the current directory if it helps you choose. Do NOT modify any file and do not run the task itself.',
    'Reply ONLY with a JSON object mapping each question id to your answer: no explanation, no code fence.',
    '',
    'Questions:',
    ...questions.map((q) => `- "${q.id}" (${expected(q)}): ${q.message}`),
    '',
    `Answers already given by the user: ${Object.keys(answers).length ? JSON.stringify(answers) : '(none)'}`,
    '',
    'Project context:',
    projectSummary(root) || '(none)',
    '',
    `Expected shape: ${JSON.stringify(example)}`,
  ].join('\n');
}

/** Extracts and validates the AI's answers. Throws if anything is missing or invalid. */
export function parseAiAnswers(output, questions) {
  const start = output.indexOf('{');
  const end = output.lastIndexOf('}');
  if (start === -1 || end < start) throw new Error('no JSON object in the answer');
  let data;
  try {
    data = JSON.parse(output.slice(start, end + 1));
  } catch (err) {
    throw new Error(`invalid JSON (${err.message})`);
  }
  const out = {};
  for (const q of questions) {
    if (!(q.id in data) || data[q.id] === null) throw new Error(`no answer for "${q.id}"`);
    const raw = data[q.id];
    out[q.id] = coerceAnswer(q, Array.isArray(raw) ? raw.join(',') : raw);
    if (q.type === 'text' && q.required && !out[q.id].trim()) throw new Error(`empty answer for "${q.id}"`);
  }
  return out;
}

const show = (v) => (Array.isArray(v) ? v.join(', ') || '(none)' : String(v));

/** Has the agent answer the `answer: ai` questions (one headless call, one retry). */
export async function answerWithAi({ task, questions, answers, agent, root }) {
  let error;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const spin = p.spinner();
    const n = questions.length;
    spin.start(attempt === 1 ? `${agent.label} is answering ${n} question${n > 1 ? 's' : ''}…` : 'Invalid answer, retrying…');
    let prompt = buildAnswerPrompt(task, questions, answers, root);
    if (error) prompt += `\n\nYour previous answer was invalid: ${error}. Fix it.`;
    const { code, stdout } = await runAgent(agent, prompt, { mode: 'headless', capture: true, cwd: root });
    try {
      if (code !== 0) throw new Error(`${agent.bin} exited with code ${code}`);
      const result = parseAiAnswers(stdout, questions);
      spin.stop(`Answered by ${agent.label}`);
      for (const q of questions) p.log.info(`${q.message} ${pc.dim('→')} ${pc.cyan(show(result[q.id]))} ${pc.dim('(AI)')}`);
      return result;
    } catch (err) {
      error = err.message;
      spin.stop(pc.red(error), 1);
    }
  }
  throw new Error(`the AI could not answer the form: ${error}. Answer with --set <id>=<value>.`);
}
