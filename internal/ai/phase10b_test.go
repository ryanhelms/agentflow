package ai_test

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/ryanhelms/agentflow/internal/acp/acptest"
	"github.com/ryanhelms/agentflow/internal/ai"
	"github.com/ryanhelms/agentflow/internal/config"
)

// The phase 10B inputs belong to their own features.
func TestSinceAndCheckInputs(t *testing.T) {
	long := strings.Repeat("c", 257)
	for _, c := range []struct {
		name string
		req  ai.Request
		ok   bool
	}{
		{"standup since", ai.Request{Feature: ai.FeatureStandup, Since: time.Hour}, true},
		{"eod since", ai.Request{Feature: ai.FeatureEOD, Since: 48 * time.Hour}, true},
		{"commit since", ai.Request{Feature: ai.FeatureCommit, Since: time.Hour}, false},
		{"ci since", ai.Request{Feature: ai.FeatureCI, Since: time.Hour}, false},
		{"since in the future", ai.Request{Feature: ai.FeatureStandup, Since: -time.Hour}, false},
		{"ci check", ai.Request{Feature: ai.FeatureCI, Check: "test (ubuntu-latest)"}, true},
		{"standup check", ai.Request{Feature: ai.FeatureStandup, Check: "test"}, false},
		{"a check name past the limit", ai.Request{Feature: ai.FeatureCI, Check: long}, false},
		{"standup with a thread", ai.Request{Feature: ai.FeatureStandup, Thread: "PRRT_1"}, false},
	} {
		err := ai.ValidateRequest(c.req)
		if (err == nil) != c.ok {
			t.Errorf("%s: %v", c.name, err)
		}
		if err != nil && code(t, err) != ai.CodeUsage {
			t.Errorf("%s: %v, want usage", c.name, err)
		}
	}
}

// ci is a known ID that its lane has not registered: every way in refuses it
// as not in this build, and nothing lists it (ADR "Phase 10B amendments from
// the lanes", row 9).
func TestCIKnownButNotInThisBuild(t *testing.T) {
	r := newRig(t, acptest.Draft(), config.UserAIFeatures{})
	if want := []ai.FeatureID{"commit", "pr", "ticket", "ac", "reply", "standup", "eod"}; !slices.Equal(ai.IDs(), want) {
		t.Errorf("IDs = %v", ai.IDs())
	}
	if !ai.Known(ai.FeatureCI) {
		t.Fatal("ci is not a known feature ID")
	}
	req := ai.Request{Feature: ai.FeatureCI}
	_, prepare := ai.Prepare(person(), r.a, r.o, req)
	_, work := ai.PrepareWork(person(), r.a, req)
	_, turn := ai.PrepareTurn(person(), r.a, r.o, req)
	for name, err := range map[string]error{"draft": prepare, "work": work, "turn": turn, "check": ai.Check(person(), r.a, req)} {
		if err == nil || code(t, err) != ai.CodeUnknownFeature || !strings.Contains(err.Error(), "CI failure triage drafts are not in this build") {
			t.Errorf("%s: %v", name, err)
		}
	}
}
