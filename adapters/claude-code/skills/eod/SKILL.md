---
name: eod
description: Post end-of-day progress comments on my tasks
argument-hint: "[KEY=NOTE ...]"
---
Use the notes in "$ARGUMENTS", or draft a one-line note per task from agentflow_standup and
show them to me first. Call agentflow_eod_post with a map of task key to note. On
needs_confirmation, show the summary and wait for my yes.

To draft the notes from today's commits in this repository, call `agentflow_ai_work` with
`feature: eod` and write them yourself, or, when the user asks for their harness to write
them, `agentflow_ai_draft` with `feature: eod` (the ai skill's AI drafts). The draft's
candidate is the input of `agentflow_eod_post`; posting it is your own call, after the user
has seen the notes. It is refused `eod_unsupported` unless the task provider is Jira.

CLI equivalents: `agentflow ai draft eod [--since 24h]` and
`agentflow eod post KEY=NOTE [KEY=NOTE...]`. The `agentflow` command is on your Bash PATH.
