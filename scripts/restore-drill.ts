// `pnpm run restore-drill`: dumps the database of DATABASE_URL, restores it into a new one,
// compares the rows of every table, reads through the built API and removes the copy.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { freePort } from './smoke.ts';

function docker(args: readonly string[], what: string): string {
  const { status, stdout, stderr, error } = spawnSync('docker', args, { encoding: 'utf8' });
  if (error !== undefined) throw error;
  if (status !== 0) throw new Error(`${what} failed: ${stderr.trim()}`);
  return stdout.trim();
}

export interface DatabaseServer {
  sql(database: string, statement: string): string;
  create(database: string): void;
  drop(database: string): void;
  /** Pipes a dump of one database into another. */
  copy(from: string, to: string): void;
}

/**
 * The server behind the URL, reached inside its container: `pg_dump` must not be older than
 * the server, and the one in the container never is.
 */
export function databaseServer(url: string): DatabaseServer {
  const { port, username } = new URL(url);
  const published = `publish=${port || '5432'}`;
  const [container] = docker(['ps', '--quiet', '--filter', published], 'docker ps').split('\n');
  if (container === undefined || container === '') {
    throw new Error(`no container publishes port ${port}`);
  }
  const inside = (command: readonly string[], what: string) =>
    docker(['exec', container, ...command], what);
  const sql = (database: string, statement: string) =>
    inside(
      [
        'psql',
        '-U',
        username,
        '-d',
        database,
        '-v',
        'ON_ERROR_STOP=1',
        '-At',
        '-F',
        '\t',
        '-c',
        statement,
      ],
      'psql',
    );
  const { pathname } = new URL(url);
  const home = decodeURIComponent(pathname.slice(1));
  return {
    sql,
    create: (database) => void sql(home, `create database "${database}"`),
    // A program that was just stopped may not have closed its connections yet.
    drop: (database) => void sql(home, `drop database if exists "${database}" with (force)`),
    copy: (from, to) => {
      // The names are arguments of the shell, never part of its command line.
      const pipe =
        'set -o pipefail; pg_dump --format=custom -U "$1" "$2" | pg_restore --no-owner --exit-on-error -U "$1" --dbname="$3"';
      inside(['sh', '-c', pipe, 'sh', username, from, to], 'pg_dump | pg_restore');
    },
  };
}

const countRows = `
  select format('%I.%I', schemaname, tablename),
    (xpath('/row/c/text()', query_to_xml(
      format('select count(*) as c from %I.%I', schemaname, tablename), false, true, '')))[1]
  from pg_tables where schemaname not in ('pg_catalog', 'information_schema') order by 1`;

function rowCounts(server: DatabaseServer, database: string): Map<string, number> {
  const lines = server.sql(database, countRows).split('\n').filter(Boolean);
  return new Map(
    lines.map((line) => {
      const [table = '', rows = ''] = line.split('\t');
      return [table, Number(rows)];
    }),
  );
}

export function differences(
  source: ReadonlyMap<string, number>,
  restored: ReadonlyMap<string, number>,
): string[] {
  const found: string[] = [];
  for (const [table, rows] of source) {
    const copy = restored.get(table);
    if (copy === undefined) found.push(`${table}: ${String(rows)} rows, not restored`);
    else if (copy !== rows) {
      found.push(`${table}: ${String(rows)} rows, ${String(copy)} restored`);
    }
  }
  for (const table of restored.keys()) {
    if (!source.has(table)) found.push(`${table}: not in the source`);
  }
  return found;
}

/** Starts the built API on the database and reads one record; what went wrong, if anything. */
async function readThroughApi(databaseUrl: string): Promise<string | undefined> {
  const port = await freePort();
  const token = randomBytes(32).toString('hex');
  const child = spawn(process.execPath, ['apps/api/dist/main.js'], {
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      PORT: String(port),
      ADMIN_TOKEN: token,
      // The copy is judged as it was restored.
      AUTO_MIGRATE: 'false',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
  const closed = once(child, 'close');
  try {
    for (const deadline = Date.now() + 10_000; Date.now() < deadline;) {
      if (child.exitCode !== null) return `the API did not start: ${stderr.trim()}`;
      let response: Response;
      try {
        response = await fetch(`http://127.0.0.1:${String(port)}/system/data/sys_tables?limit=1`, {
          headers: { authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(2000),
        });
      } catch {
        await sleep(100); // Not listening yet.
        continue;
      }
      const body = await response.text();
      const read = response.ok && body.includes('"id"');
      return read ? undefined : `the API answered ${String(response.status)} ${body}`;
    }
    return 'the API did not answer';
  } finally {
    child.kill();
    await closed;
  }
}

export interface Drill {
  /** The database restored into; it is removed before the drill returns. */
  readonly database: string;
  readonly tables: ReadonlyMap<string, number>;
  readonly problems: readonly string[];
}

/**
 * The counts are taken after the dump, so writes while the drill runs show up as differences.
 */
export async function restoreDrill(url: string): Promise<Drill> {
  const server = databaseServer(url);
  const source = decodeURIComponent(new URL(url).pathname.slice(1));
  const database = `restore_drill_${randomBytes(6).toString('hex')}`;
  server.create(database);
  try {
    server.copy(source, database);
    const tables = rowCounts(server, source);
    const problems = differences(tables, rowCounts(server, database));
    const copy = new URL(url);
    copy.pathname = database;
    const failure = await readThroughApi(copy.href);
    if (failure !== undefined) problems.push(failure);
    return { database, tables, problems };
  } finally {
    server.drop(database);
  }
}

if (import.meta.main) {
  const url = process.env['DATABASE_URL'];
  if (url === undefined) throw new Error('DATABASE_URL names the database to drill');
  const { tables, problems } = await restoreDrill(url);
  const rows = [...tables.values()].reduce((sum, count) => sum + count, 0);
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(
      `Restore drill passed: ${String(tables.size)} tables and ${String(rows)} rows match, and the API reads the copy.`,
    );
  }
}
