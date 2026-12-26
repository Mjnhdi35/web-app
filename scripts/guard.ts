// What the PreToolUse hook refuses or asks about. It catches mistakes; it is not a security
// boundary, since a script or an alias can do the same things unseen.

export interface Verdict {
  decision: 'deny' | 'ask';
  reason: string;
}

const deny = (reason: string): Verdict => ({ decision: 'deny', reason });
const ask = (reason: string): Verdict => ({ decision: 'ask', reason });

/** The current branch, or nothing when it cannot be read. */
export type Branch = () => string | undefined;

const envFile = /^\.env(\.(?!(example|sample|template)$)[\w.*-]+|\*)?$/;
const envInCommand = /(^|[\s/\\'"=<>])\.env(?!\.(example|sample|template)\b)(\.[\w-]+)*(?![\w.-])/;
const touchesFiles =
  /^(cat|less|more|head|tail|type|source|\.|cp|mv|tee|sed|awk|grep|rg|code|gc|Get-Content|Set-Content|Add-Content|Out-File|Copy-Item|Move-Item|Select-String)\s/i;

const dangerous: [RegExp, string][] = [
  [/^git\b.*?\spush\b.*(\s--force\b|\s--force-with-lease\b|\s-f\b|\s\+\S)/, 'force push'],
  [/^git(\s+-[cC]\s+\S+)*\s+reset\b.*\s--hard\b/, 'git reset --hard'],
  [/^git(\s+-[cC]\s+\S+)*\s+clean\b.*\s-[a-z]*f/, 'git clean -f'],
  [/^rm\s(.*\s)?(-[a-zA-Z]*[rR][a-zA-Z]*|--recursive)\b/, 'recursive delete'],
  [/^(Remove-Item|ri|del|rd|rmdir)\b.*\s-Recurse\b/i, 'recursive delete'],
  [/^find\b.*\s-delete\b/, 'mass delete'],
  [/^docker(\s+compose)?\s+down\b.*\s(-v|--volumes)\b/, 'removing database volumes'],
  [/^docker\s+(volume\s+(rm|prune)|system\s+prune)\b/, 'removing docker data'],
  [/^(docker\b.*\s)?dropdb\b/, 'dropping a database'],
  [/^(npm|pnpm|yarn)(\s+-r|\s+--filter\s+\S+)*\s+publish\b/, 'publishing a package'],
  [/^docker\s+push\b/, 'publishing an image'],
  [/^gh\s+(release\s+create|repo\s+delete)\b/, 'releasing or deleting on GitHub'],
  [/^(npm|pnpm|yarn)\s+(run\s+)?deploy\b/, 'deploying'],
  [/^(vercel|netlify|fly|flyctl|wrangler)\b.*\bdeploy\b/, 'deploying'],
  [/^(kubectl\s+(apply|delete)|terraform\s+(apply|destroy))\b/, 'changing infrastructure'],
];
const sqlClient = /\b(psql|mysql|sqlite3)\b/;
const destructiveSql = /\b(DROP\s+(TABLE|DATABASE|SCHEMA)|TRUNCATE)\b/i;

const uploads =
  /^(curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b.*\s(-d\b|--data|-F\b|--form|-T\b|--upload-file|--post|-Body\b|-InFile\b|-X\s*(POST|PUT|PATCH)|-Method\s+(Post|Put|Patch))/i;
const localUrl = /\/\/(localhost|127\.0\.0\.1|\[::1\])[:/\s"']/;

const removers = /^(rm|rmdir|rd|ri|del|erase|remove-item)$/i;
const wrappers =
  /^(sudo|command|env|nohup|time|nice|builtin|exec|timeout|xargs|do|then|else|if|!)$/;
const unsafeSetting = /^(core\.hookspath|alias\.|include\.|includeif\.)/i;
const substitutedRemoval = /(\$\(|`)\s*(rm|rmdir|del|Remove-Item)(?![\w.-])/i;
// Not all of `.claude/`: the agent's memory lives under a folder of that name.
const agentConfig =
  /(^|\/)(CLAUDE\.md|\.claude\/(settings[^/]*\.json|(hooks|rules|skills|agents)\/.*))$/;

/** The words of each command in the line. A quoted separator stays inside its word. */
function commands(line: string, powershell: boolean): string[][] {
  const all: string[][] = [[]];
  let word: string | undefined;
  let quote = '';
  const endWord = () => {
    if (word !== undefined) all.at(-1)?.push(word);
    word = undefined;
  };
  for (let i = 0; i < line.length; i += 1) {
    const char = line.charAt(i);
    if (quote) {
      if (char === quote) quote = '';
      else word = (word ?? '') + char;
    } else if (char === '"' || char === "'") {
      quote = char;
      word ??= '';
    } else if (char === '\\' && !powershell) {
      i += 1;
      word = (word ?? '') + line.charAt(i);
    } else if (/[;&|\n()`]/.test(char)) {
      endWord();
      all.push([]);
    } else if (/\s/.test(char)) {
      endWord();
    } else {
      word = (word ?? '') + char;
    }
  }
  endWord();
  return all.filter((words) => words.length > 0);
}

/** The program a command really starts, past assignments and wrappers, and its arguments. */
function program(words: string[]): [string, string[]] {
  let at = 0;
  let wrapped = false;
  while (at < words.length) {
    const word = words[at] ?? '';
    const skipped = /^\w+=/.test(word) || (wrapped && /^(-|\d)/.test(word));
    if (wrappers.test(word)) wrapped = true;
    else if (!skipped) break;
    at += 1;
  }
  const name = (words[at] ?? '').split(/[/\\]/).at(-1) ?? '';
  return [name.replace(/\.exe$/i, ''), words.slice(at + 1)];
}

/** The command line a shell was handed as text, if that is what this command does. */
function handedOn(words: string[]): string | undefined {
  const [name, args] = program(words);
  if (name === 'eval') return args.join(' ');
  if (!/^(bash|sh|zsh|pwsh|powershell|cmd)$/i.test(name)) return undefined;
  const at = args.findIndex((arg) => /^(-[a-z]*c|-Command|\/c)$/i.test(arg));
  return at < 0 ? undefined : args.slice(at + 1).join(' ');
}

/** Every command in the line, including those inside text given to another shell. */
function allCommands(line: string, powershell: boolean): string[][] {
  return commands(line, powershell).flatMap((words) => {
    const inner = handedOn(words);
    return inner === undefined ? [words] : [words, ...allCommands(inner, powershell)];
  });
}

function removes(words: string[]): boolean {
  const [name, args] = program(words);
  const exec = args.indexOf('-exec');
  return removers.test(name) || (exec >= 0 && removes(args.slice(exec + 1)));
}

function parseGit(
  words: string[],
): { settings: string[]; verb: string; args: string[] } | undefined {
  const [name, rest] = program(words);
  if (name !== 'git') return undefined;
  const settings: string[] = [];
  let at = 0;
  for (; (rest[at] ?? '').startsWith('-'); at += 1) {
    const option = rest[at] ?? '';
    if (option === '-c' || option === '--config-env') settings.push(rest[(at += 1)] ?? '');
    else if (option.startsWith('--config-env='))
      settings.push(option.slice('--config-env='.length));
    else if (option === '-C') at += 1;
  }
  return { settings, verb: rest[at] ?? '', args: rest.slice(at + 1) };
}

/** `-n` in any spelling, but not as the value of another option. */
function skipsChecks(args: string[]): boolean {
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at] ?? '';
    if (arg === '--') return false;
    if (arg.length >= '--no-v'.length && '--no-verify'.startsWith(arg)) return true;
    if (/^--(message|file|reuse-message|reedit-message|template|author|date)$/.test(arg)) at += 1;
    const cluster = /^-([^-].*)$/.exec(arg)?.[1] ?? '';
    for (let i = 0; i < cluster.length; i += 1) {
      const flag = cluster.charAt(i);
      if (flag === 'n') return true;
      // The rest of the cluster, or the next word, is the value of this option.
      if ('mFcCtuS'.includes(flag)) {
        if (i === cluster.length - 1 && 'mFcCt'.includes(flag)) at += 1;
        break;
      }
    }
  }
  return false;
}

/** `git config` may set the hooks folder to the one the repository ships, and may read it. */
function movesHooks(args: string[]): boolean {
  const at = args.findIndex((arg) => arg.toLowerCase() === 'core.hookspath');
  if (at < 0) return args.includes('--remove-section') && args.includes('core');
  if (args.some((arg) => /^(--unset(-all)?|unset)$/.test(arg))) return true;
  const value = args[at + 1];
  return value !== undefined && value !== '.githooks';
}

function pushesToMain(args: string[], branch: Branch): boolean {
  const refs = args.filter((w) => !w.startsWith('-')).slice(1);
  if (refs.length === 0 || refs.includes('HEAD')) {
    const current = branch();
    if (current === undefined || current === 'main') return true;
  }
  return refs.some((ref) => /(^|:)(refs\/heads\/)?main$/.test(ref));
}

function judgeWords(words: string[], branch: Branch): Verdict | undefined {
  const git = parseGit(words);
  if (
    words.some((w) => /^(\$env:)?GIT_CONFIG\w*(=|$)/i.test(w)) ||
    git?.settings.some((s) => unsafeSetting.test(s)) ||
    (git?.verb === 'commit' && skipsChecks(git.args)) ||
    (git?.verb === 'config' && movesHooks(git.args))
  ) {
    return deny('skipping the commit checks. Fix what the check reports.');
  }
  if (git?.verb === 'push' && pushesToMain(git.args, branch)) return ask('this pushes to main.');
  if (removes(words)) return ask('this deletes a file or folder.');
  const [name, args] = program(words);
  const merges =
    name === 'gh' &&
    ((args[0] === 'pr' && args[1] === 'merge') ||
      (args[0] === 'api' && args.some((arg) => /\/merges?$/.test(arg))));
  return merges ? ask("merging is the owner's call.") : undefined;
}

function judgeSegment(segment: string): Verdict | undefined {
  const found = dangerous.find(([pattern]) => pattern.test(segment));
  if (found) return deny(`${found[1]}. Give the owner the command to run.`);
  if (envInCommand.test(segment) && (touchesFiles.test(segment) || segment.includes('>'))) {
    return deny('env files hold secrets. Only .env.example is readable.');
  }
  if (uploads.test(segment) && !localUrl.test(`${segment} `)) {
    return ask('this sends data off this machine.');
  }
  if (/^(git\s+)?(rm|del|Remove-Item)\b.*\.test\.tsx?\b/i.test(segment)) {
    return ask('this removes a test file.');
  }
  return undefined;
}

function judgeCommand(command: string, powershell: boolean, branch: Branch): Verdict | undefined {
  if (sqlClient.test(command) && destructiveSql.test(command)) {
    return deny('destructive SQL. Give the owner the statement to run.');
  }
  const segments = command
    .split(/&&|\|\||[;|\n]/)
    .map((part) => part.trim().replace(/^(\w+=\S*\s+|sudo\s+)+/, ''));
  const verdicts = [
    ...segments.map(judgeSegment),
    ...allCommands(command, powershell).map((words) => judgeWords(words, branch)),
    substitutedRemoval.test(command) ? ask('this deletes a file or folder.') : undefined,
  ];
  // A refusal anywhere in the command wins over a question.
  return verdicts.find((v) => v?.decision === 'deny') ?? verdicts.find((v) => v !== undefined);
}

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;
const assertions = /\b(expect|it|test)(\.\w+)*\s*\(/g;
const disabled = /\b(it|test|describe)(\.\w+)*\.(only|skip|todo)\b/g;

function weakens(before: string, after: string): boolean {
  return (
    count(after, assertions) < count(before, assertions) ||
    count(after, disabled) > count(before, disabled)
  );
}

function field(input: unknown, name: string): string {
  if (typeof input !== 'object' || input === null) return '';
  const value: unknown = Object.entries(input).find(([key]) => key === name)?.[1];
  return typeof value === 'string' ? value : '';
}

/** `read` gives the current content of a file, or nothing when there is none. */
export function judge(
  tool: string,
  input: unknown,
  read: (path: string) => string | undefined,
  branch: Branch = () => undefined,
): Verdict | undefined {
  if (tool === 'Bash' || tool === 'PowerShell') {
    return judgeCommand(field(input, 'command'), tool === 'PowerShell', branch);
  }

  const path = field(input, 'file_path') || field(input, 'path');
  const names = [path, field(input, 'glob')].map((p) => p.split(/[/\\]/).at(-1) ?? '');
  if (names.some((name) => envFile.test(name))) {
    return deny('env files hold secrets. Only .env.example is readable.');
  }

  if (tool !== 'Edit' && tool !== 'Write') return undefined;
  if (agentConfig.test(path.replaceAll('\\', '/'))) {
    return ask('this changes the instructions or settings of the agent.');
  }
  if (!/\.test\.tsx?$/.test(path)) return undefined;
  const weakened =
    tool === 'Edit'
      ? weakens(field(input, 'old_string'), field(input, 'new_string'))
      : weakens(read(path) ?? '', field(input, 'content'));
  return weakened ? ask('this removes or disables part of a test.') : undefined;
}
