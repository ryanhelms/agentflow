---
name: promote
description: Preview the release PR or request it with developer approval
---
Use `agentflow promote --dry-run` to preview the release PR from the integration branch
into the release branch. By default, the developer opens it from a standalone terminal.

When the repository enables `policy.allow_agent_promotion`, run `agentflow promote` to
request the release PR. Share the exact candidate and returned GitHub Actions URL with
the developer. Only they can approve the protected environment. GitHub opens the PR
after verifying the approved revisions. If the candidate changes or the review
expires, request a fresh approval.

The developer merges the release PR with a merge commit.
