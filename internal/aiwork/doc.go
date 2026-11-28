// Package aiwork delivers AI work to the session doing the work in a
// worktree (ADR "Phase 10A" in
// docs/knowledge/engineering/decisions/event-driven-platform.md).
//
//   - Decide is a Content-Based Router that picks a Strategy (a Target):
//     the calling agent (Caller, a Package in the reply), a follow-up turn
//     on the active agentflow session (Session), a new agentflow session
//     that asks before each write (New), a fresh draft session (Draft), or
//     the feature's own sessions (Own). It routes on the kind of request
//     (KindOf, a fixed table), who asks and the Place only. It never reads
//     the request's text, the diff, CI output, review comments or task
//     text, and it never starts or queues anything.
//   - Nothing AI runs in the primary checkout (owner answer 9, R31): every
//     route there other than a read of past sessions is refused
//     primary_checkout.
//   - A Package holds exactly what a draft would send, after ai.Filter and
//     the secret refusal, for the calling agent to do itself. agentflow's
//     permission chain, ceiling and asks do not apply in that agent's own
//     session (owner decision 2): every data block in it is untrusted.
package aiwork
