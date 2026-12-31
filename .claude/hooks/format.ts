// PostToolUse hook: format the file just edited, so `format-check` does not fail minutes later.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { editedFile } from '../../scripts/format-hook.ts';

const root = process.env['CLAUDE_PROJECT_DIR'] ?? process.cwd();
const input: unknown = JSON.parse(await text(process.stdin));
const path = editedFile(input, root);

if (path !== undefined) {
  const prettier = join(root, 'node_modules/prettier/bin/prettier.cjs');
  const options = ['--write', '--ignore-unknown', '--log-level', 'warn'];
  spawnSync(process.execPath, [prettier, ...options, path], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}
