---
tags: [skill-creator]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill]
---

Given type Level = 'debug' | 'info' | 'warn' | 'error', write colorFor(level: Level): string with a switch: red for error, yellow for warn, and a default of gray for everything else. Just give me the code, don't edit the repo.
