// Keeps the instruction files short and every role complete.
import { existsSync, globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const roles = [
  'researcher',
  'planner',
  'designer',
  'tester',
  'senior',
  'staff',
  'reviewer',
  'dba',
  'devops',
];
const sections = ['Use when', 'Not when', 'Read first', 'Steps', 'Output', 'Limits', 'Done when'];
const read = (path: string) => readFileSync(path, 'utf8');

describe('instruction files', () => {
  it.each(
    globSync([
      'CLAUDE.md',
      '{apps,packages}/*/CLAUDE.md',
      '.claude/rules/*.md',
      '.claude/skills/*/SKILL.md',
    ]),
  )('%s stays under 200 lines', (path) => {
    expect(read(path).split('\n').length).toBeLessThan(200);
  });

  it('every hook in the settings points to a file', () => {
    const hooks = [...read('.claude/settings.json').matchAll(/\.claude\/hooks\/[\w-]+\.ts/g)];
    expect(hooks.length).toBeGreaterThan(0);
    for (const [path] of hooks) expect(existsSync(path), path).toBe(true);
  });

  it('the guard sees the terminal tool', () => {
    expect(read('.claude/settings.json')).toMatch(
      /"matcher": "Bash\|PowerShell\|mcp__terminal__run_in_terminal\|Read\|Edit\|Write\|Grep",[^\]]*guard\.ts/,
    );
  });

  it.each(globSync('.claude/skills/*/SKILL.md'))('%s leaves model and effort alone', (path) => {
    expect(read(path)).not.toMatch(/^(model|effort):/m);
  });

  it.each(roles)('the %s role has its name, trigger and sections', (role) => {
    const text = read(`.claude/skills/${role}/SKILL.md`);
    expect(text).toContain(`name: ${role}\n`);
    expect(text).toMatch(/^description: .+Use when .+/m);
    for (const section of sections) expect(text).toContain(`\n## ${section}\n`);
  });
});
