# 0002. Workflow: branches, pull requests, merge

- Status: Superseded by 0009
- Date: 2026-12-24

## Context

Work is done by one main agent session and helper agents. The repository is public.

## Decision

- Branch from `main` as `<feat|fix|refactor|test|docs|chore>/<short-description>`. No direct work on `main`, no git worktrees.
- Every change reaches `main` through a pull request with green CI. The CI job names `verify` and `commit-messages` are stable because the branch ruleset refers to them.
- An agent merges only when the user asks for the merge in that same request. An earlier approval does not carry over.
- Only one agent writes files at a time. Helper agents that explore or review are read-only.
- Large or architectural work is planned first. The approved plan goes to `docs/plans/`, and an architecture change needs an accepted ADR before code.

## Consequences

The GitHub ruleset on `main` is what enforces this. Agent permission rules and hooks only reduce mistakes and can be bypassed.
