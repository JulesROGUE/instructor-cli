# Project AI instructions

Tasks run with `instructor <task>`. Each task = a form (frontmatter) + a prompt (body).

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

In the {{project.name}} project, create a `{{name}}` component based on the {{component}} pattern.

- First look at how existing components are organized and follow the same conventions.
{{#if tests}}
- Add tests next to the component, using the test tool the project already uses.
{{/if}}
- Finish with a short summary of the files created or changed.
