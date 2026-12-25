const messageLine = /^\s*co-authored-by\s*:|^\W*generated with\b/im;
// In a command the message may start after a quote, so a line start is not enough.
const inCommand = /co-authored-by\s*:|(^|["'])\W*generated with\b/im;
const writesMessage = /\bgit\b[^;&|\n]*?\scommit\b|\bgh\s+pr\s+(create|edit)\b/;

/** `log` is the output of `git log --format=%H%x00%B%x01`. */
export function findAttributedCommits(log: string): string[] {
  return log.split('\x01').flatMap((entry) => {
    const [sha = '', message = ''] = entry.trim().split('\0');
    return messageLine.test(message) ? [sha] : [];
  });
}

export function isAttributedCommand(command: string): boolean {
  return writesMessage.test(command) && inCommand.test(command);
}
