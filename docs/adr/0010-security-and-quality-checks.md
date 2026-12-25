# 0010. Security and quality checks

- Status: Accepted
- Date: 2026-12-26

## Context

Plan 0005 found no secret scan before a commit or in CI, no code scanning and no duplicate detection. Each needs a new tool or a GitHub setting, which the owner decides.

## Decision

- gitleaks 8.30.1 (MIT, a separate program, not a package) scans staged changes in a pre-commit hook and the new commits of a pull request in the `commit-messages` job. CI checks the download against a pinned SHA-256.
- CodeQL default setup is on for the repository.
- Secret scanning of non-provider patterns was requested through the API on 2026-12-26 and stayed `disabled`, so the project's own two patterns are in `.gitleaks.toml`.
- jscpd (MIT, a development dependency) reports copies. It warns and never fails a run.
- A pull request over 400 changed lines gets a warning. An instruction file stays under 200 lines. MPL-2.0 is allowed for `lightningcss` only, which the test tool uses.

## The owner's words

| Words                                                                                                                            | Translation                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| "Bật code scanning. Bật non-provider patterns nếu gói GitHub cho phép, nếu không thì đề xuất gitleaks trong CI và trước commit." | Turn code scanning on. Turn non-provider patterns on if the GitHub plan allows, else propose gitleaks in CI and before commit. |
| "Đồng ý cả 1-6."                                                                                                                 | Agreed to all of 1 to 6 (gitleaks, CodeQL and patterns, jscpd, the thresholds and licence exception, and two other tasks).     |

## Consequences

- Each clone needs gitleaks installed and `git config core.hooksPath .githooks`.
- `git commit --no-verify` skips the hook; the CI step still runs.
