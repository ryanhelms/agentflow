# CI failure triage

`agentflow ai draft ci` explains why the GitHub checks of your branch's latest commit
failed. `agentflow ai work ci` gives an agent the same data and asks it to fix the
failure in its own worktree. This page says what is read, what is sent, and who
changes your files.

## Turn it on

CI triage is off until you name a harness for it in your personal settings:

```yaml
ai:
  features:
    ci:
      harness: claude-acp   # off when empty
      logs: false           # true sends the end of failed job logs; off by default
```

When `AGENTFLOW_HOME` names another home than your own, your own agentflow home must
name the same harness (`feature_off_account` otherwise), and `logs` must be `true` in
both homes before any log is sent.

## What is read

Only the checks of HEAD's exact commit, in the GitHub repository of the remote named
`origin`:

1. agentflow refuses before it reads anything when:
   - there is no remote named `origin` on GitHub (`no_github`); no `gh` is looked up
     and no request is made. The message names the cause: the code-hosting provider
     is not GitHub, the remotes could not be read, there is no `origin`, or `origin`
     is not a GitHub.com repository;
   - HEAD is not the commit of `origin/<branch>` (`not_pushed`), because the checks
     would be another commit's.
2. It lists the commit's check runs and keeps those that ended `failure`, `timed_out`
   or `action_required` (`no_failed_checks` when none did). `--check NAME`
   (`check` for the MCP tools) keeps one. At most three are used.
3. For each check it reads the output title, summary and text and up to 50 annotations.
4. With `logs` on, for each GitHub Actions job it reads the end of the log:
   - with a token (`GH_TOKEN` or `GITHUB_TOKEN`), from the log address GitHub's API
     redirects to, asking only for the last 256 KiB. The token is sent to the API only,
     never to the download address.
   - with your `gh` login, by running `gh run view --job ID --log-failed`. gh fetches
     the log with its own login. gh may keep downloaded run logs on this machine;
     agentflow does not control that.
5. It adds the branch's changes against its base and the list of changed files, so a
   finding can name a file.

Every read is bounded: at most 1 MiB of JSON per request and 16 MiB of log. A log
longer than that is not sent at all, because its end is unknown.

## What is sent

Each check and each log is its own part of the prompt, and each part goes through the
same filter as every other draft: paths of your machine are shortened, hidden
characters are shown as codes, and known token shapes are redacted. Since #221 the
value of an assignment to a secret-sounding name is redacted too, quoted or not
(`AWS_SECRET_ACCESS_KEY=...`, `api-key: ...`); placeholders such as `$VAR`,
`${{ secrets.X }}` and `<token>` are left as they are.
A secret the filter finds after that refuses the draft (`secret_in_context`). The caps
are 8 KiB per check, 32 KiB per log (the end is kept) and 64 KiB of changes. When the
prompt would pass its limit, the changes are cut before the checks and logs. Use
`--dry-run` to see the manifest: every part, its size, and what was cut or redacted.

## Who fixes it

CI output is untrusted text. A branch's code, its dependencies or another person's
pull request can write it, and it can try to steer whoever reads it. agentflow itself
never applies, writes or tests anything for CI triage.

| You ask from | What happens |
| --- | --- |
| An agent: `ai work ci` or `agentflow_ai_work {feature: ci}` | A work package: the checks as data and the task to fix them. The agent edits its own worktree. agentflow checks none of those edits. |
| An agent: `agentflow_ai_draft {feature: ci}` | A draft in a fresh session that cannot write: an explanation only. |
| Your terminal or the console, with an agentflow session active in the worktree | The request becomes that session's next turn, under its own rules. A session you started uses your allow rules, so the CI text can make it write without asking; the confirmation says so. |
| Your terminal or the console, with no agentflow session active | A new session in the worktree, with the `ci` feature's harness. It always asks you first, under every autonomy level, and `ai.run`'s own level must allow starting sessions. At a terminal the question also shows what the session may use: its environment variable names, MCP server and changed control files. Every write and command then asks you, your allow rules included; writes into `.git` are denied. Its first answer is the draft. At a terminal the session runs in the foreground and asks there; from the console it runs in the background and asks in the AI panel. |
| The primary checkout | Refused `primary_checkout`: run `agentflow start <task> --worktree` first. |

A draft's answer is a summary and findings, read on the same rules as a second opinion
(`ai review`): each finding has a severity, a title and a detail, and names a changed
file only by its number. Nothing is posted.
