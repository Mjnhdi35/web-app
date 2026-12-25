import { describe, expect, it } from 'vitest';
import { badLicenses } from './check-licenses.ts';
import { pullRequestWarnings } from './check-pull-request.ts';

describe('badLicenses', () => {
  const report = (license: string, name: string) => ({ [license]: [{ name }] });

  it('accepts the allowed licences and the listed exceptions', () => {
    expect(badLicenses(report('MIT', 'a'))).toEqual([]);
    expect(badLicenses(report('MPL-2.0', 'lightningcss-linux-x64-gnu'))).toEqual([]);
  });

  it.each(['GPL-3.0', 'MPL-2.0', 'BUSL-1.1', 'Unknown'])('refuses %s', (license) => {
    expect(badLicenses(report(license, 'x'))).toEqual([`x: ${license}`]);
  });

  it('refuses a report it cannot read', () => {
    expect(() => badLicenses([])).toThrow('unexpected');
  });
});

describe('pullRequestWarnings', () => {
  it('is quiet for a small change', () => {
    expect(pullRequestWarnings('10\t2\tapps/api/src/a.ts\n', '')).toEqual([]);
  });

  it('counts added and removed lines, not the lockfile or binary files', () => {
    const numstat = '300\t101\ta.ts\n900\t0\tpnpm-lock.yaml\n-\t-\tlogo.png\n';
    expect(pullRequestWarnings(numstat, '')).toEqual([expect.stringContaining('401 lines')]);
  });

  it('names deleted tests and tests that lose lines', () => {
    const warnings = pullRequestWarnings('0\t9\ta.test.ts\n3\t0\tb.test.ts\n', 'D\tc.test.ts\n');
    expect(warnings).toEqual([
      expect.stringContaining('a.test.ts'),
      expect.stringContaining('c.test.ts'),
    ]);
  });
});
