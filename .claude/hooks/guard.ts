import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { text } from 'node:stream/consumers';
import { judge } from '../../scripts/guard.ts';

/** Nothing when git cannot answer, so that the guard asks. */
function currentBranch(cwd: string): string | undefined {
  try {
    const args = ['branch', '--show-current'];
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim() || undefined;
  } catch {
    return undefined;
  }
}

const input: unknown = JSON.parse(await text(process.stdin));

if (typeof input === 'object' && input !== null && 'tool_name' in input && 'tool_input' in input) {
  const cwd = 'cwd' in input && typeof input.cwd === 'string' ? input.cwd : process.cwd();
  const verdict = judge(
    String(input.tool_name),
    input.tool_input,
    (path) => (existsSync(path) ? readFileSync(path, 'utf8') : undefined),
    () => currentBranch(cwd),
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
