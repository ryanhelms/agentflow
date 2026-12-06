package webui

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

// consoleFixture serves the console at /w/first/ under the real handler and
// its policy, with a scripted event stream, and adds the checks file to the
// page. With first the checks are the page's first script, so they see
// everything the console does; otherwise they run after the console's own
// script, as a demo that fills the page does. It returns the worktree's
// routes and its server, for a test that adds endpoints.
func consoleFixture(t *testing.T, mux *http.ServeMux, origin, checksFile string, first bool) (*http.ServeMux, *server) {
	t.Helper()
	s := testServer(t)
	s.origin = origin
	s.worktreePath = "/w/first/"
	handler := s.handler()
	worktree := http.NewServeMux()
	mux.Handle("/w/first/", http.StripPrefix("/w/first", worktree))
	worktree.Handle("/", handler)
	stream := newScriptedStream(s.authorized)
	stream.install(mux)
	worktree.HandleFunc("GET /api/events", stream.events)
	worktree.HandleFunc("GET /{$}", pageWithChecks(handler, first))
	checks, err := os.ReadFile(checksFile)
	if err != nil {
		t.Fatal(err)
	}
	mux.HandleFunc("GET /fixture/checks.js", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/javascript")
		_, _ = w.Write(checks)
	})
	// The one-time ticket of a launch link.
	mux.HandleFunc("POST /fixture/ticket", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, mintLaunch(s.instanceKey, time.Now()))
	})
	return worktree, s
}

// pageWithChecks answers with the page as handler serves it, headers
// included, and the script /fixture/checks.js added to its head: before the
// page's own scripts with first, after them otherwise.
func pageWithChecks(handler http.Handler, first bool) http.HandlerFunc {
	const script = `<script src="/fixture/checks.js" defer></script>`
	return func(w http.ResponseWriter, r *http.Request) {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, r)
		for name, values := range rec.Header() {
			if name != "Content-Length" {
				w.Header()[name] = values
			}
		}
		w.WriteHeader(rec.Code)
		page := rec.Body.String()
		if first {
			page = strings.Replace(page, "<head>", "<head>"+script, 1)
		} else {
			page = strings.Replace(page, "</head>", script+"</head>", 1)
		}
		_, _ = io.WriteString(w, page)
	}
}
