// Asks the agent to load a package's CLAUDE.md when the package is named or searched without
// being read. It never pastes the file: Claude Code loads it once when a file there is read.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { findPackages, mentioned, type Package } from '../../scripts/package-context.ts';

function field(input: unknown, name: string): unknown {
  if (typeof input !== 'object' || input === null) return undefined;
  return Object.entries(input).find(([key]) => key === name)?.[1];
}

const asString = (value: unknown) => (typeof value === 'string' ? value : '');

function parse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch (error) {
    // A broken input must not stop the session.
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

function ask(event: string, packages: readonly Package[]): void {
  if (packages.length === 0) return;
  const files = packages.map((p) => `${p.dir}/package.json`).join(', ');
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: event,
        additionalContext: `Before going on, read ${files} with the Read tool, so that the CLAUDE.md of each of these packages is loaded.`,
      },
    }),
  );
}

const input = parse(await text(process.stdin));
const event = asString(field(input, 'hook_event_name'));
const session = asString(field(input, 'session_id'));
const root = process.env['CLAUDE_PROJECT_DIR'] ?? process.cwd();

if (/^[\w-]+$/.test(session)) {
  const stateDir = join(root, '.logs/context');
  const stateFile = join(stateDir, `${session}.json`);
  const stored = existsSync(stateFile) ? parse(readFileSync(stateFile, 'utf8')) : [];
  const loaded = new Set(Array.isArray(stored) ? stored.map(String) : []);
  const save = () => {
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(stateFile, JSON.stringify([...loaded]));
  };
  const packages = findPackages(root);
  const unloaded = (searched: string) =>
    mentioned(searched, packages).filter((p) => !loaded.has(p.dir));

  if (event === 'PostToolUse' && field(input, 'tool_name') === 'Read') {
    // InstructionsLoaded does not fire for a file the client already holds, so reading the
    // manifest asked for has to count, or the same request repeats for the rest of the session.
    const read = asString(field(field(input, 'tool_input'), 'file_path')).replaceAll('\\', '/');
    const entry = packages.find((p) => read.endsWith(`/${p.dir}/package.json`));
    if (entry) {
      loaded.add(entry.dir);
      save();
    }
  } else if (event === 'UserPromptSubmit') {
    ask(event, unloaded(asString(field(input, 'prompt'))));
  } else if (event === 'PostToolUse') {
    const tool = field(input, 'tool_input');
    ask(
      event,
      unloaded(['command', 'path', 'glob'].map((n) => asString(field(tool, n))).join(' ')),
    );
  } else if (event === 'InstructionsLoaded') {
    const file = asString(field(input, 'file_path')).replaceAll('\\', '/');
    const entry = packages.find((p) => file.endsWith(`/${p.dir}/CLAUDE.md`));
    if (entry) {
      loaded.add(entry.dir);
      save();
    }
  } else if (event === 'SessionStart' && field(input, 'source') === 'compact' && loaded.size > 0) {
    ask(
      event,
      packages.filter((p) => loaded.has(p.dir)),
    );
    loaded.clear();
    save();
  }
}
