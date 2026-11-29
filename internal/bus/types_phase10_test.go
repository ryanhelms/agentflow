package bus

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestPhase10TypesRegistered(t *testing.T) {
	if len(phase10Types) != 1 {
		t.Fatalf("phase 10 types = %d, want 1", len(phase10Types))
	}
	for _, info := range phase10Types {
		got, ok := Lookup(info.Type)
		if !ok || got != info {
			t.Fatalf("%s: registered as %+v, %v", info.Type, got, ok)
		}
		if info.Phase != 10 || info.Global != GlobalNever || info.Transient || info.Scope != ScopeWorktree {
			t.Errorf("%s: %+v", info.Type, info)
		}
		if Audited(info.Type) {
			t.Errorf("%s is audited by the tap", info.Type)
		}
	}
}

func TestPhase10EventScope(t *testing.T) {
	now := time.Date(2026, 11, 28, 9, 0, 0, 0, time.UTC)
	repo := RepoID("0123456789abcdef")
	turn, _ := json.Marshal(AISessionTurn{Session: "ais_0123456789abcdef", Turn: 2, State: TurnQueued, By: "person"})
	for _, c := range []struct {
		e  Event
		ok bool
	}{
		{Event{Type: TypeAISessionTurn, Repo: repo, Worktree: "wt", Payload: turn}, true},
		{Event{Type: TypeAISessionTurn, Repo: repo, Payload: turn}, false},
		{Event{Type: TypeAISessionTurn, Repo: GlobalRepo, Payload: turn}, false},
	} {
		c.e.Source = "cli"
		if err := c.e.Normalize(now).Validate(); c.ok != (err == nil) {
			t.Errorf("%s repo %q worktree %q: err = %v", c.e.Type, c.e.Repo, c.e.Worktree, err)
		}
	}
}

// The payload carries IDs, codes and counts only.
func TestPhase10PayloadFields(t *testing.T) {
	allowed := map[string]bool{"session": true, "turn": true, "state": true, "by": true, "feature": true, "code": true}
	rt := reflect.TypeOf(AISessionTurn{})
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
