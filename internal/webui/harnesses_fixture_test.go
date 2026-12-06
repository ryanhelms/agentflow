package webui

import (
	"encoding/json"
	"io"
	"net/http"
	"sync"
	"testing"
)

// harnessesEndpoints stands in for lane 6.2's POST /api/harnesses/probe and
// /api/harnesses/check. It records each request and answers 202 {}, or the
// status a test asked for. Neither answer carries harness data.
type harnessesEndpoints struct {
	mu       sync.Mutex
	requests []map[string]string
	status   map[string]int
}

func (f *harnessesEndpoints) serve(route string, authorized func(*http.Request) bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<16))
		f.mu.Lock()
		f.requests = append(f.requests, map[string]string{
			"route": route, "body": string(body), "content_type": r.Header.Get("Content-Type"),
			"console": r.Header.Get("X-Agentflow-Request"), "origin": r.Header.Get("Origin"),
		})
		status := f.status[route]
		f.mu.Unlock()
		switch {
		case !authorized(r):
			problem(w, http.StatusUnauthorized, "fixture session ended")
		case status == http.StatusTooManyRequests:
			problem(w, status, "This console probed less than a minute ago.")
		case status != 0:
			problem(w, status, "fixture refused the request")
		default:
			reply(w, http.StatusAccepted, map[string]string{})
		}
	}
}

// install adds the routes the test page reads the fake endpoints with:
//
//	GET  /fixture/harnesses/requests the probe and check requests seen so far
//	POST /fixture/harnesses/status   answer ?route= (probe or check) with ?code= (0 accepts)
func (f *harnessesEndpoints) install(mux *http.ServeMux) {
	mux.HandleFunc("GET /fixture/harnesses/requests", func(w http.ResponseWriter, _ *http.Request) {
		f.mu.Lock()
		defer f.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(f.requests)
	})
	mux.HandleFunc("POST /fixture/harnesses/status", func(w http.ResponseWriter, r *http.Request) {
		code := 0
		switch r.URL.Query().Get("code") {
		case "429":
			code = http.StatusTooManyRequests
		case "503":
			code = http.StatusServiceUnavailable
		case "409":
			code = http.StatusConflict
		}
		f.mu.Lock()
		f.status[r.URL.Query().Get("route")] = code
		f.mu.Unlock()
		w.WriteHeader(http.StatusNoContent)
	})
}

// harnessesConsoleFixture serves the console at /w/first/ with a
// scripted event stream and the fake harness endpoints, and runs the checks
// file in it.
func harnessesConsoleFixture(t *testing.T, mux *http.ServeMux, origin, checksFile string) {
	t.Helper()
	worktree, s := consoleFixture(t, mux, origin, checksFile, false)
	installHarnessesEndpoints(mux, worktree, s)
}

// installHarnessesEndpoints adds the fake probe, check and install
// endpoints of the Harnesses page.
func installHarnessesEndpoints(mux, worktree *http.ServeMux, s *server) {
	endpoints := &harnessesEndpoints{requests: []map[string]string{}, status: map[string]int{}}
	endpoints.install(mux)
	worktree.HandleFunc("POST /api/harnesses/probe", endpoints.serve("probe", s.authorized))
	worktree.HandleFunc("POST /api/harnesses/check", endpoints.serve("check", s.authorized))
	worktree.HandleFunc("POST /api/harnesses/fix", endpoints.serve("fix", s.authorized))
	worktree.HandleFunc("POST /api/harnesses/fix/cancel", endpoints.serve("fix-cancel", s.authorized))
	worktree.HandleFunc("POST /api/harnesses/fix/dismiss", endpoints.serve("fix-dismiss", s.authorized))
}
