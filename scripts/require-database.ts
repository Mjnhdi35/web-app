/** Without this, the database tests would be skipped and the CI job would still pass. */
export function requireDatabase(env: NodeJS.ProcessEnv): void {
  if (env['CI'] === 'true' && env['DATABASE_URL'] === undefined) {
    throw new Error('DATABASE_URL must be set in CI');
  }
}

export default function setup(): void {
  requireDatabase(process.env);
}
