package ai

import (
	"strings"
	"testing"

	"github.com/ryanhelms/agentflow/internal/aisession"
)

// The last check reads JSON string by string: an assignment whose quotes
// JSON escapes is still found. A secret joined when the transcript stores
// the record is either redacted by Sanitize or found.
func TestLastCheckReadsStoredJSON(t *testing.T) {
	split := Record(Manifest{Targets: []Target{{ID: "pass\u200bword = \"abcdefghijklmnop\""}}})
	if stored := aisession.Sanitize(split, 0); strings.Contains(stored, "abcdefghijklmnop") && !secretInJSON(stored) {
		t.Error("a secret joined in the stored record passes")
	}
	if !secretInJSON(`{"fixed":{"note":"password = \"abcdefghijklmnop\""}}`) {
		t.Error("an assignment with escaped quotes passes")
	}
	if secretInJSON(Record(Manifest{Targets: []Target{{ID: ShownLine("pass\u200bword = \"abcdefghijklmnop\"", 1024)}}})) {
		t.Error("a shown ID is refused")
	}
}
