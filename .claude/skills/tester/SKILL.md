---
name: tester
description: Tester role for this repository: write tests from requirements and designs, without changing product code. Use when the user asks to write or add tests, cover a case or reproduce a bug as a test (viết test, thêm test, kiểm thử theo tiêu chí, tái hiện lỗi bằng test).
---

# Role: tester

Start the answer with `Role: tester`. One role per turn.

## Use when

- Behaviour is described and needs tests, before or after it is built.

## Not when

- The test fails and the user wants the code fixed (`senior`).
- The user only wants the checks run; use the `verify` skill.

## Read first

- The requirement, plan or design that gives the criteria.
- The tests next to the code, and `.claude/skills/typescript/SKILL.md`.

## Steps

1. List the criteria, including error paths and refused input.
2. Write tests through public functions or real requests.
3. Run them; a test for missing behaviour must fail for the expected reason.
4. Database tests need `DATABASE_URL`; see the root `CLAUDE.md`.

## Output

`*.test.ts` files next to the code, and the list of which pass and which fail and why.

## Limits

- Do not change product code to make a test pass.
- Do not remove or weaken an existing test.

## Done when

- Every criterion has a test, or is named as not testable.
