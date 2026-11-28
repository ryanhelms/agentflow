package acp_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/ryanhelms/agentflow/internal/acp"
	"github.com/ryanhelms/agentflow/internal/jsonrpc"
)

// Phase 10A, lane 10A.3: session/load (ADR "Phase 10A resume").

func TestLoadSessionSendsRequiredLists(t *testing.T) {
	c, agent := startAgent(t, nil, acp.SessionLimits, func(context.Context, jsonrpc.Conn, *jsonrpc.Request) (any, error) {
		return json.RawMessage(`{"modes":{"currentModeId":"ask","availableModes":[]},"configOptions":[],"models":{},"_meta":{}}`), nil
	})
	if err := acp.LoadSession(deadline(t), c, acp.LoadSessionRequest{SessionID: "sess_789xyz", Cwd: "/w"}); err != nil {
		t.Fatal(err)
	}
	servers := []acp.MCPServer{{Name: "agentflow", Command: "/bin/agentflow"}}
	if err := acp.LoadSession(deadline(t), c, acp.LoadSessionRequest{SessionID: "s", Cwd: "/w", MCPServers: servers}); err != nil {
		t.Fatal(err)
	}
	got := agent.received()
	if got[0].Method != acp.MethodSessionLoad || acp.MethodSessionLoad != "session/load" {
		t.Errorf("method %s", got[0].Method)
	}
	if string(got[0].Params) != `{"sessionId":"sess_789xyz","cwd":"/w","mcpServers":[]}` {
		t.Errorf("params %s", got[0].Params)
	}
	if string(got[1].Params) != `{"sessionId":"s","cwd":"/w","mcpServers":[{"name":"agentflow","command":"/bin/agentflow","args":[],"env":[]}]}` {
		t.Errorf("params %s", got[1].Params)
	}
}

func TestLoadSessionReturnsAfterEveryReplayedUpdate(t *testing.T) {
	const updates = 500 // well past the notification queue
	client := &slowUpdates{recorder: *newRecorder()}
	c, _ := startAgent(t, client, acp.SessionLimits, func(ctx context.Context, agent jsonrpc.Conn, r *jsonrpc.Request) (any, error) {
		for i := 0; i < updates; i++ {
			_ = agent.Notify(ctx, acp.MethodSessionUpdate, map[string]any{
				"sessionId": "s",
				"update":    map[string]any{"sessionUpdate": "user_message_chunk", "content": map[string]any{"type": "text", "text": "x"}},
			})
		}
		return json.RawMessage(`{}`), nil
	})
	if err := acp.LoadSession(deadline(t), c, acp.LoadSessionRequest{SessionID: "s", Cwd: "/w"}); err != nil {
		t.Fatal(err)
	}
	if got := client.n.Load(); got != updates {
		t.Fatalf("LoadSession returned after %d of %d updates were handled", got, updates)
	}
}

func TestLoadSessionAnswers(t *testing.T) {
	for _, answer := range []string{`null`, `[]`, `"ok"`, `1`} {
		c, _ := startAgent(t, nil, acp.SessionLimits, func(context.Context, jsonrpc.Conn, *jsonrpc.Request) (any, error) {
			return json.RawMessage(answer), nil
		})
		if err := acp.LoadSession(deadline(t), c, acp.LoadSessionRequest{SessionID: "s", Cwd: "/w"}); !errors.Is(err, acp.ErrProtocol) {
			t.Errorf("%s: err %v, want ErrProtocol", answer, err)
		}
	}
	for _, code := range []int{jsonrpc.CodeMethodNotFound, acp.CodeResourceNotFound, acp.CodeAuthRequired} {
		c, _ := startAgent(t, nil, acp.SessionLimits, func(context.Context, jsonrpc.Conn, *jsonrpc.Request) (any, error) {
			return nil, &jsonrpc.Error{Code: code, Message: "no"}
		})
		err := acp.LoadSession(deadline(t), c, acp.LoadSessionRequest{SessionID: "s", Cwd: "/w"})
		var rerr *jsonrpc.Error
		if !errors.As(err, &rerr) || rerr.Code != code {
			t.Errorf("err %v, want %d", err, code)
		}
	}
}

func TestLoadSessionUsesTheCallersDeadline(t *testing.T) {
	// A replay has no length bound: LoadSession adds no 30 s limit of its
	// own, so a caller's longer deadline outlives the connection's
	// CallTimeout.
	l := acp.SessionLimits
	l.CallTimeout = 50 * time.Millisecond
	c, _ := startAgent(t, nil, l, func(context.Context, jsonrpc.Conn, *jsonrpc.Request) (any, error) {
		time.Sleep(300 * time.Millisecond)
		return json.RawMessage(`{}`), nil
	})
	if err := acp.LoadSession(deadline(t), c, acp.LoadSessionRequest{SessionID: "s", Cwd: "/w"}); err != nil {
		t.Fatalf("with a deadline: %v", err)
	}
	// Without a deadline the connection's CallTimeout applies.
	if err := acp.LoadSession(context.Background(), c, acp.LoadSessionRequest{SessionID: "s", Cwd: "/w"}); err == nil {
		t.Fatal("without a deadline the call outlived CallTimeout")
	}
	// And a caller's shorter deadline ends it.
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if err := acp.LoadSession(ctx, c, acp.LoadSessionRequest{SessionID: "s", Cwd: "/w"}); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err %v, want DeadlineExceeded", err)
	}
}
