import Handlebars from 'handlebars';

const hb = Handlebars.create();

hb.registerHelper('eq', (a, b) => a === b);
hb.registerHelper('ne', (a, b) => a !== b);
hb.registerHelper('includes', (list, value) => Array.isArray(list) && list.includes(value));
hb.registerHelper('join', (list, sep) =>
  Array.isArray(list) ? list.join(typeof sep === 'string' ? sep : ', ') : (list ?? ''),
);

const HELPERS = new Set(['if', 'unless', 'each', 'with', 'lookup', 'log', 'else', 'eq', 'ne', 'includes', 'join']);

/** Renders a task's prompt with the form answers and the context. */
export function renderPrompt(task, answers, context = {}) {
  const template = hb.compile(task.prompt, { noEscape: true });
  return template({ ...context, ...answers })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Lists the top-level variables used in a template ({{foo}}, {{#if foo}}, {{foo.bar}}…). */
export function templateVariables(source) {
  const ast = hb.parse(source);
  const vars = new Set();
  const blockParams = new Set();

  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (node.program?.blockParams) node.program.blockParams.forEach((p) => blockParams.add(p));
    if (node.type === 'PathExpression' && !node.data && node.depth === 0 && node.parts.length > 0) {
      const head = node.parts[0];
      if (!HELPERS.has(head) && !blockParams.has(head)) vars.add(head);
    }
    for (const key of Object.keys(node)) if (key !== 'loc') visit(node[key]);
  };

  visit(ast);
  return vars;
}
