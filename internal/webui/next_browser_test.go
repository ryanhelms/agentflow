package webui

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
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

// Drive the Approvals and Activity panels of the React console from a
// scripted event stream: rows, readiness, countdowns, marks, announcements,
// the offline and empty states, and repository text shown as text.
// testdata/next/panels-test.js holds the checks.
func TestNextPanelsBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/panels-test.js", nil)
}

// Drive the timeline of the React console from a scripted event stream:
// one operation per row, states and failure codes, steps, links, plugin
// notes, AI usage, the filters, "Show more", "Show in Approvals" and Copy ID.
// testdata/next/timeline-test.js holds the checks.
func TestNextTimelineBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/timeline-test.js", nil)
}

// The React console is extended by registering: a panel, a screen, a row
// kind or a widget goes into a seam and the page draws it, with no list in
// the core to edit. testdata/next/extension-test.js has one check per
// extension point.
func TestNextExtensionPointsBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/extension-test.js", nil)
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

// Reply to a worker from the React console's Overview: a tab that Agent
// Commander opened lists the worker's request, the first send asks for a
// review, the second carries the approval, and the capability travels only
// in the header of the two addresses that read it. When the daemon says the
// Commander session is gone, the request and the capability are dropped and
// the page says how to get them back.
// testdata/next/reply-test.js holds the checks.
func TestNextReplyBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/reply-test.js", func(mux, worktree *http.ServeMux, s *server) {
		const capability = "cap-fixture-0123456789"
		handler := s.handler()
		type call struct {
			Path      string         `json:"path"`
			Commander string         `json:"commander"`
			Marker    string         `json:"marker"`
			Body      map[string]any `json:"body,omitempty"`
		}
		var (
			mu      sync.Mutex
			calls   = []call{}
			strays  = []string{}
			expired bool
			open    = true
		)
		answer := func(w http.ResponseWriter, status int, data any) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(status)
			_ = json.NewEncoder(w).Encode(data)
		}
		// Any other address that carries the capability is recorded as a stray.
		mux.Handle("/w/first/api/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("X-Agentflow-Commander") != "" && r.URL.Path != "/w/first/api/activity" && r.URL.Path != "/w/first/api/reply" && r.URL.Path != "/w/first/api/tabs/attach" {
				mu.Lock()
				strays = append(strays, r.URL.Path)
				mu.Unlock()
			}
			http.StripPrefix("/w/first", worktree).ServeHTTP(w, r)
		}))
		// The launch answers with the capability, as a launch from Agent Commander does.
		worktree.HandleFunc("POST /api/session", func(w http.ResponseWriter, r *http.Request) {
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, r)
			var data map[string]any
			if rec.Code == http.StatusOK && json.Unmarshal(rec.Body.Bytes(), &data) == nil {
				data["commander"] = capability
				answer(w, http.StatusOK, data)
				return
			}
			w.WriteHeader(rec.Code)
			_, _ = w.Write(rec.Body.Bytes())
		})
		worktree.HandleFunc("GET /api/activity", func(w http.ResponseWriter, r *http.Request) {
			if !s.authorized(r) {
				problem(w, http.StatusUnauthorized, "no session")
				return
			}
			mu.Lock()
			defer mu.Unlock()
			calls = append(calls, call{Path: "activity", Commander: r.Header.Get("X-Agentflow-Commander")})
			if r.Header.Get("X-Agentflow-Commander") != capability {
				answer(w, http.StatusOK, map[string]any{"commander_reconnect": true, "attention": []map[string]string{{"title": "Fixture pull request"}}})
				return
			}
			attention := []map[string]string{}
			if open {
				attention = append(attention, map[string]string{"title": "Worker asks: <b>which</b> base?", "detail": "feat/482 · <i>asked</i> now", "url": "javascript:alert(1)", "run_id": "run-1", "request_id": "req-1"})
			}
			answer(w, http.StatusOK, map[string]any{"attention": attention})
		})
		worktree.HandleFunc("POST /api/reply", func(w http.ResponseWriter, r *http.Request) {
			if !s.authorized(r) {
				problem(w, http.StatusUnauthorized, "no session")
				return
			}
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			mu.Lock()
			defer mu.Unlock()
			calls = append(calls, call{Path: "reply", Commander: r.Header.Get("X-Agentflow-Commander"), Marker: r.Header.Get("X-Agentflow-Request"), Body: body})
			switch {
			case expired || r.Header.Get("X-Agentflow-Commander") != capability:
				answer(w, http.StatusForbidden, map[string]any{"commander_reconnect": true, "error": "Reopen from the Commander session."})
			case body["approval"] == "ap-1":
				open = false
				answer(w, http.StatusOK, map[string]any{"state": "answered"})
			default:
				answer(w, http.StatusOK, map[string]any{"approval": "ap-1", "policy": map[string]string{"action": "review_reply", "level": "confirm", "source": ".agentflow/config.yml"}, "reason": "Check the reply."})
			}
		})
		mux.HandleFunc("GET /fixture/reply/calls", func(w http.ResponseWriter, _ *http.Request) {
			mu.Lock()
			defer mu.Unlock()
			answer(w, http.StatusOK, map[string]any{"calls": calls, "strays": strays})
		})
		mux.HandleFunc("POST /fixture/reply/reset", func(w http.ResponseWriter, r *http.Request) {
			mu.Lock()
			defer mu.Unlock()
			open = true
			expired = r.URL.Query().Has("expire")
			w.WriteHeader(http.StatusNoContent)
		})
	})
}

// TestNextPickerBrowser: the React worktree picker lists each worktree as a row that is a link
// to its React console, and shows a path left to right whatever its folders are named. The
// page and its files are served as the daemon serves them on a clone's address.
func TestNextPickerBrowser(t *testing.T) {
	runBrowserFixture(t, "/_agentflow/next/", func(mux *http.ServeMux, origin string) {
		pickerFixture(t, mux, origin, "testdata/next/picker-test.js")
		mux.HandleFunc("GET /_agentflow/next/", func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/_agentflow/next/" {
				if !nextPicker(w, r.URL.Path) {
					http.NotFound(w, r)
				}
				return
			}
			rec := httptest.NewRecorder()
			if !nextPicker(rec, r.URL.Path) {
				http.NotFound(w, r)
				return
			}
			for name, values := range rec.Header() {
				w.Header()[name] = values
			}
			_, _ = io.WriteString(w, strings.Replace(rec.Body.String(), "</head>", `<script src="/fixture/checks.js" defer></script></head>`, 1))
		})
	})
}

// reactDemo adapts a demo script of the original console to the React console: the two
// elements it waits on to know whether a session is open, the console it asks a launch for,
// and the Settings page's element. Everything else in a demo is stream frames.
func reactDemo(demo []byte) []byte {
	// A session is open once the checkout is on the page.
	const closed = `(Boolean(document.getElementById("connection")) || !document.getElementById("repo-metadata"))`
	for _, pair := range [][2]string{
		{`byID("connection-options").hidden`, `!document.getElementById("connection-options")`},
		{`document.getElementById("connection-options").hidden`, `!document.getElementById("connection-options")`},
		{`byID("console-shell").hidden`, closed},
		{`document.getElementById("console-shell").hidden`, closed},
		{`, console: "classic"`, ``},
		{`const list = document.getElementById("worktrees"), message`, "while (!document.getElementById(\"worktrees\")) await wait(20);\n  const list = document.getElementById(\"worktrees\"), message"},
		{`#page-settings `, `#v-settings `},
		// React reads a field's value through the element's own setter.
		{`field.value = "review-demo";`, `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "review-demo");`},
		{`byID("ai-compare").hidden`, `(byID("ai-compare")?.hidden ?? true)`},
	} {
		demo = bytes.ReplaceAll(demo, []byte(pair[0]), []byte(pair[1]))
	}
	return demo
}

// TestNextUIReviewBrowser runs the UI review audit (testdata/review/audit.js) on every screen
// of the React console: the pages of TestUIReviewBrowser, filled by the same demo scripts, at
// 1280 and 1440 pixels (the console is desktop only), in light, dark and forced colours.
// reactScenes names the React pages that stand for the original console's scenes. Configuration is
// the Files and Flow pages; the Handoff screen is dropped (checklist, Handoff).
func reactScenes(scenes string) string {
	var out []string
	for _, scene := range strings.Split(scenes, ",") {
		switch scene {
		case "":
		case "handoff":
		case "configuration":
			out = append(out, "files", "flow")
		default:
			out = append(out, scene)
		}
	}
	return strings.Join(out, ",")
}

func TestNextUIReviewBrowser(t *testing.T) {
	audit, err := os.ReadFile("testdata/review/audit.js")
	if err != nil {
		t.Fatal(err)
	}
	matrix, err := os.ReadFile("testdata/next/review-matrix.js")
	if err != nil {
		t.Fatal(err)
	}
	for _, page := range reviewPages {
		t.Run(page.name, func(t *testing.T) {
			demo, err := os.ReadFile(page.demo)
			if err != nil {
				t.Fatal(err)
			}
			checks := filepath.Join(t.TempDir(), "checks.js")
			if err := os.WriteFile(checks, bytes.Join([][]byte{reactDemo(demo), audit, matrix}, []byte("\n;\n")), 0600); err != nil {
				t.Fatal(err)
			}
			var mu sync.Mutex
			var report struct {
				Failure  string          `json:"failure"`
				Findings []reviewFinding `json:"findings"`
			}
			reported := false
			query := "?review=" + page.name + "&scenes=" + reactScenes(page.scenes)
			if page.query != "" {
				query += "&" + page.query
			}
			path := "/w/first/next/"
			if page.path != "" {
				path = "/_agentflow/next/"
			}
			runBrowserFixtureWithin(t, 90*time.Second, path+query, func(mux *http.ServeMux, origin string) {
				page.fixture(t, mux, origin, checks)
				// The React pages, with the checks added as each fixture adds them to the original page.
				withChecks := func(page []byte) []byte {
					return bytes.Replace(page, []byte("</head>"), []byte(`<script src="/fixture/checks.js" defer></script></head>`), 1)
				}
				mux.HandleFunc("GET /_agentflow/next/{$}", func(w http.ResponseWriter, _ *http.Request) {
					w.Header().Set("Content-Security-Policy", nextPickerPolicy)
					w.Header().Set("Content-Type", "text/html; charset=utf-8")
					w.Header().Set("X-Content-Type-Options", "nosniff")
					_, _ = w.Write(withChecks(nextPickerFiles()[""].body))
				})
				mux.HandleFunc("GET /_agentflow/next/assets/", func(w http.ResponseWriter, r *http.Request) {
					if !nextPicker(w, r.URL.Path) {
						http.NotFound(w, r)
					}
				})
				mux.HandleFunc("GET /w/first/next/{$}", func(w http.ResponseWriter, r *http.Request) {
					// The page's headers are the ones the worktree's console sends with every file.
					probe, err := http.Get(origin + "/w/first/next/assets/appearance.js")
					if err != nil {
						http.Error(w, err.Error(), http.StatusBadGateway)
						return
					}
					_ = probe.Body.Close()
					for name, values := range probe.Header {
						if name != "Content-Length" && name != "Content-Type" && name != "Last-Modified" && name != "Accept-Ranges" && name != "Etag" {
							w.Header()[name] = values
						}
					}
					page, err := nextAssets.ReadFile("next/index.html")
					if err != nil {
						http.NotFound(w, r)
						return
					}
					w.Header().Set("Content-Type", "text/html; charset=utf-8")
					_, _ = w.Write(withChecks(page))
				})
				mux.HandleFunc("POST /fixture/review/report", func(w http.ResponseWriter, r *http.Request) {
					body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 8<<20))
					mu.Lock()
					defer mu.Unlock()
					if err != nil || json.Unmarshal(body, &report) != nil {
						http.Error(w, "invalid review report", http.StatusBadRequest)
						return
					}
					reported = true
					w.WriteHeader(http.StatusNoContent)
				})
			})
			mu.Lock()
			defer mu.Unlock()
			if !reported {
				t.Fatal("the page sent no review report")
			}
			if report.Failure != "" {
				t.Fatalf("the review matrix stopped: %s", report.Failure)
			}
			for _, line := range reviewLines(report.Findings) {
				t.Error(line)
			}
		})
	}
}
