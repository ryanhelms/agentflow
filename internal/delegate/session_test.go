package delegate

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/ryanhelms/agentflow/internal/aisession"
)

// Until lane 9.1 implements them, an ACP delegation plans, writes and
// starts nothing, and Build never takes --harness to tmux.
func TestSessionDelegationRefusesUntilImplemented(t *testing.T) {
	calls := fakeTmux(t, "")
	started := 0
	d := SessionDeps{Start: func(context.Context, aisession.StartRequest) (aisession.Session, error) {
		started++
		return aisession.Session{}, nil
	}}
	req := Request{Repo: "agentflow", Task: "fix the docs", Harness: "fake"}
	if p, err := BuildSession(context.Background(), home, "/h/agent-commander", req, d); p != nil || !errors.Is(err, ErrSessionNotImplemented) {
		t.Errorf("BuildSession: %+v %v", p, err)
	}
	if _, err := ApplySession(context.Background(), &Plan{Status: StatusSession}, d); !errors.Is(err, ErrSessionNotImplemented) {
		t.Errorf("ApplySession: %v", err)
	}
	if p, err := Build(context.Background(), home, target, "/h/agentflow", req, false, resolve); p != nil || err == nil {
		t.Errorf("Build with a harness: %+v %v", p, err)
	}
	if started != 0 || len(*calls) != 0 {
		t.Errorf("started %d sessions, ran %v", started, *calls)
	}
}

// Plan.ACP is additive: a tmux plan's JSON has no acp key, and the tmux
// session name keeps its "session" key.
func TestPlanACPIsAdditive(t *testing.T) {
	b, err := json.Marshal(Plan{Status: StatusStart, Session: "agentflow-x"})
	if err != nil {
		t.Fatal(err)
	}
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatal(err)
	}
	if _, ok := m["acp"]; ok || m["session"] != "agentflow-x" {
		t.Errorf("%s", b)
	}
}
