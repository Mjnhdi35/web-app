# 0027. Roles for database and operations work

- Status: Accepted by the owner on 2026-12-31
- Date: 2026-12-31

## Context

The seven roles of [ADR 0009](0009-agent-workflow.md) have none for how data behaves in a database or how the system is run. The owner asked: "Thêm skill như kỹ sư cao cấp trong db như rdbms data analyc, skill kỹ sư devops vận hành thực tế 10 năm" (add skills like a senior database engineer, RDBMS and data analysis, and a DevOps engineer with ten years of real operations).

## Decision

- Two roles are added: `dba` and `devops`, each a skill in `.claude/skills/`.
- The other rules of ADR 0009 hold, one role per turn included.

## Consequences

- Nine role descriptions are loaded in every session, and they can overlap; each names when another applies.
