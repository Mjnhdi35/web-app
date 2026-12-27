# 0012. Less agent configuration

- Status: Accepted (by the owner, 2026-12-27)
- Date: 2026-12-27
- Supersedes: the context hook of 0009

## Context

The hook that asked for a package's `CLAUDE.md` fired on ordinary words and needed its own fix. The owner asked for a lighter configuration and kept the roles.

## Decision

- No context hook. `CLAUDE.md` asks the agent to read a package's `CLAUDE.md` with the Read tool.
- No skill evals in the repository.
- A change to code is reported with what it does and how it was checked (`.claude/rules/workflow.md`).
- The agent commits, pushes and opens pull requests only when asked or after the owner approves its proposal.
- The role skills, the guard, the Stop and attribution hooks, the permission rules and the rest of 0009 stay.

## The owner's words

| Words                                                                                                                              | Translation                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| ".claude đang quá nhiều thứ phức tạp quá mức over enigeering, bạn nên ra soát tất cả và đánh giá lại chi tiết giúp tôi."           | `.claude` holds too much and is over-engineered; review all of it and assess it in detail.                         |
| "Khi viết mã hay phát triển chức năng cũng cần giải thích mã làm gì, đã kiểm chứng những thể loại gì như nào."                     | When writing code, explain what it does and which kinds of checks were made, and how.                              |
| "Nhưng các thao tác như tạo pr commit thì khi tôi yêu cầu hoặc đề xuất. Không tự động làm chỉ vì bạn đã chạy test hoặc kiểm chứng" | Create commits and pull requests when I ask, or propose it. Do not do it just because you ran the tests or checks. |

## Consequences

- A package's `CLAUDE.md` can be missed when its code is read only through the shell.
