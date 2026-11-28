package webui

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"os"
	"testing"
	"time"
)

// Drive the delegated-session view and the compare view of the AI sessions
// page from a scripted stream and the fake cancel endpoint: every state of
// a delegation and of a compare, the session's stream, the requests that
// wait with the commands that answer them, the diffs and test results side
// by side, what is cut, Cancel, hostile names, paths, diffs and output, the
// commands the page offers to copy, a lost connection, and that the page
// sends nothing but the cancel.
//
// The ai projection's delegations and compares (lane 9.1) are replaced
// here: each checks file writes AIState frames with the shapes of the ADR
// ("Phase 9 AI projection and console routes"). No test starts a harness, a
// session, a worktree or a test command.
func TestDelegateAndCompareViews(t *testing.T) {
	for _, view := range []string{"delegate", "compare"} {
		t.Run(view, func(t *testing.T) {
			runBrowserFixture(t, "/w/first/", func(mux *http.ServeMux, origin string) {
				aiPhase9ConsoleFixture(t, mux, origin, "testdata/ai-"+view+"/ai-"+view+"-test.js")
			})
		})
	}
}

// AGENTFLOW_AI_PHASE9_DEMO is an address such as 127.0.0.1:41739. With it
// set, this test serves the console with scripted delegations and compares
// (testdata/ai-delegate/demo.js) until the test is stopped, for a design
// review in a browser:
//
//	AGENTFLOW_AI_PHASE9_DEMO=127.0.0.1:41739 go test ./internal/webui -run TestAIPhase9Demo -timeout 0
func TestAIPhase9Demo(t *testing.T) {
	addr := os.Getenv("AGENTFLOW_AI_PHASE9_DEMO")
	if addr == "" {
		t.Skip("set AGENTFLOW_AI_PHASE9_DEMO to an address to serve the delegated-session and compare views fixture")
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	aiPhase9ConsoleFixture(t, mux, "http://"+listener.Addr().String(), "testdata/ai-delegate/demo.js")
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() { <-t.Context().Done(); _ = srv.Close() }()
	t.Logf("serving the delegated-session and compare views fixture at http://%s/w/first/", listener.Addr())
	if err := srv.Serve(listener); err != nil && err != http.ErrServerClosed {
		t.Fatal(err)
	}
}

// aiPhase9ConsoleFixture is the AI page's fixture (the embedded console at
// /w/first/, a scripted event stream, the fake respond and cancel
// endpoints) with one more route for the checks file:
//
//	POST /fixture/phase9/shell  read the body, the words of a line the page
//	                            quoted, back through ?shell= (bash, zsh or fish)
//
// The shell reads the words as the arguments of printf, with its home folder
// set to an empty temporary folder, whose path the answer carries as "home".
// The line is never run as a command of its own.
func aiPhase9ConsoleFixture(t *testing.T, mux *http.ServeMux, origin, checksFile string) {
	t.Helper()
	aiConsoleFixture(t, mux, origin, checksFile)
	dir := t.TempDir()
	mux.HandleFunc("POST /fixture/phase9/shell", func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<16))
		out, available, err := shellWords(r.Context(), r.URL.Query().Get("shell"), dir, string(body))
		// A word that ran as a command would leave a file behind.
		left, _ := os.ReadDir(dir)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"available": available, "out": out, "failed": err != nil, "files": len(left), "home": dir})
	})
}
