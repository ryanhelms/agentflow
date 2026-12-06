package bus

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestHarnessFixTypesRegistered(t *testing.T) {
	if len(harnessFixTypes) != 2 {
		t.Fatalf("harness fix types = %d, want 2", len(harnessFixTypes))
	}
	for _, info := range harnessFixTypes {
		got, ok := Lookup(info.Type)
		if !ok || got != info {
			t.Fatalf("%s: registered as %+v, %v", info.Type, got, ok)
		}
		if info.Global != GlobalOnly || info.Scope != ScopeRepo {
			t.Errorf("%s: %+v", info.Type, info)
		}
		if info.Transient != (info.Type == TypeHarnessFixOutput) {
			t.Errorf("%s: transient = %v", info.Type, info.Transient)
		}
		if Audited(info.Type) {
			t.Errorf("%s is audited by the tap", info.Type)
		}
	}
}

// Both types belong to GlobalRepo only: an install is the person's, not a
// repository's.
func TestHarnessFixEventScope(t *testing.T) {
	now := time.Date(2026, 12, 6, 9, 0, 0, 0, time.UTC)
	changed, _ := json.Marshal(HarnessFixChanged{Harness: "claude-acp", Status: HarnessFixRunning})
	output, _ := json.Marshal(HarnessFixOutput{Harness: "claude-acp", Lines: 3})
	for _, c := range []struct {
		e  Event
		ok bool
	}{
		{Event{Type: TypeHarnessFixChanged, Repo: GlobalRepo, Payload: changed}, true},
		{Event{Type: TypeHarnessFixChanged, Repo: RepoID("0123456789abcdef"), Payload: changed}, false},
		{Event{Type: TypeHarnessFixOutput, Repo: GlobalRepo, Payload: output}, true},
		{Event{Type: TypeHarnessFixOutput, Repo: RepoID("0123456789abcdef"), Payload: output}, false},
	} {
		c.e.Source = "daemon"
		if err := c.e.Normalize(now).Validate(); c.ok != (err == nil) {
			t.Errorf("%s repo %q: err = %v", c.e.Type, c.e.Repo, err)
		}
	}
}

// The payloads carry an ID, a status, a code and a count: never a command,
// a path or output text.
func TestHarnessFixPayloadFields(t *testing.T) {
	allowed := map[string]bool{"harness": true, "status": true, "code": true, "lines": true}
	for _, v := range []any{HarnessFixChanged{}, HarnessFixOutput{}} {
		rt := reflect.TypeOf(v)
		for i := range rt.NumField() {
			f := rt.Field(i)
			name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
			if !allowed[name] {
				t.Errorf("%s.%s: %q is not an ID, status, code or count", rt.Name(), f.Name, name)
			}
			if k := f.Type.Kind(); k != reflect.String && k != reflect.Int {
				t.Errorf("%s.%s: unexpected type %s", rt.Name(), f.Name, f.Type)
			}
		}
	}
}
