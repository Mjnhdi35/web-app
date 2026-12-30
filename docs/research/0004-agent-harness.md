# Agent harness: what others do, and what to change here

Date: 2026-12-30. Decision served: what to change in `.claude/`, `CLAUDE.md` and the way of working, before changing any of it.

## Findings

| Finding                                                                                                               | Source                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Give the agent a pass or fail check it can run itself; ask for the command and its output as evidence                 | [Claude Code best practices][bp]                                                                                 |
| Rules with no exception belong in hooks; a `PostToolUse` hook can format every edited file                            | [best practices][bp], [hooks guide][hooks]                                                                       |
| Keep each `CLAUDE.md` under 200 lines; move what matters to one area into skills or path-scoped rules                 | [memory docs][mem]                                                                                               |
| Contradicting instructions make the agent pick one arbitrarily                                                        | [memory docs][mem]                                                                                               |
| `/clear` between unrelated tasks, and after two failed corrections                                                    | [best practices][bp]                                                                                             |
| Long work: a progress file, one feature per session, a commit after each, an end-to-end check before "passing"        | [Anthropic, long-running agents][long]                                                                           |
| A short entry file as a map, `docs/` as the system of record, architecture enforced by lint, a running app per branch | [OpenAI, harness engineering][oai] (read through a summarising fetch)                                            |
| Context files mostly did not raise task success and raised cost by over 20%; useful for non-standard practices        | [Gloaguen et al., arXiv 2602.11988][study] (abstract only)                                                       |
| Anthropic recommends subagents for review and research                                                                | [best practices][bp]. The owner rejects them: they get spawned without limit (ADR 0009 and `settings.json` deny) |

[bp]: https://code.claude.com/docs/en/best-practices
[hooks]: https://code.claude.com/docs/en/hooks-guide
[mem]: https://code.claude.com/docs/en/memory
[long]: https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents
[oai]: https://openai.com/index/harness-engineering/
[study]: https://arxiv.org/abs/2602.11988

## This repository, measured

- Always loaded: the root `CLAUDE.md` and five rule files, 114 non-empty lines, 12.6 KB. This is within the guidance, so size is not the main cost.
- Contradiction: `workflow.md` and the `verify` skill forbid running checks unasked; `scripts/require-verify.ts` asks for `verify`.
- The Stop hook compares the whole working tree with the last pass, not the turn. While unverified changes exist, every turn is stopped once, a question included.
- Test step: 115 s, and `permissions.test.ts` alone takes 113 s (39 tests, 2.9 s each). Files run in parallel, so that file sets the time. The next longest is 57 s.
- `scripts/guard.ts` refuses `rm -r` but not the same deletion inside `cmd /c`.

## Recommendation (a proposal)

In order of gain for effort. Nothing here is applied.

| #   | Change                                                                                                                             | Gain                                              | Cost or risk                                                    |
| --- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------- |
| 1   | One rule for checks: a turn that changes code runs the narrow check; a finished slice runs `verify`. No check for a turn of words  | Ends the contradiction                            | Some waiting the owner now avoids                               |
| 2   | Stop hook judges the turn: note the code hash when the prompt arrives, block only if it changed and is unverified (owner edits it) | Questions are no longer stopped                   | Weaker: earlier unverified work is not asked about again; CI is |
| 3   | `PostToolUse` hook that runs Prettier on the edited file                                                                           | No red `verify` for formatting                    | A second on each edit                                           |
| 4   | Split `permissions.test.ts` into two or three files                                                                                | Test step likely near 60 s                        | Same tests, moved; more databases at once, to be measured       |
| 5   | One progress line per slice in the plan (state, branch, checked, next); one session per slice                                      | A new session starts without the chat history     | The line has to be kept true                                    |
| 6   | Approve a slice whole: files deleted, commit, packages, done criteria; a green slice is committed locally, never pushed            | Fewer interruptions                               | A wider yes; diffs still reviewed before push                   |
| 7   | Three flows (question, small fix, approved slice), each saying what may be edited and which check ends it                          | Fits work to its size; roles stay for design      | More text if the old rules are not removed at the same time     |
| 8   | Move how-to text of `workflow.md` into the skills; always load only safety rules                                                   | Less for every session to weigh                   | Small gain by the measurement above; do last                    |
| 9   | Guard refuses deletion wrapped in `cmd /c`                                                                                         | Closes a known gap                                | The guard stays a safety net, not a boundary                    |
| 10  | Record per slice: chat turns, red `verify` runs, waiting time                                                                      | Shows whether 1 to 9 helped, as the study advises | A minute per slice                                              |

No subagents or agent teams; a review is a new session started by the owner. No progress JSON, worktrees or per-branch observability: they suit unattended, parallel agents, which this project does not run.

## Open points

- Not checked: community repositories on GitHub beyond search excerpts, other agent tools, the full study, and whether the block cap or `/goal` would help.
- Why one permission test takes 2.9 s is not known. A database copied from a template may be faster; measure first.
