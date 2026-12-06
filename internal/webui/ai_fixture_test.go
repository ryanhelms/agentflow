package webui

import (
	"encoding/json"
	"io"
	"net/http"
	"sync"
	"testing"
)

// aiEndpoints stands in for lane 7.2's POST /api/ai/respond and
// /api/ai/cancel. It records each request and answers 202 {}, or the status
// a test asked for. Neither answer carries session data.
type aiEndpoints struct {
	mu       sync.Mutex
	requests []map[string]string
	status   map[string]int
}

func (f *aiEndpoints) serve(route string, authorized func(*http.Request) bool) http.HandlerFunc {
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
			problem(w, status, "This console answered too often. Wait a minute.")
		case status != 0:
			problem(w, status, "fixture refused the request")
		default:
			reply(w, http.StatusAccepted, map[string]string{})
		}
	}
}

// install adds the routes the test page reads the fake endpoints with:
//
//	GET  /fixture/ai/requests the respond and cancel requests seen so far
//	POST /fixture/ai/status   answer ?route= (respond or cancel) with ?code= (0 accepts)
func (f *aiEndpoints) install(mux *http.ServeMux) {
	mux.HandleFunc("GET /fixture/ai/requests", func(w http.ResponseWriter, _ *http.Request) {
		f.mu.Lock()
		defer f.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(f.requests)
	})
	mux.HandleFunc("POST /fixture/ai/status", func(w http.ResponseWriter, r *http.Request) {
		code := 0
		switch r.URL.Query().Get("code") {
		case "429":
			code = http.StatusTooManyRequests
		case "503":
			code = http.StatusServiceUnavailable
		}
		f.mu.Lock()
		f.status[r.URL.Query().Get("route")] = code
		f.mu.Unlock()
		w.WriteHeader(http.StatusNoContent)
	})
}

// aiConsoleFixture serves the console at /w/first/ with a scripted event
// stream and the fake session endpoints, and runs the checks file in it.
func aiConsoleFixture(t *testing.T, mux *http.ServeMux, origin, checksFile string) {
	t.Helper()
	worktree, s := consoleFixture(t, mux, origin, checksFile, false)
	installAIEndpoints(mux, worktree, s)
}

// installAIEndpoints adds the fake respond and cancel endpoints of the AI
// sessions page.
func installAIEndpoints(mux, worktree *http.ServeMux, s *server) {
	endpoints := &aiEndpoints{requests: []map[string]string{}, status: map[string]int{}}
	endpoints.install(mux)
	worktree.HandleFunc("POST /api/ai/respond", endpoints.serve("respond", s.authorized))
	worktree.HandleFunc("POST /api/ai/cancel", endpoints.serve("cancel", s.authorized))
}
