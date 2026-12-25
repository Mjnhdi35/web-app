import { existsSync, readFileSync } from 'node:fs';
import { text } from 'node:stream/consumers';
import { judge } from '../../scripts/guard.ts';

const input: unknown = JSON.parse(await text(process.stdin));

if (typeof input === 'object' && input !== null && 'tool_name' in input && 'tool_input' in input) {
  const verdict = judge(String(input.tool_name), input.tool_input, (path) =>
    existsSync(path) ? readFileSync(path, 'utf8') : undefined,
  );
  if (verdict) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: verdict.decision,
          permissionDecisionReason: `Blocked by .claude/hooks/guard.ts: ${verdict.reason}`,
        },
      }),
    );
  }
}
