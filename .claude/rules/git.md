# Git

- Branch from `main` as `<feat|fix|refactor|test|docs|chore>/<short-description>`. No work on `main`, no worktrees.
- One purpose per commit. Stage by path and read `git diff --staged` before committing.
- No `Co-authored-by` or `Generated with` lines in commits or pull requests.
- Commit on `main`, push, merge and opening a pull request happen only when the current request says so.

## Pull request to cleanup

- One task, one short-lived branch from an up-to-date `origin/main`. Do not stack a branch on an unmerged one.
- A pull request is merged by squash, with green CI, when the user asks. The title is the commit on `main`.
- After the merge, delete the branch on GitHub and locally. Delete a branch only when its pull request is merged or its commits are in another kept branch.

Check: `git branch --show-current` is not `main`; the `commit-messages` CI job passes.
