package features

import (
	"encoding/json"
	"testing"

	"github.com/ryanhelms/agentflow/internal/ai"
)

func ciTargets() ai.Context {
	return ai.Context{Targets: []ai.Target{{Index: 1, Kind: "file", ID: "api/quota.go", Label: "api/quota.go"}}}
}

// Findings follow phase 9's rules: an index out of range is dropped with
// an issue, file 0 is the change as a whole. Triage makes no candidate.
func TestCIFindings(t *testing.T) {
	c := ciTargets()
	f := ciFeature{}
	ans := f.Answer()
	if err := json.Unmarshal([]byte(f.Example()), ans); err != nil {
		t.Fatal(err)
	}
	summary, findings, issues := f.Findings(c, ans)
	if summary == "" || len(findings) != 1 || findings[0].Target == nil || findings[0].Target.Label != "api/quota.go" || len(issues) != 0 {
		t.Fatalf("%q %+v %+v", summary, findings, issues)
	}
	ans = f.Answer()
	if err := json.Unmarshal([]byte(`{"summary":"s","findings":[{"file":0,"severity":"note","title":"flaky"},{"file":9,"severity":"high","title":"x"}]}`), ans); err != nil {
		t.Fatal(err)
	}
	_, findings, issues = f.Findings(c, ans)
	if len(findings) != 1 || findings[0].Target != nil || len(issues) != 1 || issues[0].Code != "unknown_target" {
		t.Fatalf("%+v %+v", findings, issues)
	}
	if cands, _ := f.Candidates(c, ans); cands != nil {
		t.Fatal("ci makes no candidate")
	}
	if f.ID() != ai.FeatureCI || f.Task() == "" {
		t.Fatal("wrong feature")
	}
}

func TestCIPartCaps(t *testing.T) {
	f := ciFeature{}
	for kind, want := range map[ai.PartKind]int{ai.PartChecks: ai.MaxCIOutput, ai.PartLog: ai.MaxCILog, ai.PartDiff: 64 << 10, ai.PartFiles: 0} {
		if got, per := f.PartCap(ai.Part{Kind: kind}); got != want || per != 0 {
			t.Errorf("%s: cap %d/%d, want %d", kind, got, per, want)
		}
	}
}
