package bus

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestPhase9TypesRegistered(t *testing.T) {
	if len(phase9Types) != 2 {
		t.Fatalf("phase 9 types = %d, want 2", len(phase9Types))
	}
	want := map[Type]Scope{TypeAIDelegateChanged: ScopeRepo, TypeAICompareChanged: ScopeWorktree}
	for _, info := range phase9Types {
		got, ok := Lookup(info.Type)
		if !ok || got != info {
			t.Fatalf("%s: registered as %+v, %v", info.Type, got, ok)
		}
		if info.Phase != 9 || info.Global != GlobalNever || info.Transient || info.Scope != want[info.Type] {
			t.Errorf("%s: %+v", info.Type, info)
		}
		if Audited(info.Type) {
			t.Errorf("%s is audited by the tap", info.Type)
		}
	}
}

func TestPhase9EventScope(t *testing.T) {
	now := time.Date(2026, 11, 28, 9, 0, 0, 0, time.UTC)
	repo := RepoID("0123456789abcdef")
	delegate, _ := json.Marshal(AIDelegateChanged{Delegation: "aid_0123456789abcdef", State: "creating"})
	compare, _ := json.Marshal(AICompareChanged{Compare: "aic_0123456789abcdef", State: "running", Runs: 2})
	for _, c := range []struct {
		e  Event
		ok bool
	}{
		{Event{Type: TypeAIDelegateChanged, Repo: repo, Payload: delegate}, true},
		{Event{Type: TypeAIDelegateChanged, Repo: repo, Worktree: "wt", Payload: delegate}, false},
		{Event{Type: TypeAIDelegateChanged, Repo: GlobalRepo, Payload: delegate}, false},
		{Event{Type: TypeAICompareChanged, Repo: repo, Worktree: "wt", Payload: compare}, true},
		{Event{Type: TypeAICompareChanged, Repo: repo, Payload: compare}, false},
		{Event{Type: TypeAICompareChanged, Repo: GlobalRepo, Payload: compare}, false},
	} {
		c.e.Source = "cli"
		if err := c.e.Normalize(now).Validate(); c.ok != (err == nil) {
			t.Errorf("%s repo %q worktree %q: err = %v", c.e.Type, c.e.Repo, c.e.Worktree, err)
		}
	}
}

// The payloads carry IDs, codes and counts only.
func TestPhase9PayloadFields(t *testing.T) {
	allowed := map[string]bool{"delegation": true, "compare": true, "session": true, "state": true, "code": true,
		"runs": true, "ended": true, "passed": true, "failed": true}
	for _, v := range []any{AIDelegateChanged{}, AICompareChanged{}} {
		rt := reflect.TypeOf(v)
		for i := range rt.NumField() {
			f := rt.Field(i)
			name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
			if !allowed[name] {
				t.Errorf("%s.%s: %q is not an ID, code or count", rt.Name(), f.Name, name)
			}
			if k := f.Type.Kind(); k != reflect.String && k != reflect.Int {
				t.Errorf("%s.%s: unexpected type %s", rt.Name(), f.Name, f.Type)
			}
		}
	}
}
