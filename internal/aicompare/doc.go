// Package aicompare runs one prompt on two to four harnesses, each as an
// ordinary phase 7 session in its own new compare/<id>/<harness> worktree
// of the home repository, and gathers their diffs and, when a person asks
// for them, their test results (ADR
// docs/knowledge/engineering/decisions/event-driven-platform.md, section
// "Phase 9 compare").
//
// types.go is the contract. Changing an exported shape there needs an ADR
// amendment.
//
// Rules every function here keeps:
//
//   - agentflow writes only where it created the place to write: the new
//     worktrees and branches (through gitx.ApplySafeAdd), the compare record
//     and the run files under <home>/ai/compares/<id>/, all 0600 in 0700
//     folders.
//   - All runs start, or none does (aisession.Manager.StartGroup).
//   - Nothing removes a compare worktree but a person's agentflow ai
//     discard. A failed or cancelled compare keeps what it created.
//   - The test command comes only from the person's own settings, matching
//     the account layer, and runs only for a person at a terminal, without a
//     shell, through the never-list and boundary checks, with a timeout and
//     a process-group kill. An agent's compare never runs tests.
//   - Diffs, test output and agent text are untrusted: sanitized, capped
//     and stored 0600. Event payloads carry IDs, codes and counts only.
//
// Patterns: a compare is a Scatter-Gather (Start starts N sessions, the
// host's FinishCompare gathers each run's diff) with an Aggregator keyed by
// the compare ID (the record); all-or-nothing starts are a Transactional
// Client over one store lock (Store.CreateGroup); the record is a Claim
// Check for the kept worktrees.
//
// The package may import only internal/aisession, internal/gitx,
// internal/config, internal/bus, internal/boundary, internal/harness,
// internal/filelock and the standard library (TestAICompareImports). What
// it needs from the layers above comes in through Deps.
package aicompare
