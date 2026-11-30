package aisession_test

import (
	"context"
	"encoding/json"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/ryanhelms/agentflow/internal/acp"
	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/aisession/aisessiontest"
)

// The one limit left on a request is the transport's: an ACP frame holds
// at most 8 MiB (acp.SessionLimits.MaxFrame; a larger frame ends the
// connection, see internal/jsonrpc). A request near that limit, here 1,000
// paths of 7 KiB each, is asked with every path whole, and Allow once works.
func TestAskNearTheFrameLimitIsWhole(t *testing.T) {
	skipNotUnix(t)
	if testing.Short() {
		t.Skip("a 7 MiB request")
	}
	var locs []map[string]any
	for i := range 1000 {
		locs = append(locs, map[string]any{"path": "$CWD/" + strings.Repeat("d", 7<<10) + "/f" + strconv.Itoa(i)})
	}
	r := newRig(t, aisessiontest.Script{Steps: []aisessiontest.Step{
		call(acp.MethodRequestPermission, map[string]any{"sessionId": "$SESSION",
			"toolCall": map[string]any{"toolCallId": "t1", "title": "Edit", "kind": acp.ToolEdit, "status": acp.ToolPending, "locations": locs},
			"options":  []map[string]any{{"optionId": "allow-once", "name": "Allow once", "kind": acp.AllowOnce}, {"optionId": "reject-once", "name": "Reject", "kind": acp.RejectOnce}},
		}),
	}}, aisessiontest.Settings{})
	ctx := person(context.Background())
	s := r.start(t, ctx, "edit")
	a := r.waitAsk(t, s.ID)
	if len(a.Paths) != 1000 || !strings.HasSuffix(a.Paths[999], "/f999") || !a.CanAllow {
		_, _ = r.m.Answer(ctx, aisession.AnswerRequest{Session: s.ID, Ask: a.ID, Decision: aisession.Deny})
		r.d.Wait(t, s.ID, 60*time.Second)
		t.Fatalf("the ask lists %d paths", len(a.Paths))
	}
	if _, err := r.m.Answer(ctx, aisession.AnswerRequest{Session: s.ID, Ask: a.ID, Decision: aisession.Allow, Fingerprint: a.Fingerprint}); err != nil {
		t.Fatal(err)
	}
	r.d.Wait(t, s.ID, 60*time.Second)
	allowed := false
	for _, it := range r.items(t, s.ID) {
		if it.Kind == aisession.ItemAnswer {
			var v struct{ Decision string }
			_ = json.Unmarshal(it.Data, &v)
			allowed = v.Decision == string(aisession.Allow)
		}
	}
	if !allowed {
		t.Error("the allow was not recorded")
	}
}
