package webui

import (
	"net"
	"net/http"
	"os"
	"testing"
	"time"
)

// Drive the phase 10B views of the console from a scripted stream: the
// Reports view (a standup's report, the end-of-day candidate's command, a CI
// triage's findings, where its work went and the session's changed files,
// and the same report in the draft view), the History view (filters, the list and its pages, a kept session opened in
// the stream view, the resume command and why there is none), the Usage
// view (rows per feature and harness, cost per currency, the labels) and
// the usage line of a timeline operation, with hostile names and prompts,
// what is announced, and that the views send no request.
//
// The ai projection's history and usage (lanes 10B.3 and 10B.4) and the
// timeline's usage (lane 10B.4) are replaced here: each checks file writes
// state frames with the shapes of the ADR ("Phase 10B AI projection
// additions", "Phase 10B usage"). No test starts a harness or a session,
// and none reads a session store.
func TestAIPhase10Views(t *testing.T) {
	for _, view := range []string{"history", "report"} {
		t.Run(view, func(t *testing.T) {
			runBrowserFixture(t, "/w/first/", func(mux *http.ServeMux, origin string) {
				aiConsoleFixture(t, mux, origin, "testdata/ai-"+view+"/ai-"+view+"-test.js")
			})
		})
	}
}

// AGENTFLOW_AI_PHASE10_DEMO is an address such as 127.0.0.1:41741. With it
// set, this test serves the console with scripted reports, a history, usage
// rows and a timeline operation with usage (testdata/ai-history/demo.js) until the
// test is stopped, for a design review in a browser:
//
//	AGENTFLOW_AI_PHASE10_DEMO=127.0.0.1:41741 go test ./internal/webui -run TestAIPhase10Demo -timeout 0
func TestAIPhase10Demo(t *testing.T) {
	addr := os.Getenv("AGENTFLOW_AI_PHASE10_DEMO")
	if addr == "" {
		t.Skip("set AGENTFLOW_AI_PHASE10_DEMO to an address to serve the reports, history and usage views fixture")
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	aiConsoleFixture(t, mux, "http://"+listener.Addr().String(), "testdata/ai-history/demo.js")
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() { <-t.Context().Done(); _ = srv.Close() }()
	t.Logf("serving the reports, history and usage views fixture at http://%s/w/first/", listener.Addr())
	if err := srv.Serve(listener); err != nil && err != http.ErrServerClosed {
		t.Fatal(err)
	}
}
