# Git cheat sheet

Favorite settings, daily commands, and rebase notes for real workflows.

- [Git settings](#git-settings-to-make-your-life-better)
- [Everyday commands](#everyday-commands)
- [Daily usage tips](#daily-usage-tips)
- [Rebasing branches](#rebasing-branches)
- [Worktrees](#worktrees)
- [Pull request workflow](#pull-request-workflow)

# Git settings to make your life better

```bash
# Create a remote tracking branch on first push without
# `git branch --set-upstream-to <remote-branch>`. Favorite "new" Git feature.

git config --global push.autoSetupRemote true

# VS Code as the editor for commit messages
git config --global core.editor "code --wait"

# Remember how you resolved a conflict so rerere can reuse it next time
git config --global rerere.enabled true

# Favorite aliases
git config --global alias.co checkout
git config --global alias.ci commit
git config --global alias.st status
git config --global alias.br branch
git config --global alias.unstage 'reset HEAD --'   # unstage paths
git config --global alias.last 'log -1 HEAD'        # show last commit
git config --global alias.undo 'reset HEAD~1'       # undo last commit (keeps files)
git config --global alias.main 'checkout main'      # checkout main
git config --global alias.logs log                  # "log" vs "logs" both work
```

# Everyday commands

## Status, diff, log

```bash
git status
git status -sb                 # short branch + file status
git diff                       # unstaged changes
git diff --staged              # staged changes
git diff main...HEAD           # commits on this branch since it diverged from main
git log --oneline --graph -20
git log --oneline --author='you' --since='2 weeks ago'
```

## Stage, commit, restore

```bash
git add -p                     # stage hunks interactively
git add <path>
git restore <path>             # discard unstaged working-tree changes
git restore --staged <path>    # unstage, keep working tree
git commit -m "message"
git commit --amend --no-edit   # fold staged changes into last commit
```

## Branches and remotes

```bash
git switch -c feature/foo      # create + switch (or: git checkout -b)
git switch main
git branch -d feature/foo      # delete merged local branch
git branch -vv                 # local branches + tracking remotes
git fetch origin
git pull --rebase              # update current branch onto remote tip
git push
git push -u origin HEAD        # first push + set upstream (also covered by autoSetupRemote)
```

## Stash

```bash
git stash -u                   # stash tracked + untracked
git stash list
git stash pop
git stash drop
```

# Daily usage tips

## Checkout previous branch

`-` refers to the previous branch (like `cd -`).

```bash
git switch -
# or
git checkout -
# with alias:
git co -
```

## Fold changes into the last commit

Safe when the commit is **only yours** and has not been shared, or when you intentionally rewrite a branch tip.

```bash
git add .
git commit --amend --no-edit
git push --force-with-lease
```

Prefer `--force-with-lease` over `--force` so you do not overwrite new remote commits you have not fetched.

## Stash all files including untracked

```bash
git stash -u
```

Note: Oh My Zsh’s git plugin has a `gstu` alias for this.

# Rebasing branches

`git rebase <onto>` replays your current branch’s commits **on top of** `<onto>`.

Example: update `feature` onto latest `main`:

```bash
git switch feature
git fetch origin
git rebase origin/main
```

Interactive rebase (reorder, squash, edit):

```bash
git rebase -i origin/main
```

### Conflict labels during a rebase

During a rebase conflict, Git’s “ours” / “theirs” are **inverted** compared to a merge:

| Label | Means during rebase |
| ----- | ------------------- |
| Current / “ours” (`--ours`) | The branch you are rebasing **onto** (e.g. `main`) |
| Incoming / “theirs” (`--theirs`) | The commit being replayed from **your** branch |

### Rebase controls

- `git rebase --continue` — continue after resolving conflicts and `git add`
- `git rebase --abort` — abort and restore the pre-rebase state
- `git rebase --skip` — drop the commit that caused the conflict
- `git rebase --edit-todo` — edit the interactive todo list mid-rebase

### Pushing after a rebase

Rewriting history changes commit SHAs. Update a remote branch with a lease-protected force push:

```bash
git push --force-with-lease
```

> [!IMPORTANT]
> After rebasing a branch that already exists on the remote, a normal `git push` will be rejected. Use `git push --force-with-lease` (not bare `-f`) so you do not clobber commits someone else pushed.

# Worktrees

A **worktree** is a second checkout of the same repo so you can work on two branches without stashing or cloning again.

```bash
# List linked worktrees
git worktree list

# Check out an existing branch in a sibling folder
git worktree add ../cheat-sheets-hotfix hotfix/login

# Create a new branch starting from origin/main
# (--no-track: don't make origin/main the new branch's upstream)
git fetch origin
git worktree add --no-track -b feature/search ../cheat-sheets-search origin/main

# Remove when finished (the branch itself is kept; refuses if the tree is dirty)
git worktree remove ../cheat-sheets-hotfix
# If the folder was deleted manually:
git worktree prune
```

Notes:

- Each worktree has its own working tree and index; the `.git` dir is shared.
- A branch can be checked out in only **one** worktree at a time; Git refuses a second checkout.
- Great for review-while-coding, agent worktrees, or long-running fixes beside `main`.

# Pull request workflow

Assuming GitHub CLI (`gh`) is installed and authenticated.

## Start a PR branch

```bash
git fetch origin
git switch -c feature/short-name origin/main
# ... commits ...
git push -u origin HEAD
gh pr create --fill
# or guided:
gh pr create --title "Add searchable viewer" --body "$(cat <<'EOF'
## Summary
- What changed and why

## Test plan
- [ ] npm test
- [ ] npm run build && npm start
EOF
)"
```

## Review / update an open PR

```bash
gh pr status
gh pr view
gh pr checks
gh pr diff
# Push more commits on the same branch — the PR updates automatically
git push
```

## Sync with main

```bash
git fetch origin
git rebase origin/main
git push --force-with-lease
```

## Merge and clean up

```bash
# Squash-merge, delete the remote + local branch, and switch to main
gh pr merge --squash --delete-branch
git pull
# If the local branch is still around: -D, because a squash merge
# leaves it "not fully merged" and plain -d refuses
git branch -D feature/short-name
```

## Handy one-liners

```bash
gh pr checkout 42                  # review someone else's PR locally
gh pr create --web                 # open the browser create form
gh pr comment --body "LGTM after rebase"
```
