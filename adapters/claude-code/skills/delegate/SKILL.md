---
name: delegate
description: Hand a task to an agent session in another repository instead of changing it from here
argument-hint: "--repo NAME [--harness ID] <task>"
---
Hand work in another repository to a session there. This session never changes another
repository itself.

1. Take the repository and the task from "$ARGUMENTS". If either is missing, ask me.
2. Call `agentflow_delegate` with `repo`, `task` and `dry_run: true`. Show me where it
   would go: a running session's tmux pane, a new session, or `native`.
3. On yes, call it again without `dry_run`. If it returns needs_confirmation, show the
   summary and wait.
4. For `status: native`, use your own session tools: send the returned `message` to a
   session whose folder is the returned `checkout` (or one of its worktrees), or start a
   new session there with it.
5. Report where the task went and how to follow it up.

## Over ACP, with a harness

When I name a harness (an ID from `agentflow_ai_harnesses`), pass it as `harness`.
agentflow then starts an AI session of that harness in a new worktree of the other
repository, on a new `delegate/<id>` branch from its default branch. This needs:

- the repository listed in my `worktree.checkouts`. Otherwise it is refused
  `target_not_listed`: tell me to add it in Settings. Do not add it yourself.
- `agent_start` on, when you ask. It always returns `needs_confirmation`: show me the
  whole summary (the worktree, the branch, the start commit and its date, the git
  command and what it writes, the harness and the prompt) and apply the token only
  after I say yes. `agent` and `start` do not go with `harness` (`usage`).

If no checkout is found, the error names the folders it tried and the
`worktree.checkouts` line (or `worktree.checkout_patterns`) to add: show it to me.

Any other refusal: report its code and fix and stop. Never change a setting to get
around one. Follow the session from here with `agentflow_ai_status`; only I answer
its requests, in the other repository. The worktree stays until I run
`agentflow ai discard <id>` myself; never run that, nor tell me to remove it with git.

From the CLI: `agentflow delegate --repo NAME [--harness ID] [--agent claude|codex] [--start] [--dry-run] TASK`.
