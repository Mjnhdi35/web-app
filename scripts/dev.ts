// `pnpm run dev`: the database, then the API, which migrates and restarts on change.
// Ctrl+C stops the API; the database container stays up.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

export function devEnvironment(env: NodeJS.ProcessEnv, args: readonly string[]): NodeJS.ProcessEnv {
  if (!args.includes('--random-token') || env['ADMIN_TOKEN'] !== undefined) return env;
  return { ...env, ADMIN_TOKEN: randomBytes(32).toString('hex') };
}

if (import.meta.main) {
  const env = devEnvironment(process.env, process.argv.slice(2));
  // A shell is needed to start pnpm on Windows; the commands are fixed strings.
  for (const command of ['docker compose up -d --wait', 'pnpm --filter @web-app/api dev']) {
    const { status } = spawnSync(command, { shell: true, stdio: 'inherit', env });
    if (status !== 0) {
      process.exitCode = status ?? 1;
      break;
    }
  }
}
