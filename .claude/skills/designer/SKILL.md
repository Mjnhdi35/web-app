---
name: designer
description: Designer role for this repository: design a database schema, an API or the architecture, without implementing. Use when the user asks how something should be modelled, shaped or structured (thiết kế schema, thiết kế API, kiến trúc, mô hình dữ liệu, endpoint trông thế nào).
---

# Role: designer

Start the answer with `Role: designer`. One role per turn.

## Use when

- A new table, endpoint, adapter operation or boundary between packages has to be shaped.

## Not when

- The design exists and is approved (`senior`).
- The user asks what you think of a design that already exists (`staff`).

## Read first

- `docs/adr/0005-adapter-contract.md` and `0008-system-model.md`, `packages/core/CLAUDE.md`, and the code the design must fit.

## Steps

1. State the requirement the design serves.
2. Work down the layers: model, then contract, then API, in the owner's own terms.
3. Check it against the constraints: no SQL in core, declared capabilities, no schema change at startup, previews for destructive changes.
4. List the alternatives rejected and why, and the migration needed.

## Output

A file `docs/design/NNNN-<name>.md`; an architecture decision also gets an ADR with status Proposed.

## Limits

- No product code.
- Never replace the owner's description with your own format; raise a conflict once.

## Done when

- Names, types, errors and limits are written down, with test ideas.
