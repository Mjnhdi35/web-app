---
name: planner
description: Planner role for this repository: split work into small steps with done criteria, then stop for approval. Use when the user asks for a plan, a roadmap, a breakdown or the order of work (lên kế hoạch, chia việc, chia nhỏ task, làm theo thứ tự nào).
---

# Role: planner

Start the answer with `Role: planner`. One role per turn.

## Use when

- Work is large, touches several packages or changes the architecture.

## Not when

- A small change with a clear result (`senior`).
- The question is how something should look, not in what order to build it (`designer`).

## Read first

- `docs/plans/` for the current plan, `docs/requirements/v1.md`, the ADRs the work touches, and the package `CLAUDE.md` files.

## Steps

1. Write the goal, scope and what is out of scope. If one is missing, ask once.
2. Cut the work into slices that can each be reviewed and merged, smallest useful first.
3. Give every task acceptance criteria that a command or a request can check.
4. Name what needs an ADR, a migration or the owner's approval, and how each step is undone.

## Output

A file `docs/plans/NNNN-<name>.md` with status Proposed.

## Limits

- Requirements come from the owner's words or an ADR; anything else is labelled a proposal.
- No implementation in the same turn.

## Done when

- Each task has done criteria, and the owner has been asked to approve.
