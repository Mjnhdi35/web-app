import { text } from 'node:stream/consumers';
import { isAttributedCommand } from '../../scripts/attribution.ts';

function readCommand(input: unknown): string {
  if (typeof input !== 'object' || input === null || !('tool_input' in input)) return '';
  const toolInput = input.tool_input;
  if (typeof toolInput !== 'object' || toolInput === null || !('command' in toolInput)) return '';
  return typeof toolInput.command === 'string' ? toolInput.command : '';
}

const input: unknown = JSON.parse(await text(process.stdin));

if (isAttributedCommand(readCommand(input))) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason:
          'Remove the attribution line from the message (.claude/rules/git.md).',
      },
    }),
  );
}
