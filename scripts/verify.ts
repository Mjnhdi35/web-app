// Runs every check in order with short output. Full logs go to .logs/.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { hashWorkspace, markVerified } from './workspace-state.ts';

interface Step {
  name: string;
  command: string;
}

const tailLines = 30;
const lineLength = 200;

// The database tests skip themselves without DATABASE_URL, so a skip would pass unchecked.
const skippedHelp = `Skipped tests fail this check. The database tests need DATABASE_URL:
  docker compose up -d --wait
  DATABASE_URL=postgres://app:app@127.0.0.1:55432/app pnpm run verify                  # Bash
  $env:DATABASE_URL='postgres://app:app@127.0.0.1:55432/app'; pnpm run verify          # PowerShell`;

export function runSteps(steps: Step[], root: string): { passed: boolean; report: string } {
  mkdirSync(join(root, '.logs'), { recursive: true });
  const report: string[] = [];
  for (const { name, command } of steps) {
    const started = Date.now();
    // A shell is needed to start pnpm on Windows; the commands are fixed strings.
    const result = spawnSync(command, {
      cwd: root,
      shell: true,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    const output = stripVTControlCharacters(`${result.stdout}${result.stderr}`);
    writeFileSync(join(root, `.logs/${name}.log`), output);

    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    const tests = /^\s*(Tests {2}.*)$/m.exec(output)?.[1];
    const status = `${name}: exit ${String(result.status)} (${seconds}s)`;
    report.push(tests ? `${status} ${tests}` : status);

    if (result.status !== 0) {
      const tail = output.trimEnd().split(/\r?\n/).slice(-tailLines);
      report.push(...tail.map((line) => line.slice(0, lineLength)));
    } else if (tests && /\d+ skipped/.test(tests)) {
      report.push(skippedHelp);
    } else {
      continue;
    }
    report.push(`Full log: .logs/${name}.log`);
    return { passed: false, report: report.join('\n') };
  }
  return { passed: true, report: report.join('\n') };
}

if (import.meta.main) {
  const root = process.cwd();
  const before = hashWorkspace(root);
  const names = ['format:check', 'lint', 'typecheck', 'build', 'test:built', 'smoke', 'e2e'];
  const { passed, report } = runSteps(
    // ":" is not allowed in a Windows file name.
    names.map((n) => ({ name: n.replace(':', '-'), command: `pnpm run ${n}` })),
    root,
  );
  console.log(report);
  if (passed) markVerified(root, before);
  else process.exitCode = 1;
}
