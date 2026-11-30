---
name: promote
description: Preview the release PR or request it with developer approval
---
Use `agentflow promote --dry-run` to preview the release PR from the integration branch
into the release branch. By default, the developer opens it from a standalone terminal.

When the repository enables `policy.allow_agent_promotion`, run `agentflow promote` to
request the release PR. Show the developer the exact summary and the returned
`--approve OP_ID` command. Wait for the developer to approve it in their own terminal.
Then repeat the original command with `--confirm-token OP_ID`. If the request changes
or expires, request a fresh approval.

The developer merges the release PR with a merge commit.
