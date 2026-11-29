package ai

import (
	"strings"
	"testing"
)

// secretLines reached the sent context before: the generic check wanted a
// quoted value, and a name like AWS_SECRET_ACCESS_KEY has no word break
// before SECRET.
var secretLines = [][2]string{
	{"AWS_SECRET_ACCESS_KEY=", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"},
	{"AWS_SECRET_ACCESS_KEY=", "Zx9Zx9Zx9Zx9Zx9Zx9Zx9Zx9Zx9Zx9Zx9Zx9Zx9Zx9"},
	{"export API_TOKEN=", "q8Hd2kLm9Pz4Rt7Vx1Bn6Cy3Fw5Gj0Ks8Ua2Ie4O"},
	{"password: ", "hunter2hunter2hunter2"},
}

// TestUnquotedSecretsNeverSent: in every kind of part, an unquoted secret
// assignment is redacted by Filter, so neither the parts nor the built
// prompt carry its value, and the draft is not refused.
func TestUnquotedSecretsNeverSent(t *testing.T) {
	kinds := []PartKind{PartDiff, PartDiffStat, PartFiles, PartCommits, PartRules, PartTask, PartCriteria,
		PartTemplate, PartThread, PartText, PartHint, PartPRs, PartChecks, PartLog}
	for _, line := range secretLines {
		name, value := line[0], line[1]
		for _, kind := range kinds {
			text := "line before\n" + name + value + "\n"
			if kind == PartDiff {
				text = "diff --git a/ci.env b/ci.env\n--- a/ci.env\n+++ b/ci.env\n@@ -0,0 +1 @@\n+" + name + value + "\n"
			}
			parts, err := Filter([]Part{{Kind: kind, Label: "part", Source: "test", Text: text}}, FilterOptions{Root: "/nowhere"})
			if err != nil {
				t.Fatalf("%s %q: %v", kind, name, err)
			}
			built := PromptBuilder{Feature: FeatureCommit, Task: "Task.", Example: "{}", Parts: parts}.Build()
			if strings.Contains(parts[0].Text, value) || strings.Contains(built.Prompt, value) || parts[0].Redacted == 0 {
				t.Errorf("%s %q: sent %q (redacted %d)", kind, name, parts[0].Text, parts[0].Redacted)
			}
			if SecretText(built.Prompt) {
				t.Errorf("%s %q: the redacted prompt still fails the last check", kind, name)
			}
		}
	}
}
