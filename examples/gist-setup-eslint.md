---
task: setup-eslint
description: Sets up ESLint (flat config)
questions:
  - id: style
    type: select
    message: Which preset?
    choices: [recommended, strict]
    default: recommended
---
Set up ESLint with a flat config using the {{style}} preset for {{project.name}}.
