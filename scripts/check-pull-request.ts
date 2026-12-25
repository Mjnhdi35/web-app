// Warns about what a reviewer should not miss. It never fails the run.
import { execFileSync } from 'node:child_process';

const maxLines = 400;
const notCounted = /(^|\/)pnpm-lock\.yaml$/;
const testFile = /\.test\.tsx?$/;

/** `numstat` and `nameStatus` are the outputs of `git diff` with those options. */
export function pullRequestWarnings(numstat: string, nameStatus: string): string[] {
  const rows = numstat
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [added = '', removed = '', path = ''] = line.split('\t');
      return { added: Number(added) || 0, removed: Number(removed) || 0, path };
    });
  const size = rows
    .filter((row) => !notCounted.test(row.path))
    .reduce((sum, row) => sum + row.added + row.removed, 0);
  const deleted = nameStatus
    .split('\n')
    .filter((line) => line.startsWith('D\t'))
    .map((line) => line.slice(2));

  return [
    ...(size > maxLines
      ? [`This change has ${String(size)} lines, over ${String(maxLines)}. Consider splitting it.`]
      : []),
    ...rows
      .filter((row) => testFile.test(row.path) && row.removed > 0 && !deleted.includes(row.path))
      .map((row) => `Read this test change, it removes lines: ${row.path}`),
    ...deleted.filter((path) => testFile.test(path)).map((path) => `Test file deleted: ${path}`),
  ];
}

if (import.meta.main) {
  const { BASE_SHA, HEAD_SHA } = process.env;
  if (!BASE_SHA || !HEAD_SHA) throw new Error('BASE_SHA and HEAD_SHA are required');
  const diff = (option: string) =>
    execFileSync('git', ['diff', option, '--no-renames', `${BASE_SHA}...${HEAD_SHA}`], {
      encoding: 'utf8',
    });
  for (const warning of pullRequestWarnings(diff('--numstat'), diff('--name-status'))) {
    console.log(`::warning::${warning}`);
  }
}
