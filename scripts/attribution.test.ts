import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { findAttributedCommits, isAttributedCommand } from './attribution.ts';

const trailer = 'Co-Authored-By: Someone <someone@example.com>';

describe('findAttributedCommits', () => {
  const log = (...commits: [string, string][]) =>
    commits.map(([sha, message]) => `${sha}\0${message}\n\x01\n`).join('');

  it('returns the commits whose message has an attribution line', () => {
    const output = log(
      ['aaa', 'feat: one'],
      ['bbb', `feat: two\n\n${trailer}`],
      ['ccc', 'feat: three\n\n🤖 Generated with [Some Tool](https://example.com)'],
    );
    expect(findAttributedCommits(output)).toEqual(['bbb', 'ccc']);
  });

  it('allows the words inside a sentence', () => {
    const output = log(['aaa', 'docs: explain how files are generated with tsc']);
    expect(findAttributedCommits(output)).toEqual([]);
  });
});

describe('isAttributedCommand', () => {
  it.each([
    `git commit -m "feat: x" -m "${trailer}"`,
    `git -C . commit -m "x\n\n${trailer}"`,
    'gh pr create --body "Generated with a tool"',
    `gh pr edit 1 --body "${trailer}"`,
  ])('flags %j', (command) => {
    expect(isAttributedCommand(command)).toBe(true);
  });

  it.each([
    'git commit -m "feat: x"',
    'git commit -m "docs: files are generated with tsc"',
    `rg "${trailer}"`,
    'git log --grep commit',
  ])('ignores %j', (command) => {
    expect(isAttributedCommand(command)).toBe(false);
  });
});

describe('block-attribution hook', () => {
  const run = (command: string) =>
    spawnSync(process.execPath, ['.claude/hooks/block-attribution.ts'], {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
      encoding: 'utf8',
    });

  it('denies a commit with an attribution line', () => {
    const result = run(`git commit -m "x" -m "${trailer}"`);
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny' },
    });
  });

  it('stays silent for other commands', () => {
    const result = run('git status');
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
  });
});
