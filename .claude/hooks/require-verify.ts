// Stop hook: code that changed must have passed `pnpm run verify` before the turn ends.
import { text } from 'node:stream/consumers';
import { changedCode, isVerified } from '../../scripts/workspace-state.ts';

const input: unknown = JSON.parse(await text(process.stdin));
const alreadyBlocked =
  typeof input === 'object' &&
  input !== null &&
  'stop_hook_active' in input &&
  input.stop_hook_active === true;
const root = process.env['CLAUDE_PROJECT_DIR'] ?? process.cwd();

if (!alreadyBlocked && changedCode(root).length > 0 && !isVerified(root)) {
  console.log(
    JSON.stringify({
      decision: 'block',
      reason:
        'Code changed since the last passing check. Run `pnpm run verify`, or say why it cannot run.',
    }),
  );
}
