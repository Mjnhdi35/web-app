// What the PreToolUse hook refuses or asks about. It catches mistakes; it is not a security
// boundary, since a script or an alias can do the same things unseen.

export interface Verdict {
  decision: 'deny' | 'ask';
  reason: string;
}

const deny = (reason: string): Verdict => ({ decision: 'deny', reason });
const ask = (reason: string): Verdict => ({ decision: 'ask', reason });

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

function judgeCommand(command: string): Verdict | undefined {
  if (sqlClient.test(command) && destructiveSql.test(command)) {
    return deny('destructive SQL. Give the owner the statement to run.');
  }
  for (const part of command.split(/&&|\|\||[;|\n]/)) {
    const segment = part.trim().replace(/^(\w+=\S*\s+|sudo\s+)+/, '');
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
  }
  return undefined;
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
): Verdict | undefined {
  if (tool === 'Bash' || tool === 'PowerShell') return judgeCommand(field(input, 'command'));

  const path = field(input, 'file_path') || field(input, 'path');
  const names = [path, field(input, 'glob')].map((p) => p.split(/[/\\]/).at(-1) ?? '');
  if (names.some((name) => envFile.test(name))) {
    return deny('env files hold secrets. Only .env.example is readable.');
  }

  if ((tool !== 'Edit' && tool !== 'Write') || !/\.test\.tsx?$/.test(path)) return undefined;
  const weakened =
    tool === 'Edit'
      ? weakens(field(input, 'old_string'), field(input, 'new_string'))
      : weakens(read(path) ?? '', field(input, 'content'));
  return weakened ? ask('this removes or disables part of a test.') : undefined;
}
