package webui

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	"github.com/ryanhelms/agentflow/internal/aisession"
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

// TestAIStateDelegationsAndCompareRuns: the home repository lists only its
// own delegations, each with its session's state and asks once started;
// a compare run is never listed among the sessions.
func TestAIStateDelegationsAndCompareRuns(t *testing.T) {
	home := t.TempDir()
	st, err := aisession.OpenStore(home)
	if err != nil {
		t.Fatal(err)
	}
	mine, other := filepath.Join(t.TempDir(), ".git"), filepath.Join(t.TempDir(), ".git")
	caps := aisession.Caps{MaxRunning: 10, PerWorktree: 10, StartsPerHour: 100, DraftsPerWorktree: 10, DraftsPerHour: 100}
	s, err := st.Create(aisession.Session{ID: "ais_0123456789abcdef0123456789abcdef", Repo: "target", Worktree: t.TempDir(), Harness: "fake",
		Origin: mine, Delegation: "aid_0123456789abcdef"}, "p", caps)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.Create(aisession.Session{ID: "ais_1123456789abcdef0123456789abcdef", Repo: "home", Worktree: t.TempDir(), Harness: "fake",
		Compare: "aic_0123456789abcdef"}, "p", caps); err != nil {
		t.Fatal(err)
	}
	for id, origin := range map[string]string{"aid_0123456789abcdef": mine, "aid_1123456789abcdef": other} {
		rec := aisession.DelegationRecord{ID: id, State: aisession.DelegationCreating, Origin: origin, Target: "target", Branch: "delegate/" + id, Start: strings.Repeat("a", 40)}
		if id == "aid_0123456789abcdef" {
			rec.State, rec.Session = aisession.DelegationStarted, s.ID
		}
		if err := aisession.CreateDelegation(home, rec); err != nil {
			t.Fatal(err)
		}
	}
	got := aiDelegationsOf(st, aisession.StoreHome(st), mine, t.TempDir())
	if len(got) != 1 || got[0].ID != "aid_0123456789abcdef" || got[0].Session == nil || got[0].State != string(s.State) || got[0].Start != strings.Repeat("a", 12) {
		t.Fatalf("delegations %+v", got)
	}
	state := aiStateOf(AIOptions{Store: st}, "home", t.TempDir())
	if len(state.Sessions) != 0 {
		t.Fatalf("a compare run is listed: %+v", state.Sessions)
	}
}
