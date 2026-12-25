export interface Config {
  port: number;
}

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const raw = env['PORT'] ?? '3000';
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer from 1 to 65535');
  }
  return { port };
}

export function readDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const url = env['DATABASE_URL'];
  if (url === undefined || !/^postgres(ql)?:\/\//.test(url)) {
    throw new Error('DATABASE_URL must be a postgres:// URL');
  }
  return url;
}
