package webui

import (
	"net"
	"net/http"
	"os"
	"testing"
	"time"
)

// Drive the phase 10A parts of the AI sessions page from a scripted stream
// and the fake cancel endpoint: a session between turns, the turn count and
// the queue, each turn's start in the stream, a ceiling a later turn raised,
// routed draft turns with where each draft ran, the allow-rules warning for
// a session a person started, what is announced, and that the page sends
// nothing but the requests the reader makes.
//
// The ai projection's turn and route fields (lane 10A.1) are replaced here:
// the checks file writes AIState frames with the shapes of
// projection_ai_state.go. No test starts a harness, a session or a turn.
func TestAITurnsBrowser(t *testing.T) {
	runBrowserFixture(t, "/w/first/", func(mux *http.ServeMux, origin string) {
		aiConsoleFixture(t, mux, origin, "testdata/ai-turns/ai-turns-test.js")
	})
}

// TestAIDraftRouteConfirm drives the console's confirm step for a routed
// draft against the fake draft endpoints: the answer of POST /api/ai/draft
// with a route and a warning (lane 10A.2's shape), the route and warning
// shown before Send, a draft queued as a session's turn, and for a New
// route the session's plan ("start", phase 10B): every field before Send,
// and no Send without it.
func TestAIDraftRouteConfirm(t *testing.T) {
	runBrowserFixture(t, "/w/first/", func(mux *http.ServeMux, origin string) {
		aiDraftConsoleFixture(t, mux, origin, "testdata/ai-turns/ai-route-confirm-test.js")
	})
}

// AGENTFLOW_AI_TURNS_DEMO is an address such as 127.0.0.1:41740. With it
// set, this test serves the console with scripted follow-up turns and routed
// drafts (testdata/ai-turns/demo.js) until the test is stopped, for a design
// review in a browser:
//
//	AGENTFLOW_AI_TURNS_DEMO=127.0.0.1:41740 go test ./internal/webui -run TestAITurnsDemo -timeout 0
func TestAITurnsDemo(t *testing.T) {
	addr := os.Getenv("AGENTFLOW_AI_TURNS_DEMO")
	if addr == "" {
		t.Skip("set AGENTFLOW_AI_TURNS_DEMO to an address to serve the follow-up turns fixture")
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	aiConsoleFixture(t, mux, "http://"+listener.Addr().String(), "testdata/ai-turns/demo.js")
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() { <-t.Context().Done(); _ = srv.Close() }()
	t.Logf("serving the follow-up turns fixture at http://%s/w/first/", listener.Addr())
	if err := srv.Serve(listener); err != nil && err != http.ErrServerClosed {
		t.Fatal(err)
	}
}
