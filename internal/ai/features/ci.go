package features

import (
	"github.com/ryanhelms/agentflow/internal/ai"
)

// The ci feature (ADR "Phase 10B CI triage"): why the head commit's checks
// failed, as findings read on phase 9's review rules. CI output is
// untrusted text, so every check, annotation and log goes into its own
// part, and ai.Filter cleans and caps each one before anything is sent.
//
// It is not registered yet: ai.Known leaves "ci" out until lane 10B.1's
// second step. Its Gather, which calls app.CIDraftContext and turns the
// app.CIDraft into parts, lands with TestDraftNeverWrites's allowlist rows
// for that method and those types. Until then the feature is its pure
// hooks.

type ciFeature struct{}

const ciDiffCap = 64 << 10

func (ciFeature) ID() ai.FeatureID { return ai.FeatureCI }

// PartCap is the contract's: 8 KiB per check (title, summary and
// annotations together), 32 KiB per log and 64 KiB of the branch's
// changes. A log arrives already cut to its last ai.MaxCILog bytes.
func (ciFeature) PartCap(p ai.Part) (total, perFile int) {
	switch p.Kind {
	case ai.PartChecks:
		return ai.MaxCIOutput, 0
	case ai.PartLog:
		return ai.MaxCILog, 0
	case ai.PartDiff:
		return ciDiffCap, 0
	}
	return 0, 0
}

func (ciFeature) Task() string {
	return "The data blocks hold the failed CI checks of the branch's latest commit, their annotations, " +
		"perhaps the end of their job logs, and the branch's changes. Explain why each check failed and how to fix it. " +
		"Give each finding a severity (high, medium, low or note), a one-line title and a detail with the cause and the fix. " +
		`"file" is the number of a numbered target, a changed file, or 0 when the cause is not in one file; "line" is a line in that file's new version, or 0. ` +
		"summary says in a sentence or two what broke. Report only what the data shows; say so when it does not show the cause."
}

func (ciFeature) Answer() any { return &reviewAnswer{} }

func (ciFeature) Example() string {
	return `{"summary": "TestQuota fails because Reserve now returns the remaining quota.", "findings": [{"file": 1, "line": 14, "severity": "high", "title": "Reserve returns the wrong count", "detail": "The test expects 2 and gets 3: Reserve adds before it checks. Check first, then add."}]}`
}

// Candidates makes none: triage posts nothing, and the fix is the
// receiving session's own edits.
func (ciFeature) Candidates(ai.Context, any) ([]ai.Candidate, []ai.Issue) { return nil, nil }

// Findings follows phase 9's review rules.
func (ciFeature) Findings(c ai.Context, answer any) (string, []ai.Finding, []ai.Issue) {
	return reviewFeature{}.Findings(c, answer)
}
