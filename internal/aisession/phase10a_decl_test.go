package aisession_test

import (
	"context"
	"slices"
	"testing"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/aisession/aisessiontest"
)

// The phase 10A declarations are inert until their lanes land: a
// follow-up and a resume are refused not_implemented, and nothing starts.
func TestPhase10ADeclarationsStartNothing(t *testing.T) {
	r := newRig(t, aisessiontest.Script{}, aisessiontest.Settings{})
	ctx := person(context.Background())
	_, err := r.m.FollowUp(ctx, aisession.NewID(), "again", aisession.FollowUp{Turn: 2})
	if code := refusal(t, err); code != aisession.RefuseNotImplemented {
		t.Errorf("follow-up = %s", code)
	}
	self := aisession.WithRequester(context.Background(), aisession.Requester{Kind: aisession.RequesterSession, Session: aisession.NewID()})
	_, err = r.m.FollowUp(self, aisession.NewID(), "again", aisession.FollowUp{Turn: 2})
	if code := refusal(t, err); code != aisession.RefuseNested {
		t.Errorf("follow-up by a session = %s", code)
	}
	_, err = r.m.Start(ctx, aisession.StartRequest{Harness: "demo", Prompt: "go on", Dir: r.wt, Detach: true,
		Resume: &aisession.ResumeStart{From: aisession.NewID()}})
	if code := refusal(t, err); code != aisession.RefuseNotImplemented {
		t.Errorf("resume = %s", code)
	}
	ss, err := r.m.List(ctx)
	if err != nil || len(ss) != 0 {
		t.Errorf("sessions = %v, %v; want none", ss, err)
	}
}

// idle is between turns: reached only from running, and left for running,
// cancelling or ended.
func TestIdleTransitions(t *testing.T) {
	want := []aisession.State{aisession.StateRunning, aisession.StateCancelling, aisession.StateEnded}
	if got := aisession.Transitions[aisession.StateIdle]; !slices.Equal(got, want) {
		t.Errorf("idle -> %v, want %v", got, want)
	}
	for from, tos := range aisession.Transitions {
		if slices.Contains(tos, aisession.StateIdle) != (from == aisession.StateRunning) {
			t.Errorf("%s -> idle: allowed %v", from, slices.Contains(tos, aisession.StateIdle))
		}
	}
}
