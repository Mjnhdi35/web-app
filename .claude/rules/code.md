# Code

<!-- prevents: 2, 7, 8, 16 -->

- Before writing or changing `.ts` code, load the `typescript` skill. Before code that touches HTTP, processes, signals, streams, timers, events or promises, also load `node-runtime`.
- A comment states only what the code cannot: a constraint, or why the obvious version is wrong. Most functions need none. Never restate names or types, narrate steps, or describe the change being made.
- No TODO, FIXME, stubs, placeholder returns or "implement later". Finish the behaviour, or leave it out and say so in the reply.
- Build only what the task needs: no parameter, option or abstraction without a caller.
- A claim about runtime behaviour comes from a test or a run, not from memory.

Check: `pnpm run lint` exits 0.
