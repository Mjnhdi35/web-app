import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { judge } from './guard.ts';

// The commands here are only judged, never run.
const bash = (command: string) => judge('Bash', { command }, () => undefined)?.decision;

describe('dangerous commands', () => {
  it.each([
    'git push --force origin main',
    'git push -f',
    'git push --force-with-lease',
    'git push origin +main',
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
    'cmd /c rmdir /s /q dist',
    'cmd //c "rd /s /q dist"',
    'cmd.exe /c del /s *.ts',
  ])('asks before %j', (command) => {
    expect(bash(command)).toBe('ask');
  });

  it.each([
    'psql -h db.example.com -c "DROP TABLE sys_users"',
    'psql postgres://app@10.0.0.5/app -c "TRUNCATE sys_users"',
    'dropdb --host=db.example.com app',
  ])('denies %j on another host', (command) => {
    expect(bash(command)).toBe('deny');
  });

  it.each([
    'git push -u origin feat/x',
    'git commit -m "docs: explain why reset --hard is denied"',
    'git reset HEAD~1',
    'rm notes.txt',
    'cmd /c rmdir empty-folder',
    'cmd /c dir /s',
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

describe('commands that discard work', () => {
  it.each([
    'git checkout -- .',
    'git checkout .',
    'git checkout main -- package.json',
    'git stash drop',
    'git stash clear',
  ])('asks before %j', (command) => {
    expect(bash(command)).toBe('ask');
  });

  it.each(['git rm a.ts', 'git checkout main', 'git checkout -b feat/x', 'git stash pop'])(
    'leaves %j alone',
    (command) => {
      expect(bash(command)).toBeUndefined();
    },
  );

  it('refuses the whole line when a later part is refused', () => {
    expect(bash('git stash drop && git push --force')).toBe('deny');
  });
});

describe('commands typed into a terminal tab', () => {
  const terminal = (command: string) =>
    judge('mcp__terminal__run_in_terminal', { command }, () => undefined)?.decision;

  it.each(['git push --force', 'Get-Content .env'])('denies %j', (command) => {
    expect(terminal(command)).toBe('deny');
  });

  it.each(['rm -rf dist', 'rm notes.txt', 'Remove-Item a.txt', 'pnpm dlx cowsay'])(
    'asks before %j',
    (command) => {
      expect(terminal(command)).toBe('ask');
    },
  );

  it.each([
    'git reset HEAD~1',
    'pnpm add left-pad',
    'pnpm run dev',
    'pnpm run verify',
    'docker compose up -d --wait',
  ])('leaves %j alone', (command) => {
    expect(terminal(command)).toBeUndefined();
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

  it('stays silent for an ordinary call and for input it does not know', () => {
    for (const input of [{ tool_name: 'Bash', tool_input: { command: 'ls' } }, null, {}]) {
      const result = run(input);
      expect(result.status).toBe(0);
      expect(result.stdout).toBe('');
    }
  });
});
