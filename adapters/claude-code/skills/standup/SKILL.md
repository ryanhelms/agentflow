---
name: standup
description: Draft my standup from commits, PRs, reviews and Jira changes
argument-hint: "[--post]"
---
Call agentflow_standup and draft my standup as Yesterday / Today / Blockers, grouped by ticket.
If "$ARGUMENTS" includes --post, offer to post end-of-day progress comments to each ticket
(this needs confirmation).

`agentflow_standup` covers every repository and project. For this repository only, call
`agentflow_ai_work` with `feature: standup` and write the summary yourself, or, when the
user asks for their harness to write it, `agentflow_ai_draft` with `feature: standup`
(the ai skill's AI drafts). Its result is text; nothing is posted.

CLI equivalents: `agentflow standup [--since 24h]`, `agentflow ai work standup` and
`agentflow ai draft standup [--since 24h]`.
