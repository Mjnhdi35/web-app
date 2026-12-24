---
tags: [skill-creator]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill]
---

our migration script prints an error summary with console.log and then calls process.exit(1). in CI (linux) the summary is often cut off, but on my windows laptop it's always complete. why, and what do I change?
