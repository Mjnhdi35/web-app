// Fails CI when an installed package has a licence that nobody has decided about.
import { execSync } from 'node:child_process';

const allowed = new Set([
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  'BlueOak-1.0.0',
]);
// Each decided by the owner.
const exceptions = [
  // Weak copyleft, used to build the tests and the CSS of the apps. Its platform binaries
  // have suffixed names.
  { license: 'MPL-2.0', name: /^lightningcss(-|$)/ },
  // Browser support data that Next.js needs; it asks for attribution.
  { license: 'CC-BY-4.0', name: /^caniuse-lite$/ },
];

/** `report` is the parsed output of `pnpm licenses list --json`. */
export function badLicenses(report: unknown): string[] {
  if (typeof report !== 'object' || report === null || Array.isArray(report)) {
    throw new Error('unexpected licence report');
  }
  return Object.entries(report).flatMap(([license, packages]: [string, unknown]) => {
    if (allowed.has(license)) return [];
    if (!Array.isArray(packages)) throw new Error('unexpected licence report');
    return packages.flatMap((entry: unknown) => {
      const name =
        typeof entry === 'object' && entry !== null && 'name' in entry ? String(entry.name) : '?';
      const excepted = exceptions.some((e) => e.license === license && e.name.test(name));
      return excepted ? [] : [`${name}: ${license}`];
    });
  });
}

if (import.meta.main) {
  // A shell is needed to start pnpm on Windows; the command is a fixed string.
  const report: unknown = JSON.parse(
    execSync('pnpm licenses list --json -r', { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }),
  );
  const bad = badLicenses(report);
  if (bad.length > 0) {
    console.error(`Licences that need the owner's decision:\n${bad.join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('All dependency licences are allowed.');
  }
}
