# Plan: a verified, token-light workflow

## Context

Checks were six separate commands that an agent had to remember and whose logs it read in full. Nothing stopped a turn that changed code without running them. Goal: one check command with short output, and a hook that requires it.

## Changes

- `scripts/verify.ts` (`pnpm run verify`): format check, lint, typecheck, test, build, smoke; stops at the first failure. One line per step, at most 30 lines of a failing step, full logs in `.logs/`. A full pass records a hash of the working tree in `.logs/verified`.
- `.claude/hooks/require-verify.ts` (Stop hook): blocks once when code differs from `HEAD` and the hash is not the verified one. It runs no tests. Changes to documents do not block.
- `workflow.md`, `CLAUDE.md`, `README.md` describe the loop. CI is unchanged and does not start the app.

## Limits

The hook reduces forgetting; it cannot stop deliberate bypass, and it does not see unverified code that is already committed. CI remains the gate.
