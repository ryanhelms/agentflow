# Task worktrees

Each task gets one GitHub issue, one linked Git worktree and one pull request into the
integration branch (`develop`). A coordinator merges the PR. The worktree and its branches
are removed after the merge. `main` only receives release promotions.

The agentflow repository uses `develop` as its integration branch. Program PRs
target `develop`, where the coordinator merges them. Phase tags such as
`develop-p11` are checkpoints. The owner merges a release PR into `main` after
reviewing its exact contents.

## The lifecycle

| Step | Who | Command |
| --- | --- | --- |
| 1. Create or pick the issue | agent or developer | `agentflow task create`, `agentflow work` |
| 2. Create the worktree | agent or developer, from the primary checkout | `agentflow start <issue> --worktree` |
| 3. Work, test and commit | agent, in the worktree only | `agentflow commit` |
| 4. Open the PR into `develop` | agent | `agentflow pr` |
| 5. Merge the PR | coordinator | `gh pr merge` (needs `policy.coordinator_merge`) |
| 6. Remove the worktree and branches | agent or developer | `agentflow finish` |
| 7. Clean up everything merged | anyone | `agentflow sweep` |
| 8. Release `develop` to `main` | the developer only | `agentflow promote` |

## The integration branch

Set `worktree.base` in `.agentflow/config.yml` to name the branch work starts from and
pull requests go into:

```yaml
worktree:
  base: develop
```

- `agentflow start` creates the branch or worktree from `origin/develop`. Its confirmation
  summary names the start point (`start_point`, for example `refs/remotes/origin/develop`)
  and its commit (`start_commit`), and the branch starts at exactly that commit. If
  `origin/develop` moves before you confirm, the confirmation no longer matches and
  `start` asks again. If `origin/develop` does not exist, it uses a local `develop`. If
  neither exists, it falls back to the remote's default branch. When `start` creates the
  branch, its result carries `start_point` and `start_commit` too.
- The value is looked up only as the branch `refs/remotes/origin/<base>` or
  `refs/heads/<base>`, never as a tag, a stash, a commit or `FETCH_HEAD`.
- `agentflow pr` proposes `develop` as the base.
- `agentflow pr --check` (its commit lint included), the commit list in a pull request
  description agentflow writes, `agentflow scope`, `agentflow collisions` and the lookup
  of a branch's task from its commits compare the branch with `origin/develop`, or with
  a local `develop` when there is no remote one.
- Without the key, all of these use the remote's default branch, as before.
- The key does not change everything. For example, the control files an AI session
  reports as changed are still compared with the default branch.
- The value must be a plain branch name: letters, digits, `.`, `_`, `-` and `/`, not
  starting with `-` or `.`, and not `HEAD` or a name starting with `refs/`. agentflow
  refuses to load a config with any other value.
- `policy.allow_auto_pr_publication` covers only pull requests into the remote's default
  branch, so a pull request into `develop` always asks for confirmation.

This repository sets `base: develop` while the ACP platform program runs.

## Where worktrees go

Every task provider (GitHub Issues, Jira, Asana, repository tasks) uses the same path:

```
<root>/<repo>/<branch>
```

- `<root>` is `worktree.root` in `.agentflow/config.yml`, else `worktree.root` in
  `~/.agentflow/config.yml`, else `~/.worktrees`.
- `<repo>` is the last path component of `origin`, or the primary checkout's directory name.
- A branch with slashes nests: `feat/x` becomes `<root>/<repo>/feat/x`.

`agentflow start --worktree` prints the path and the `cd` command to start your agent there.
With `--json`, standard output holds only the result that `agentflow_start` returns
(`worktree` is the path, `next` the command), and the confirmation summary and prompt go to
standard error. `--json` needs the task key, and asks before it writes unless you add `--yes`.
It also writes `.agentflow/worktree.yml` with the issue, branch, base, base commit, repository
and creation time. The file is listed in `.git/info/exclude`, so it is never committed.

## go.work for multi-repository Go work

Configure the `go.work` written into each new worktree:

```yaml
worktree:
  go_work:
    use: [".", "multiplayer"]
    siblings:
      agent-acp.local/sdks/go: { repo: agent-acp, path: sdks/go }
      agent-acp.local/transport: { repo: agent-acp-transport, path: . }
```

- `use` lists module directories in this repository.
- The `go` line is the highest `go` directive among the used modules.
- Each sibling becomes `replace <module> => <absolute path>`. The path is, in order:
  1. the sibling's worktree for the same branch, `<root>/<sibling repo>/<branch>`
  2. the sibling's worktree for the same issue, found by its `.agentflow/worktree.yml`
  3. the sibling's primary checkout: `worktree.checkouts.<repo>` in `~/.agentflow/config.yml`,
     default `~/GitHub/<repo>`
- `go.work` and `go.work.sum` are added to `.git/info/exclude`. The file is shared by the
  primary checkout and all its worktrees.

Run `agentflow worktree go-work` in a worktree to regenerate it, for example after creating
the sibling's worktree.

```yaml
# ~/.agentflow/config.yml
worktree:
  checkouts:
    agent-acp: ~/src/agent-acp
```

`worktree.checkouts` also takes `owner/name` keys. `agentflow delegate` looks further,
through `worktree.checkout_patterns` (default `~/GitHub/{name}`; add
`~/GitHub/{owner}/{name}` for an owner-nested layout) and then by `origin`; see
[repo-boundary.md](repo-boundary.md#delegating-to-another-repository). The `go.work`
sibling lookup above uses `worktree.checkouts` and the default only.

## finish

`agentflow finish [BRANCH] [--dry-run] [--yes]` resolves the worktree from the current
directory, or from the branch name. It refuses when:

- the worktree has uncommitted changes
- the branch has commits that are on no `origin` branch and not part of the merged PR head
- the branch is protected or is the default branch
- the PR is not merged, or GitHub reports a merged PR without its head commit
- the local or remote branch has commits that are not in the merged work, such as follow-up
  work pushed after the merge, or pushed from another machine

The PR counts as merged when `gh pr view <branch> --json state,mergedAt,baseRefName,headRefOid`
says so. Both the local branch and `origin/<branch>` must then be the PR's head commit or
behind it. Without a PR, or when `gh` fails, the local branch must have advanced past its
starting commit and be an ancestor of `origin/<default>` after a fetch, and so must
`origin/<branch>`.

Then it runs `git worktree remove`, deletes the local branch, runs `git worktree prune`,
deletes the remote branch if it still exists, and prints the primary checkout path. Running
it again reports `already_finished`. The confirmation flow is the same as other agentflow
writes (`finish` action, remote class).

Finish deletes each branch only while it is still at the commit it checked. When the local
branch has moved, it stops before removing the worktree. It deletes the local branch with
`git branch -D`, which refuses a branch that another worktree uses, also while that worktree
rebases or bisects. It deletes the remote branch with
`git push --force-with-lease=refs/heads/<branch>:<checked commit> origin :refs/heads/<branch>`,
so a push made after the check, or since the last fetch when `origin` could not be read, makes
the delete fail and the branch stays. Run `finish` again to check the new commits.

## sweep

`agentflow sweep [--all-repos] [--dry-run] [--stale-days N] [--json] [--yes]` inspects every
linked worktree of the repository, including Claude Code's `<repo>/.claude/worktrees/`.
`--all-repos` also reports every repository with a worktree under `<root>` and every entry in
`worktree.checkouts`, but finishes only this repository's worktrees: a session changes only
its own repository ([repo-boundary.md](repo-boundary.md)). Merged worktrees elsewhere show as
`other_repo`, with the `agentflow delegate` command that finishes them from a session there.

| State | Meaning | Sweep does |
| --- | --- | --- |
| `would_finish` / `finished` | merged; finish's checks pass | finishes it (not with `--dry-run`) |
| `dirty` | uncommitted changes | reports |
| `unpushed` | commits on no `origin` branch | reports |
| `stale` | no commits for more than N days (default 7) | reports |
| `orphaned` | the directory is gone | reports; `git worktree prune` clears the entry |
| `other_repo` | merged, in another repository (`--all-repos`) | reports; finish it from a session there |
| `detached`, `protected`, `active` | nothing to do | reports |

Sweep uses finish's checks. A merged worktree whose branch holds later commits stays
`active`, and its detail names the branch that holds them.

It then runs `git worktree prune` and `git remote set-head origin -a`. Sweep never deletes a
worktree that is not merged.

The Claude Code session-start hook runs an offline `sweep --dry-run` (no fetch, no `gh`, at
most 3 seconds) and adds a one-line summary when something needs attention. When the session
starts in a primary checkout, it also tells the agent to start a worktree before changing
anything.

## promote

`agentflow promote [--from develop] [--to main] [--dry-run] [--yes]` opens the release PR
from the integration branch into `main`. The body asks for a merge commit, not a squash. If
an open promotion PR exists, it returns that one.

Use `--dry-run` from any environment to preview the PR or see the existing PR URL.
The preview performs a GitHub PR lookup without creating a PR or asking for confirmation.

Run the command without `--dry-run` from a standalone terminal to open the PR. Even a
command typed by hand can be refused in an integrated terminal if it inherits an agent
marker. Agentflow checks `CLAUDECODE`, `CLAUDE_CODE_SESSION_ID`,
`AGENTFLOW_CODEX_HOST_ACTIVE`, `AGENTFLOW_ACP_SESSION`, and any `CODEX_*` variable other
than `CODEX_HOME`.

### Agent-requested promotion PRs

The repository policy `allow_agent_promotion` is off by default. An owner can enable
it in `.agentflow/config.yml` in both the checkout and the release branch:

```yaml
policy:
  allow_agent_promotion: true
```

This supports same-repository promotions into `main` or `master` on GitHub.com.
Both branches must be protected in the checkout and remote policy. A `suggest`
ceiling prevents the request. The owner installs the
[Agentflow promotion workflow](../.github/workflows/agentflow-promotion.yml) on the
release branch and the repository's default branch before enabling the feature.

- Create the `agentflow-promotion` GitHub Actions environment. Require designated
  human reviewers, enable **Prevent self-review**, disable administrator bypass,
  and allow only the exact release branch names as branch deployment policies.
- Keep the owner sign-in outside the agent's execution environment. An agent with
  access to the owner's GitHub credentials can open a release PR directly, change
  repository protections, or merge as the owner. Use a separate,
  repository-scoped GitHub App identity for agent requests with Actions write and
  Contents read. Keep its permissions limited to the repositories and workflows
  whose agent dispatch has been reviewed. Set the repository variable
  `AGENTFLOW_PROMOTION_REQUESTER_ID` to the GitHub actor ID of that identity.
- Store the PR creation credential only as the environment secret
  `AGENTFLOW_PROMOTION_TOKEN`. It needs Pull requests write and Contents read.
  Protect the release branch and release tags on GitHub with no agent bypass. Only
  the developer merges the PR. If a release workflow needs to write version tags
  or a release metadata commit, give that specific trusted publisher the necessary
  access after a human merge.
- Ensure every other workflow the agent can dispatch is safe for that identity.
  Preserve the approved release branch and workflow definitions through GitHub
  rules, including during the first promotion.

The agent runs `agentflow promote --from develop --to main` and gives the developer
the returned GitHub Actions URL. The developer reviews the repository, both commits
and their comparison in the run before approving the protected environment. The job
opens the PR using the environment credential after approval and rechecks both
branches. If either branch moves before creation, request a new approval. If the
creation response returns a different revision, the job attempts to close the PR and
fails. The developer reviews the resulting PR and merges it with a merge commit.

If the exact release commit has no repository configuration, the workflow treats
the request as a first promotion and also checks the remote integration commit opts
in. The developer sees that status in the run summary. The workflow and protected
environment still have to exist before any agent request.

## Enforcement with local hooks

Private repositories on GitHub Free have no branch rulesets, so `agentflow init` installs
local hooks next to `commit-msg` and sets `core.hooksPath=.githooks`:

- `pre-push` blocks pushes to `policy.protected_branches`. It uses the installed agentflow
  (`agentflow hook pre-push`), or reads `.agentflow/config.yml` itself.
  `AGENTFLOW_ALLOW_PROMOTE=1` allows a push to `main` or `master` only.
- `pre-commit` refuses commits in the primary checkout and tells you to run
  `agentflow start <issue> --worktree`. `AGENTFLOW_ALLOW_PRIMARY=1` bypasses it, for example to
  commit the files `agentflow init` wrote. A repository with no commits is allowed.
  It also allows a merge commit, so a coordinator can integrate branches in the primary
  checkout, when all of these hold (see below).

### Integration merges in the primary checkout

The supported way to merge a task PR is `gh pr merge` under `policy.coordinator_merge`
(below). A coordinator that integrates branches locally instead does it in the primary
checkout:

```bash
git switch develop
git merge --no-ff feat/x
```

A merge without conflicts makes its commit without the `pre-commit` hook. A merge that
stops on a conflict, or `git merge --no-commit`, finishes with `git commit`, and
`pre-commit` allows that commit when:

- a merge is in progress (`MERGE_HEAD` exists);
- the branch is not `main` or `master` (for example `develop` or `release/2.0`);
- `.agentflow/config.yml` sets `policy.coordinator_merge: true`.

Every other commit in the primary checkout stays refused. Pushing the result to a protected
branch stays refused for agents (`pre-push` and the never-list); a person pushes it.

The Claude Code PreToolUse hook keeps the never-list. It treats every spelling of a merge as a
merge: `gh pr merge` with quoted words, `gh -R OWNER/NAME pr merge`, `gh pr -R OWNER/NAME merge`,
zsh's `=gh`, a program named through a variable or substitution (`$GH`, `$(which gh)`), a
merge inside `bash -c`, `$(...)`, `<(...)` or `>(...)`, a write to the `gh api`
`pulls/N/merge` endpoint, and a `mergePullRequest`, `enablePullRequestAutoMerge` or
`enqueuePullRequest` mutation. A GET of `pulls/N/merge`, which only asks whether the PR is merged, stays allowed.

With `policy.coordinator_merge: true` it allows a merge when the PR's base, read with
`gh pr view`, is not `main` or `master`. It looks the PR up in the repository the command
names with a PR URL, `-R`/`--repo` or `GH_REPO`, and in the folder the command runs in. It
allows only one plain command, for example:

```bash
gh pr merge 12 --squash --repo OWNER/NAME
```

It refuses the merge as a human decision when the command:

- holds `;`, `&`, `|`, `$`, a backquote, a second line outside quotes, a carriage return,
  a redirection, or a `<(...)` or `>(...)` substitution. A line break inside a quoted
  `--body` is allowed.
- is not `gh pr merge` itself, such as `gh -R OWNER/NAME pr merge`, `gh api` or a wrapper
  like `env` or `sudo`; only `GH_REPO=OWNER/NAME` may come before `gh`
- uses a flag `gh pr merge` does not have, or groups short flags (`-sR OWNER/NAME`)
- names more than one PR, or two different repositories, including a PR URL of another
  repository than `-R` or `GH_REPO`

It does not see a merge through a `gh` alias, a script, a GraphQL query read from a file
(`-F query=@file`), or another HTTP client such as `curl`.

The never-list does not hold `agentflow plugin add`, `remove` or `approve`: an agent
session may run them. See [Agent sessions can add, remove and approve
plugins](plugins.md#agent-sessions-can-add-remove-and-approve-plugins).
`--convention-only` skips most of the never-list and checks messages and titles. The
person-only commands (`agentflow ai respond --allow`, `ai discard`, `ai compare test` and
the console's sign-in commands) and the [repository boundary](repo-boundary.md) still
apply in that mode.
