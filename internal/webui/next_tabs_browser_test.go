package webui

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
)

func TestNextTabsBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/tabs-integration-test.js", func(mux, worktree *http.ServeMux, s *server) {
		var mu sync.Mutex
		calls := []map[string]any{}
		for _, path := range []string{"attach", "ack", "leave"} {
			worktree.HandleFunc("POST /api/tabs/"+path, func(w http.ResponseWriter, r *http.Request) {
				var body map[string]any
				_ = json.NewDecoder(r.Body).Decode(&body)
				mu.Lock()
				calls = append(calls, map[string]any{"path": path, "body": body, "commander": r.Header.Get("X-Agentflow-Commander"), "authorization": r.Header.Get("Authorization"), "marker": r.Header.Get("X-Agentflow-Request")})
				mu.Unlock()
				w.WriteHeader(http.StatusNoContent)
			})
		}
		mux.HandleFunc("GET /fixture/tabs", func(w http.ResponseWriter, r *http.Request) {
			mu.Lock()
			defer mu.Unlock()
			_ = json.NewEncoder(w).Encode(calls)
		})
	})
}

// The React tab controller follows the classic tab-flow scenarios on a scripted stream.
func TestNextTabsFlowBrowser(t *testing.T) {
	runBrowserFixture(t, "/w/first/next/", func(mux *http.ServeMux, origin string) {
		s := testServer(t)
		s.origin = origin
		s.worktreePath = "/w/first/"
		handler := s.handler()
		mux.Handle("/w/first/", http.StripPrefix("/w/first", handler))
		stream := newScriptedStream(func(r *http.Request) bool { return r.Header.Get("Authorization") == "Bearer good" })
		stream.install(mux)
		mux.HandleFunc("GET /w/first/api/events", stream.events)
		mux.HandleFunc("GET /w/first/next/{$}", func(w http.ResponseWriter, r *http.Request) {
			rec := httptest.NewRecorder()
			http.StripPrefix("/w/first", handler).ServeHTTP(rec, r)
			for name, values := range rec.Header() {
				if name != "Content-Length" {
					w.Header()[name] = values
				}
			}
			w.WriteHeader(rec.Code)
			_, _ = io.WriteString(w, strings.Replace(rec.Body.String(), "<head>", `<head><script src="/fixture/checks.js" defer></script>`, 1))
		})
		checks, err := os.ReadFile("testdata/next/tabs-test.js")
		if err != nil {
			t.Fatal(err)
		}
		mux.HandleFunc("GET /fixture/checks.js", func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/javascript")
			_, _ = w.Write(checks)
		})
	})
}
