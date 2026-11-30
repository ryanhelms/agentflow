package config

import (
	"strings"
	"testing"

	"gopkg.in/yaml.v3"
)

// ai.features.ci keeps the shape of the other features (harness), plus
// logs, which is off unless set to true.
func TestUserAICIShape(t *testing.T) {
	var f UserAIFeatures
	if err := yaml.Unmarshal([]byte("ci:\n  harness: reporter\n  logs: true\n"), &f); err != nil {
		t.Fatal(err)
	}
	if f.Harness(AIFeatureCI) != "reporter" || !f.CI.LogsOn() {
		t.Fatalf("ci = %+v", f.CI)
	}
	out, err := yaml.Marshal(f)
	if err != nil || strings.TrimSpace(string(out)) != "ci:\n    harness: reporter\n    logs: true" {
		t.Fatalf("yaml = %q %v", out, err)
	}
	var off UserAICI
	no := false
	if off.LogsOn() || (UserAICI{Logs: &no}).LogsOn() {
		t.Fatal("logs must be off unless set to true")
	}
}
