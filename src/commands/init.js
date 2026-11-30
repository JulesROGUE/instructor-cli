import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { LOCAL_FILE, findProjectRoot, prettyPath } from '../paths.js';

const TEMPLATE = `# Project AI instructions

Tasks run with \`instructor <task>\`. Each task = a form (frontmatter) + a prompt (body).

---
task: add-component
description: Adds a UI component following the project's conventions
questions:
  - id: component
    type: select
    message: Which component do you want to install?
    choices: [Button, Modal, DataTable]
  - id: name
    type: text
    message: Component name?
    placeholder: MyComponent
    required: true
  - id: tests
    type: confirm
    message: Generate tests?
    default: true
---

In the {{project.name}} project, create a \`{{name}}\` component based on the {{component}} pattern.

- First look at how existing components are organized and follow the same conventions.
{{#if tests}}
- Add tests next to the component, using the test tool the project already uses.
{{/if}}
- Finish with a short summary of the files created or changed.
`;

export function initCommand() {
  const file = path.join(findProjectRoot(), LOCAL_FILE);
  if (fs.existsSync(file)) {
    console.log(`${prettyPath(file)} already exists.`);
    return;
  }
  fs.writeFileSync(file, TEMPLATE);
  console.log(`✔ Created ${pc.cyan(prettyPath(file))} with an example task. Try: ${pc.cyan('instructor add-component --dry-run')}`);
}
