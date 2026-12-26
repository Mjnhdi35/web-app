import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findPackages, mentioned, type Package } from './package-context.ts';

const packages: Package[] = [
  { dir: 'apps/api', name: '@web-app/api' },
  { dir: 'packages/adapter-postgres', name: '@web-app/adapter-postgres' },
  { dir: 'packages/core', name: '@web-app/core' },
];
const found = (text: string) => mentioned(text, packages).map((p) => p.dir);

describe('mentioned', () => {
  it.each([
    ['sửa trong core', ['packages/core']],
    ['rg x apps/api/src', ['apps/api']],
    ['import from @web-app/core', ['packages/core']],
    ['Get-Content .\\packages\\core\\src\\a.ts', ['packages/core']],
    ['api và adapter', ['apps/api', 'packages/adapter-postgres']],
    ['adapter-postgres', ['packages/adapter-postgres']],
  ])('%j', (text, dirs) => {
    expect(found(text)).toEqual(dirs);
  });

  it.each([
    'hardcore scores',
    'open src/adapter.ts and core.test.ts',
    'capital letters: API',
    'fix the bug',
    '<pasted_content id="1">\nabout core and api\n</pasted_content id="1">',
  ])('finds nothing in %j', (text) => {
    expect(found(text)).toEqual([]);
  });
});

describe('package-context hook', () => {
  let root: string;
  const hook = resolve('.claude/hooks/package-context.ts');

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'context-'));
    mkdirSync(join(root, 'apps/api'), { recursive: true });
    writeFileSync(join(root, 'apps/api/CLAUDE.md'), '# api');
    writeFileSync(join(root, 'apps/api/package.json'), '{"name":"@web-app/api"}');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const run = (input: object | string) =>
    spawnSync(process.execPath, [hook], {
      input: typeof input === 'string' ? input : JSON.stringify({ session_id: 's1', ...input }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    });
  const prompt = () => run({ hook_event_name: 'UserPromptSubmit', prompt: 'look at api' });
  const loaded = () =>
    run({ hook_event_name: 'InstructionsLoaded', file_path: join(root, 'apps/api/CLAUDE.md') });

  it('finds the packages that have instructions', () => {
    expect(findPackages(root)).toEqual([{ dir: 'apps/api', name: '@web-app/api' }]);
  });

  it('asks for a package named in the prompt or in a command, until it is loaded', () => {
    expect(prompt().stdout).toContain('apps/api/package.json');
    const tool = { hook_event_name: 'PostToolUse', tool_input: { command: 'rg x apps/api' } };
    expect(run(tool).stdout).toContain('apps/api/package.json');
    loaded();
    expect(prompt().stdout).toBe('');
    expect(run(tool).stdout).toBe('');
  });

  it('asks again after compaction, once', () => {
    loaded();
    const compact = { hook_event_name: 'SessionStart', source: 'compact' };
    expect(run(compact).stdout).toContain('apps/api/package.json');
    expect(run(compact).stdout).toBe('');
  });

  it('stops asking once the manifest it asked for is read', () => {
    expect(prompt().stdout).toContain('apps/api/package.json');
    const read = run({
      hook_event_name: 'PostToolUse',
      tool_name: 'Read',
      tool_input: { file_path: join(root, 'apps/api/package.json') },
    });
    expect(read.stdout).toBe('');
    expect(prompt().stdout).toBe('');
  });

  it('is run after a Read', () => {
    const settings = readFileSync('.claude/settings.json', 'utf8');
    expect(settings).toContain('"matcher": "Bash|PowerShell|Grep|Glob|Read"');
  });

  it.each(['not json', '{}', '{"session_id":"../x","hook_event_name":"UserPromptSubmit"}'])(
    'never fails on %j',
    (input) => {
      const result = run(input);
      expect(result.status).toBe(0);
      expect(result.stdout).toBe('');
    },
  );
});
