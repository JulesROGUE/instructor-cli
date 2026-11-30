/** Format description, injected into the `instructor generate` prompt. */
export const FORMAT_SPEC = `
Instructor task format: a Markdown file with a YAML frontmatter followed by the prompt.

---
task: task-name               # required: letters, digits, "-", "_", ":"
description: Short sentence   # recommended
mode: interactive             # optional: interactive (the user keeps chatting with the agent) | headless (the agent runs and exits)
questions:                    # optional: the form asked BEFORE calling the AI
  - id: component             # variable name (letters, digits, _)
    type: select              # text | select | multiselect | confirm
    message: Which component do you want to install?
    choices: [Button, Modal]  # required for select / multiselect (or {value, label, hint} objects)
    default: Button           # optional
  - id: name
    type: text
    message: File name?
    placeholder: MyComponent
    required: true
  - id: tests
    type: confirm
    message: Generate tests?
    default: true
  - id: style
    type: select
    message: Styling approach used by the project?
    choices: [css-modules, tailwind, styled-components]
    answer: ai                # optional: user (default, asked in the form) | ai (the agent answers it, never shown) | default (always the default value, never shown)
---

Body = the prompt sent to the coding agent, as a Handlebars template:
- {{component}} inserts an answer; {{project.name}} and {{date}} are always available
- {{#if tests}}…{{/if}}, {{#if (eq component "Modal")}}…{{/if}}
- {{join list ", "}} or {{#each list}}- {{this}}{{/each}} for a multiselect

Rules:
- Only ask questions whose answer really changes the work; the agent can read the code for the rest.
- Use "answer: ai" for questions the AI can deduce from the project better than the user (stack, conventions, file locations).
- The prompt must be self-contained and precise, and remind the agent to follow the project's existing conventions.
- Do not use any variable that is not a question or a context variable.
- Write the task in English unless the user's request asks otherwise.
`.trim();
