# How developers work with coding agents: what they optimise, build and share

Date: 2026-12-30. Decision served: what this project builds for its agent, what it adopts and what it shares. Continues `0004-agent-harness.md`.

No source says what all developers do. Below are named practitioners, one company, two studies and one popular skill pack, each read through a summarising fetch.

## Findings

| Source                                           | What it says                                                                                                                                                                        |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Mitchell Hashimoto][mh]                         | Separate planning from doing; give a way to verify; after each mistake add a line in `AGENTS.md` or a script, so it cannot repeat; prefers one agent                                |
| [Armin Ronacher, June 2025][ar]                  | Build tools for the agent: fast, quiet, hard to misuse, one command to run; write service output to log files; speed of feedback decides; keep code simple; isolate parallel work   |
| [Simon Willison][sw]                             | Run the existing tests first; red then green; have the agent test by hand, browser included; keep your own collection of techniques; never send unreviewed code                     |
| [Stripe][st] (company harness)                   | Isolated machines; a few chosen tools per agent; rules loaded by folder; fixed steps (git, lint) run by code, not by the model; lint in under 5 s; at most two CI rounds            |
| [20,574 sessions][mis]                           | Seven kinds of breakdown, among them intent, rules, scope and reporting; 91% of those resolved needed the user to correct; broken constraints and false reports are a growing share |
| [33k agent pull requests][pr]                    | Larger diffs over more files merged less and often failed CI; documentation and CI tasks merged most, performance and bug fixes least                                               |
| [Superpowers][sp], a skill pack for 16 harnesses | Fixed stages: brainstorm, plan in small tasks with checks, isolate, execute, test first, review, finish. Uses subagents and worktrees, with a cheaper path that runs inline         |

[mh]: https://mitchellh.com/writing/my-ai-adoption-journey
[ar]: https://lucumr.pocoo.org/2025/6/12/agentic-coding/
[sw]: https://simonwillison.net/guides/agentic-engineering-patterns/
[st]: https://stripe.dev/blog/minions-stripes-one-shot-end-to-end-coding-agents
[mis]: https://arxiv.org/abs/2605.29442
[pr]: https://arxiv.org/abs/2601.15195
[sp]: https://github.com/obra/superpowers

## What they have in common

1. A check the agent runs itself, and a fast one.
2. A repeated mistake becomes a tool or a gate, not a longer prompt.
3. Plan and execution are apart, and each change is small.
4. What must always happen is run by code.
5. A person reviews.

## Sharing

| What                                | Where                                  | Reaches                     |
| ----------------------------------- | -------------------------------------- | --------------------------- |
| Facts and commands of the project   | `AGENTS.md` or `CLAUDE.md` in the repo | Everyone who clones it      |
| How-to for this project             | `.claude/skills/*/SKILL.md`            | Everyone who clones it      |
| Scripts and checks                  | `scripts/`, `package.json`             | People, CI and any agent    |
| Skills used by several repositories | A plugin in a marketplace repository   | Who installs it             |
| Personal habits                     | `~/.claude/`, memory                   | One person; never committed |

`SKILL.md` and `AGENTS.md` are read by many tools according to secondary sources, not checked here. Hooks and permission settings are specific to one harness, so a rule that must hold everywhere goes in a script and CI.

## For this project (a proposal)

Already in place: one command for all checks with short output and logs in `.logs/`, a guard hook, a verify gate, lint-held boundaries, a mistake log, roles as skills.

| Do                                                       | Why here                                                                                          |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Build `check:changed`: format, lint, tests of what moved | A full `verify` takes minutes; the only fast path does not count as a check                       |
| Build a format hook on edit                              | A run went red on format alone                                                                    |
| Split the slowest test file                              | It sets the time of the whole test step                                                           |
| Turn each repeated mistake into a test or guard rule     | Two rows in `agent-issues.md` still say "needs a control"                                         |
| Write API and web output of `dev` to `.logs/`            | The agent could read a failure without the owner's terminal; check first what `dev.ts` does today |
| Keep a slice small                                       | The pull request study                                                                            |

Adopt: nothing wholesale. Superpowers relies on subagents and worktrees, which the owner's rules forbid; its stages match `planner`, `senior`, `tester`, `reviewer`. Its licence was not checked.

Share: the project's `CLAUDE.md`, skills and scripts are already public with the repository. A marketplace plugin is worth it only when a second repository needs the same skills. There is no licence yet, so others may not reuse them.

## Not checked

Other harnesses' own documentation (Codex, Cursor, OpenCode), Spec Kit and similar, the full text of both studies, and whether any practice here saves time on this repository: that needs the per-slice notes of `docs/agents.md`.
