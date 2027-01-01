# Working with the agent

Status: proposal of 2026-12-30. Applied so far: the format hook of step A, and `disallowed-tools` of step B. The rule for checks is unchanged. Sources and measurements: `docs/research/0004-agent-harness.md`. Who may change what stays in `docs/process.md`.

## 1. A request

```text
Role: /senior                      (optional)
Goal: what must be true afterwards
Scope: what may change; what must not
Input: plan slice, design, Figma link, error text
Done when: a check a person or a command can run
```

One session, one task. `/clear` between tasks and after two failed corrections.

## 2. Doing what was asked

The model is one part; the rest is what it is given and what stops it.

1. A missing goal or done criterion is asked for once, before any work.
2. The owner's description is used as written. A conflict is raised once; the agent's own design is never put in its place.
3. A question gets an answer and no file change.
4. Anything outside the scope is reported, not done.
5. "Done" names the command run and its result. A check not run is "not done", said first.
6. A rule that matters is held by the machine, in the order `docs/process.md` gives.

## 3. Roles

A role is a skill with one kind of output. It does not set a model or an effort: the owner chooses both.

| Role           | Turns this into that                   | Must not                  | Check that ends it              |
| -------------- | -------------------------------------- | ------------------------- | ------------------------------- |
| `researcher`   | Question to sourced findings           | Product code              | Every claim has a source        |
| `planner`      | Goal to slices with done criteria      | Product code              | Owner approves                  |
| `architect`    | Requirement to model, API, boundaries  | Product code              | Owner approves; ADR if needed   |
| `ui-designer`  | Flow to screens in Figma, using `ui`   | Product code              | Owner approves the frames       |
| `senior`       | Approved slice or small fix to code    | Work outside the slice    | `verify` for a slice            |
| `ui-developer` | Approved frames to React components    | New design decisions      | Screenshot beside the frame     |
| `tester`       | Criteria to tests                      | Product code              | Test fails before the change    |
| `staff`        | A choice to a recommendation and risk  | Editing what it judges    | Owner has one recommendation    |
| `reviewer`     | A diff to defects, in a new session    | `Edit`, `Write` (blocked) | Findings with file and scenario |
| `dba`          | A data question to evidence and advice | Product code, writes      | Finding has a plan or a count   |
| `devops`       | An operations need to a runbook        | Reaching another host     | Owner can run and undo it       |

`architect` is today's `designer` under a clearer name. `ui-designer` and `ui-developer` are new. No other role is added until a task has repeated.

Order for a feature with screens: `planner` → `architect` and `ui-designer` → `senior` and `ui-developer` → `reviewer`. A small fix goes straight to `senior`.

No subagents and no agent teams (ADR 0009). Separate work runs in separate sessions that the owner starts.

## 4. Figma

- Connecting is the owner's step: `claude plugin install figma@claude-plugins-official`, then sign in with `/mcp` ([Figma](https://developers.figma.com/docs/figma-mcp-server/remote-server-installation)).
- Writing to the canvas needs a Professional, Education, Organization or Enterprise plan and edit access ([write to canvas](https://developers.figma.com/docs/figma-mcp-server/write-to-canvas/)). Rate limits depend on plan and seat; the numbers were not checked.
- Figma is an outside service: what is drawn there leaves this machine. The agent writes only to a file the owner named.
- `packages/ui` and its theme are the source of components and tokens. A frame that needs a new component says so.
- Only our own design: nothing traced from another product (`.claude/rules/legal.md`).

## 5. What the harness is made of

| Part                       | Holds                             | Loaded                    |
| -------------------------- | --------------------------------- | ------------------------- |
| Root `CLAUDE.md`           | Map, commands, constraints        | Every session             |
| `.claude/rules/`           | Safety rules that always apply    | Every session             |
| A package's `CLAUDE.md`    | What is true of that package      | When a file there is read |
| `.claude/skills/`          | Roles and how-to                  | When used                 |
| `.claude/hooks/`, settings | What must happen or must not      | Enforced                  |
| `docs/plans/`              | State of each slice, the handover | Read by the slice         |
| Memory                     | The owner's preferences, pointers | Every session             |

Each fact lives in one place. Two places that disagree are a defect.

## 6. Keeping it in order

How configuration changes, the weekly review and the trial of a role are in `docs/process.md`. Besides:

- `scripts/agent-config.test.ts` and the hook tests stay green.
- Per slice, note chat turns, red `verify` runs and waiting time. A change that improves none of them is undone.

## 7. Rollout

Each step is one pull request and needs the owner's yes.

| Step | Change                                                                                   |
| ---- | ---------------------------------------------------------------------------------------- |
| A    | One rule for checks in `CLAUDE.md`, `workflow.md`, `verify`; Prettier hook after an edit |
| B    | `disallowed-tools` on the roles; `designer` becomes `architect`                          |
| C    | Figma connected by the owner; `ui-designer`, `ui-developer`, tried on one real screen    |
| D    | Slice line in plans; slim `workflow.md`                                                  |

The changes only the owner makes are listed in `docs/process.md`.
