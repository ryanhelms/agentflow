package webui

import (
	"encoding/json"
	"testing"
)

// Phase 10B (ADR "Phase 10B AI projection additions"): the stream sends
// history and usage rows as lists, empty rather than null.
func TestAIStateHistoryAndUsageListsAreNeverNull(t *testing.T) {
	raw, err := json.Marshal(aiStateOf(AIOptions{}, "repo", t.TempDir()))
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		History json.RawMessage `json:"history"`
		Usage   struct {
			Rows json.RawMessage `json:"rows"`
		} `json:"usage"`
	}
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	if string(got.History) != "[]" || string(got.Usage.Rows) != "[]" {
		t.Fatalf("history = %s, usage.rows = %s, want [] and []", got.History, got.Usage.Rows)
	}
}
