package ai

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/app"
)

// Work packages (ADR "Phase 10A work packages"): what a draft would send,
// handed to the calling agent instead of a harness. internal/aiwork builds
// the Package from a Prepared; this package never imports it.

// PrepareWork runs the checks of a draft that come before the harness
// (nested, the primary checkout, the inputs, the feature), then gathers,
// filters and builds exactly as Prepare does, with the same secret refusal
// and size cap. No harness is routed, no session is checked or started,
// and the feature needs no harness: the data goes only to the caller.
func PrepareWork(ctx context.Context, a *app.App, r Request) (Prepared, error) {
	f, err := precheck(ctx, a, r)
	if err != nil {
		return Prepared{}, err
	}
	if r.Feature == FeatureReview {
		return Prepared{}, refuse(CodeUsage, "A second opinion has no work package: it needs sessions of its own.",
			"Run agentflow ai review --with H (or agentflow_ai_review).")
	}
	req, _ := aisession.RequesterFrom(ctx)
	plan := aisession.Plan{Worktree: shownPath(a.Repo.Dir), Branch: a.Repo.Branch(ctx), StartedBy: req}
	return assemble(ctx, a, r, f, plan)
}

// Parts are the context parts as they passed Filter and the secret
// refusal, with their text.
func (p Prepared) Parts() []Part { return append([]Part(nil), p.parts...) }

// WorkTargets are the targets with their exact IDs, as the targets file
// keeps them: the criterion text or the thread ID the next call takes.
func (p Prepared) WorkTargets() []Target { return append([]Target(nil), p.exact...) }

// Task is the feature's constant instructions.
func (p Prepared) Task() string { return p.task }

// Example is one valid answer of the feature: the shape of the text to
// write.
func (p Prepared) Example() string { return p.example }

// Fixed is the candidate input fields the caller or configuration set, as
// JSON ("{}" when none).
func (p Prepared) Fixed() json.RawMessage {
	if len(p.fixed) == 0 {
		return json.RawMessage("{}")
	}
	return append(json.RawMessage(nil), p.fixed...)
}

// shownPath is p with the home folder written "~".
func shownPath(p string) string {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return p
	}
	if p == home {
		return "~"
	}
	if rel, ok := strings.CutPrefix(p, home+string(filepath.Separator)); ok {
		return "~" + string(filepath.Separator) + rel
	}
	return p
}
