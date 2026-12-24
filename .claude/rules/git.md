# Git

- Branch from `main` as `<feat|fix|refactor|test|docs|chore>/<short-description>`. No work on `main`, no worktrees.
- One purpose per commit. Stage by path and read `git diff --staged` before committing.
- No `Co-authored-by` or `Generated with` lines in commits or pull requests.
- Commit on `main`, push, merge and opening a pull request happen only when the current request says so.

Check: `git branch --show-current` is not `main`; the `commit-messages` CI job passes.
