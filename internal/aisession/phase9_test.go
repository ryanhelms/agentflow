package aisession

import (
	"context"
	"errors"
	"testing"
)

// Until lane 9.1 implements them, the phase 9 starts refuse: a start with
// Delegate or Compare set never runs in Dir, StartGroup starts nothing and
// CreateGroup writes nothing.
func TestPhase9StartsRefuseUntilImplemented(t *testing.T) {
	home := t.TempDir()
	m := NewManager(Options{Home: home})
	ctx := WithRequester(context.Background(), Requester{Kind: RequesterPerson, Surface: SurfaceTerminal})
	dir := t.TempDir()
	for name, r := range map[string]StartRequest{
		"delegate": {Harness: "fake", Prompt: "x", Dir: dir, Delegate: &DelegateStart{ID: "aid_0123456789abcdef", From: dir}},
		"compare":  {Harness: "fake", Prompt: "x", Dir: dir, Compare: &CompareStart{ID: "aic_0123456789abcdef", From: dir}},
	} {
		for op, call := range map[string]func() error{
			"Prepare": func() error { _, err := m.Prepare(ctx, r); return err },
			"Start":   func() error { _, err := m.Start(ctx, r); return err },
		} {
			var ref *Refusal
			if err := call(); !errors.As(err, &ref) || ref.Code != RefuseNotImplemented {
				t.Errorf("%s %s: %v, want %s", op, name, err, RefuseNotImplemented)
			}
		}
	}
	ss, err := m.StartGroup(ctx, []StartRequest{{Harness: "a", Dir: dir}, {Harness: "b", Dir: dir}})
	var ref *Refusal
	if ss != nil || !errors.As(err, &ref) || ref.Code != RefuseNotImplemented {
		t.Errorf("StartGroup: %v %v", ss, err)
	}
	st, err := OpenStore(home)
	if err != nil {
		t.Fatal(err)
	}
	if ss, err := st.CreateGroup([]Session{{ID: NewID()}}, "x", Caps{MaxRunning: 2}); ss != nil || err == nil {
		t.Errorf("CreateGroup: %v %v", ss, err)
	}
	if all, err := st.List(); err != nil || len(all) != 0 {
		t.Errorf("the store holds %v (%v)", all, err)
	}
}

func TestEnvSessionRepoIsTheBoundaryVariable(t *testing.T) {
	if EnvSessionRepo != "AGENTFLOW_SESSION_REPO" {
		t.Errorf("EnvSessionRepo = %q", EnvSessionRepo)
	}
}
