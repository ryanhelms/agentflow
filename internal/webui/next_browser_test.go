package webui

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// Open the embedded React console in a browser, under the real handler and
// its policy. A browser without a session is told to sign in. A launch link
// for the overview, as a plain `agentflow ui` makes, is exchanged by the
// current console, which then hands the tab to the React console: it shows
// the worktree's repository and branch and draws an event the stream
// delivers. Its link back opens the current console, which stays.
// testdata/next/next-test.js holds the checks.
func TestNextConsoleBrowser(t *testing.T) {
	runBrowserFixture(t, "/w/first/next/", func(mux *http.ServeMux, origin string) {
		s := testServer(t)
		s.origin = origin
		s.worktreePath = "/w/first/"
		handler := s.handler()
		worktree := http.NewServeMux()
		mux.Handle("/w/first/", http.StripPrefix("/w/first", worktree))
		worktree.Handle("/", handler)
		// The page as the handler serves it, headers included, with the checks
		// as its first script so they see every refusal of the policy.
		withChecks := func(w http.ResponseWriter, r *http.Request) {
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, r)
			for name, values := range rec.Header() {
				if name != "Content-Length" {
					w.Header()[name] = values
				}
			}
			w.WriteHeader(rec.Code)
			_, _ = io.WriteString(w, strings.Replace(rec.Body.String(), "<head>", `<head><script src="/fixture/checks.js"></script>`, 1))
		}
		worktree.HandleFunc("GET /next/{$}", withChecks)
		worktree.HandleFunc("GET /{$}", withChecks)
		checks, err := os.ReadFile("testdata/next/next-test.js")
		if err != nil {
			t.Fatal(err)
		}
		mux.HandleFunc("GET /fixture/checks.js", func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/javascript")
			_, _ = w.Write(checks)
		})
		// The session can be made to end: the next read of the checkout is
		// refused once (401), with ?remember the grant is refused too, and
		// with ?down the read fails once without ending the session (503).
		var expire, denyResume, down atomic.Bool
		worktree.HandleFunc("POST /api/resume", func(w http.ResponseWriter, r *http.Request) {
			if denyResume.Swap(false) {
				problem(w, http.StatusUnauthorized, "expired fixture grant")
				return
			}
			handler.ServeHTTP(w, r)
		})
		worktree.HandleFunc("GET /api/state", func(w http.ResponseWriter, r *http.Request) {
			if down.Swap(false) {
				problem(w, http.StatusServiceUnavailable, "the fixture checkout is not ready")
				return
			}
			if expire.Swap(false) {
				problem(w, http.StatusUnauthorized, "expired fixture")
				return
			}
			handler.ServeHTTP(w, r)
		})
		mux.HandleFunc("POST /fixture/expire", func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Query().Has("down") {
				down.Store(true)
			} else {
				expire.Store(true)
				denyResume.Store(r.URL.Query().Has("remember"))
			}
			w.WriteHeader(http.StatusNoContent)
		})
		// The one-time ticket of a launch link.
		mux.HandleFunc("POST /fixture/ticket", func(w http.ResponseWriter, _ *http.Request) {
			_, _ = io.WriteString(w, mintLaunch(s.instanceKey, time.Now()))
		})
		// This server has no event runtime: a scripted stream stands in for
		// it, with the overview of the worktree and then one commit.
		worktree.HandleFunc("GET /api/events", func(w http.ResponseWriter, r *http.Request) {
			if !s.authorized(r) {
				problem(w, http.StatusUnauthorized, "fixture session ended")
				return
			}
			const repo = "3f2a9c1b7d4e5f60"
			w.Header().Set("Content-Type", "text/event-stream")
			w.WriteHeader(http.StatusOK)
			flusher, _ := w.(http.Flusher)
			cursor := "v1:" + repo + "=1"
			_, _ = fmt.Fprintf(w, "retry: 250\n\nevent: snapshot\nid: %s\ndata: {\"cursor\":%q,\"states\":[{\"projection\":\"overview\",\"repo\":%q,\"worktree\":\"first\",\"state\":{\"branch\":\"main\",\"head\":\"abc1234\"}}]}\n\n", cursor, cursor, repo)
			flusher.Flush()
			select {
			case <-r.Context().Done():
				return
			case <-time.After(400 * time.Millisecond):
			}
			cursor = "v1:" + repo + "=2"
			_, _ = fmt.Fprintf(w, "event: delta\nid: %s\ndata: {\"event\":{\"id\":\"e2\",\"type\":\"commit.created\",\"source\":\"hook:post-commit\",\"repo\":%q,\"worktree\":\"first\",\"seq\":2,\"time\":\"2026-12-04T10:00:00Z\",\"schema_version\":1,\"payload\":{\"subject\":\"feat: add lane layout\"}},\"states\":[]}\n\n", cursor, repo)
			flusher.Flush()
			<-r.Context().Done()
		})
	})
}

// Drive the React console's Overview from a scripted event stream: the
// checkout facts follow the stream, a change is marked and announced, and
// the stream's states (live, resyncing, reconnecting, offline) are shown.
// testdata/next/overview-test.js holds the checks.
func TestNextOverviewBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/overview-test.js", nil)
}

// nextLiveFixture serves the React console at /w/first/next/ under the real
// handler and its policy, with a scripted event stream, and runs the checks
// file in it. extra adds fixture endpoints.
func nextLiveFixture(t *testing.T, checksFile string, extra func(mux, worktree *http.ServeMux, s *server)) {
	t.Helper()
	runBrowserFixture(t, "/w/first/next/", func(mux *http.ServeMux, origin string) {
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
		worktree.HandleFunc("GET /next/{$}", func(w http.ResponseWriter, r *http.Request) {
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, r)
			for name, values := range rec.Header() {
				if name != "Content-Length" {
					w.Header()[name] = values
				}
			}
			w.WriteHeader(rec.Code)
			_, _ = io.WriteString(w, strings.Replace(rec.Body.String(), "<head>", `<head><script src="/fixture/checks.js" defer></script>`, 1))
		})
		checks, err := os.ReadFile(checksFile)
		if err != nil {
			t.Fatal(err)
		}
		mux.HandleFunc("GET /fixture/checks.js", func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/javascript")
			_, _ = w.Write(checks)
		})
		mux.HandleFunc("POST /fixture/ticket", func(w http.ResponseWriter, _ *http.Request) {
			_, _ = io.WriteString(w, mintLaunch(s.instanceKey, time.Now()))
		})
		if extra != nil {
			extra(mux, worktree, s)
		}
	})
}
