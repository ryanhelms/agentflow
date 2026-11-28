package webui

import (
	"encoding/json"
	"strings"
	"testing"
)

// With no store, and before lane 9.1 fills them, the phase 9 lists are
// empty arrays, never null: the page always gets the same shape.
func TestAIStatePhase9ListsAreEmptyArrays(t *testing.T) {
	b, err := json.Marshal(aiStateOf(AIOptions{}, "0123456789abcdef", t.TempDir()))
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`"delegations":[]`, `"compares":[]`} {
		if !strings.Contains(string(b), want) {
			t.Errorf("state %s has no %s", b, want)
		}
	}
}
