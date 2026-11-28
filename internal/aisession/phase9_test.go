package aisession

import (
	"context"
	"errors"
	"testing"
)

// CreateGroup counts the group's records together: all are written, or
// none is (TestCompareAllOrNothing has the concurrent case).
func TestCreateGroupAllOrNothing(t *testing.T) {
	home := t.TempDir()
	st, err := OpenStore(home)
	if err != nil {
		t.Fatal(err)
	}
	mk := func(wt string) Session { return Session{ID: NewID(), Kind: KindCompare, Worktree: wt} }
	caps := Caps{MaxRunning: 2, PerWorktree: PerWorktree, StartsPerHour: StartsPerHour}
	if ss, err := st.CreateGroup([]Session{mk("/w/a"), mk("/w/b"), mk("/w/c")}, "x", caps); ss != nil || err == nil {
		t.Errorf("three runs past max_running 2: %v %v", ss, err)
	}
	var ref *Refusal
	if _, err := st.CreateGroup([]Session{mk("/w/a"), mk("/w/a")}, "x", caps); !errors.As(err, &ref) || ref.Code != RefuseLimitWorktree {
		t.Errorf("two runs in one worktree: %v", err)
	}
	if all, err := st.List(); err != nil || len(all) != 0 {
		t.Fatalf("a refused group wrote %v (%v)", all, err)
	}
	ss, err := st.CreateGroup([]Session{mk("/w/a"), mk("/w/b")}, "x", caps)
	if err != nil || len(ss) != 2 || ss[0].State != StateStarting {
		t.Fatalf("%v %v", ss, err)
	}
	if _, err := st.CreateGroup([]Session{mk("/w/c")}, "x", caps); !errors.As(err, &ref) || ref.Code != RefuseLimitRunning {
		t.Errorf("a third run: %v", err)
	}
}

func TestStartGroupRefusesMixedRequests(t *testing.T) {
	m := NewManager(Options{Home: t.TempDir()})
	ctx := WithRequester(context.Background(), Requester{Kind: RequesterPerson, Surface: SurfaceTerminal})
	dir := t.TempDir()
	for name, rs := range map[string][]StartRequest{
		"empty":      nil,
		"no compare": {{Harness: "a", Dir: dir}},
		"two compares": {{Harness: "a", Dir: dir, Compare: &CompareStart{ID: "aic_0123456789abcdef", From: dir}},
			{Harness: "b", Dir: dir, Compare: &CompareStart{ID: "aic_fedcba9876543210", From: dir}}},
	} {
		var ref *Refusal
		if ss, err := m.StartGroup(ctx, rs); ss != nil || !errors.As(err, &ref) {
			t.Errorf("%s: %v %v", name, ss, err)
		}
	}
	// Start never starts a compare run alone.
	var ref *Refusal
	if _, err := m.Start(ctx, StartRequest{Harness: "a", Dir: dir, Compare: &CompareStart{ID: "aic_0123456789abcdef", From: dir}}); !errors.As(err, &ref) {
		t.Errorf("Start with Compare: %v", err)
	}
}

func TestEnvSessionRepoIsTheBoundaryVariable(t *testing.T) {
	if EnvSessionRepo != "AGENTFLOW_SESSION_REPO" {
		t.Errorf("EnvSessionRepo = %q", EnvSessionRepo)
	}
}
