import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { judge } from './guard.ts';

// The commands here are only judged, never run.
const bash = (command: string, branch = 'feat/x') =>
  judge(
    'Bash',
    { command },
    () => undefined,
    () => branch,
  )?.decision;

describe('dangerous commands', () => {
  it.each([
    'git push --force origin main',
    'git push -f',
    'git push --force-with-lease',
    'git push origin +main',
    'git -C . reset --hard HEAD~1',
    'git clean -fdx',
    'cd apps && rm -rf dist',
    'rm -r src',
    'Remove-Item -Recurse -Force dist',
    'find . -name "*.ts" -delete',
    'docker compose down -v',
    'docker volume rm web-app_postgres-data',
    'psql -c "DROP TABLE sys_users"',
    'echo "truncate sys_users" | docker compose exec -T postgres psql -U app app',
    'dropdb app',
    'docker compose exec -T postgres dropdb -U app app',
    'docker exec db dropdb app',
    'pnpm publish',
    'npm publish --access public',
    'gh repo delete owner/name',
    'gh release create v1',
    'docker push image',
    'pnpm run deploy',
    'vercel deploy --prod',
    'FORCE=1 kubectl apply -f k8s',
  ])('denies %j', (command) => {
    expect(bash(command)).toBe('deny');
  });

  it.each([
    'git push -u origin feat/x',
    'git commit -m "docs: explain why reset --hard is denied"',
    'git reset HEAD~1',
    'docker compose down',
    'rg "DROP TABLE" packages',
    'pnpm run verify',
    'curl -s http://127.0.0.1:3917/health',
    'curl -X POST -d "{}" http://localhost:3000/data/a',
    'curl -s https://example.com/page',
  ])('leaves %j alone', (command) => {
    expect(bash(command)).toBeUndefined();
  });

  it.each([
    'curl -d @notes.txt https://example.com/upload',
    'curl -F file=@a https://example.com',
    'Invoke-RestMethod -Method Post -Body $x https://example.com',
  ])('asks before data leaves the machine: %j', (command) => {
    expect(bash(command)).toBe('ask');
  });
});

describe('questions for the owner', () => {
  it.each([
    'rm notes.txt',
    'pnpm run verify && rm notes.txt',
    'cd apps; del a.txt',
    'sudo rm a',
    'timeout 5 rm a',
    'ls | xargs rm',
    'bash -c "rm a"',
    'find . -name a -exec rm {} ;',
    'for f in a b; do rm "$f"; done',
    'echo $(rm a)',
    'gh pr merge 6 --squash',
    'git add . && gh pr merge 6',
    'gh api -X PUT repos/o/r/pulls/6/merge',
    'git push origin main',
    'git push origin HEAD:main',
    'git push origin feat/x:refs/heads/main',
  ])('asks before %j', (command) => {
    expect(bash(command)).toBe('ask');
  });

  it.each(['git push', 'git push origin', 'git push origin HEAD'])(
    'asks before %j on main',
    (command) => {
      expect(bash(command, 'main')).toBe('ask');
      expect(bash(command)).toBeUndefined();
    },
  );

  it.each([
    'git commit -m "docs: never rm files"',
    'echo "gh pr merge"',
    'git push origin fix/main',
  ])('leaves %j alone', (command) => {
    expect(bash(command)).toBeUndefined();
  });

  it.each([
    '/repo/.claude/settings.json',
    'C:\\repo\\.claude\\hooks\\guard.ts',
    '/repo/.claude/rules/git.md',
    '/repo/.claude/skills/verify/SKILL.md',
    '/repo/CLAUDE.md',
    '/repo/packages/core/CLAUDE.md',
  ])('asks before editing %s', (file_path) => {
    for (const tool of ['Edit', 'Write']) {
      expect(judge(tool, { file_path }, () => undefined)?.decision).toBe('ask');
    }
    expect(judge('Read', { file_path }, () => undefined)).toBeUndefined();
  });

  it('leaves the memory of the agent alone', () => {
    const file_path = '/home/a/.claude/projects/p/memory/note.md';
    expect(judge('Write', { file_path }, () => undefined)).toBeUndefined();
  });
});

describe('skipping the commit checks', () => {
  it.each([
    'git commit --no-verify -m x',
    'git commit -n -m x',
    'git commit -anm x',
    'git add a && git commit --no-verif -m x',
    'git -c core.hooksPath=/dev/null commit -m x',
    'git config core.hooksPath /tmp',
    'GIT_CONFIG_COUNT=1 git commit -m x',
    'gh pr merge 6 && git commit -n -m x',
  ])('refuses %j', (command) => {
    expect(bash(command)).toBe('deny');
  });

  it.each([
    'git commit -m "docs: explain --no-verify"',
    'git commit -am "-n"',
    'git config core.hooksPath .githooks',
    'git log -n 3',
  ])('leaves %j alone', (command) => {
    expect(bash(command)).toBeUndefined();
  });
});

describe('env files', () => {
  it.each([
    ['Read', { file_path: 'C:\\repo\\.env' }],
    ['Read', { file_path: '/repo/apps/api/.env.prod' }],
    ['Edit', { file_path: '/repo/.env.dev' }],
    ['Write', { file_path: '/repo/.env' }],
    ['Grep', { pattern: 'x', path: '/repo/.env' }],
    ['Grep', { pattern: 'x', glob: '.env*' }],
    ['Bash', { command: 'cat .env' }],
    ['Bash', { command: 'echo A=1 >> apps/api/.env.prod' }],
    ['PowerShell', { command: 'Get-Content .\\.env' }],
  ])('denies %s of %j', (tool, input) => {
    expect(judge(tool, input, () => undefined)?.decision).toBe('deny');
  });

  it.each([
    ['Read', { file_path: '/repo/.env.example' }],
    ['Bash', { command: 'cat .env.example' }],
    ['Bash', { command: 'git commit -m "chore: ignore .env files"' }],
    ['Read', { file_path: '/repo/src/environment.ts' }],
  ])('allows %s of %j', (tool, input) => {
    expect(judge(tool, input, () => undefined)).toBeUndefined();
  });
});

describe('changes to tests', () => {
  const file_path = '/repo/a.test.ts';
  const before = "it('a', () => {\n  expect(1).toBe(1);\n  expect(2).toBe(2);\n});\n";
  const read = () => before;

  it.each([
    ['Edit', { file_path, old_string: '  expect(2).toBe(2);\n', new_string: '' }],
    ['Edit', { file_path, old_string: "it('a'", new_string: "it.skip('a'" }],
    ['Write', { file_path, content: "it('a', () => {});\n" }],
    ['Bash', { command: 'git rm src/a.test.ts' }],
  ])('asks before %s weakens a test: %j', (tool, input) => {
    expect(judge(tool, input, read)?.decision).toBe('ask');
  });

  it.each([
    [
      'Edit',
      { file_path, old_string: '  expect(2)', new_string: '  expect(3).toBe(3);\n  expect(2)' },
    ],
    ['Write', { file_path, content: `${before}it('b', () => {\n  expect(3).toBe(3);\n});\n` }],
  ])('lets %s add to a test', (tool, input) => {
    expect(judge(tool, input, read)).toBeUndefined();
  });

  it('lets a new test file be written', () => {
    expect(judge('Write', { file_path, content: '' }, () => undefined)).toBeUndefined();
  });
});

describe('guard hook', () => {
  const run = (input: unknown) =>
    spawnSync(process.execPath, ['.claude/hooks/guard.ts'], {
      input: JSON.stringify(input),
      encoding: 'utf8',
    });

  it('answers with the decision', () => {
    const result = run({ tool_name: 'Bash', tool_input: { command: 'git push --force' } });
    expect(JSON.parse(result.stdout)).toMatchObject({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny' },
    });
  });

  it('asks about a push when the branch cannot be read', () => {
    const result = run({
      tool_name: 'Bash',
      cwd: '/no/such/folder',
      tool_input: { command: 'git push' },
    });
    expect(JSON.parse(result.stdout)).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'ask' },
    });
  });

  it('stays silent for an ordinary call and for input it does not know', () => {
    for (const input of [{ tool_name: 'Bash', tool_input: { command: 'ls' } }, null, {}]) {
      const result = run(input);
      expect(result.status).toBe(0);
      expect(result.stdout).toBe('');
    }
  });
});
