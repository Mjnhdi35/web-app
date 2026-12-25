# 0009. Agent workflow: one agent, roles, no helpers

- Status: Accepted
- Date: 2026-12-25
- Supersedes: 0002

## Context

ADR 0002 allowed helper agents. They cost many tokens, and the working rules already forbade them. The owner wants one agent that takes different roles.

## Decision

Kept from 0002:

- Branch from `main` as `<feat|fix|refactor|test|docs|chore>/<short-description>`. No direct work on `main`, no git worktrees.
- Every change reaches `main` through a pull request with green CI. The job names `verify` and `commit-messages` are stable because the branch ruleset refers to them.
- An agent merges only when the user asks for the merge in that same request.
- Large or architectural work is planned first. The approved plan goes to `docs/plans/`, and an architecture change needs an accepted ADR before code.

Changed:

- No helper agents and no agent teams.
- One agent takes one role per turn: researcher, planner, designer, tester, senior, staff or reviewer. Each is a skill in `.claude/skills/`.
- A hook asks the agent to load a package's instructions when the package is named or searched; it does not paste them.

## The owner's words

| Words                                                                                                                                            | Translation                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Không dùng subagent. Tạo các role theo mục "Role" và tự dùng đúng role khi làm việc."                                                           | No subagents. Create the roles of the "Role" section and use the right one while working.                                                                  |
| "Tạo mỗi role thành một skill riêng trong .claude/skills/<role>/SKILL.md."                                                                       | Make each role its own skill.                                                                                                                              |
| "Tôi nói tên role thì dùng role đó. Không nói thì tự chọn theo loại việc."                                                                       | If I name a role, use it; otherwise choose by the kind of work.                                                                                            |
| "Mỗi lượt một role."                                                                                                                             | One role per turn.                                                                                                                                         |
| "Hook nhắc đọc file. Thêm ca thử cho Grep, cat \| head và nhắc tên package trong prompt. Nếu agent bỏ qua thì đề xuất chuyển sang dán nội dung." | The hook reminds the agent to read the file. Test Grep, `cat \| head` and a package named in the prompt. If the agent ignores it, propose pasting content. |
| "Đồng ý bỏ agent phụ: viết ADR mới thay thế 0002, không sửa lịch sử của ADR cũ."                                                                 | Drop helper agents: a new ADR supersedes 0002, whose history is not edited.                                                                                |

## Consequences

- A review by the session that wrote the code is weaker; a new session does it better.
- The GitHub ruleset on `main` enforces the branch decisions. Permission rules and hooks only reduce mistakes and can be bypassed.
