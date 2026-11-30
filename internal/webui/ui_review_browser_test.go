package webui

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"
)

// reviewPage is one console page of the phase 11 review: a demo script that
// fills it, the fixture that serves it, and the scenes (address fragments) to
// audit. query selects one of the demo's views.
type reviewPage struct {
	name    string
	path    string // "/w/first/" when empty
	demo    string
	query   string
	scenes  string
	fixture func(*testing.T, *http.ServeMux, string, string)
}

var reviewPages = []reviewPage{
	{name: "reconnect", demo: "testdata/review/reconnect-demo.js", fixture: pluginsConsoleFixture},
	{name: "picker", path: "/", demo: "testdata/review/picker-demo.js", fixture: pickerFixture},
	{name: "picker-unknown", path: "/", demo: "testdata/review/picker-demo.js", query: "view=none", fixture: pickerFixture},
	{name: "plugins", demo: "testdata/plugins/demo.js", scenes: "overview,plugins,handoff,configuration", fixture: pluginsConsoleFixture},
	{name: "plugins-empty", demo: "testdata/plugins/demo.js", query: "view=empty", scenes: "plugins", fixture: pluginsConsoleFixture},
	{name: "plugins-host", demo: "testdata/plugins/demo.js", query: "view=host", scenes: "plugins", fixture: pluginsConsoleFixture},
	{name: "plugins-held", demo: "testdata/plugins/demo.js", query: "view=held", scenes: "plugins,overview", fixture: pluginsConsoleFixture},
	{name: "settings-review", demo: "testdata/settings/demo.js", query: "view=review", scenes: "settings", fixture: settingsConsoleFixture},
	{name: "settings", demo: "testdata/settings/demo.js", scenes: "settings,providers,autonomy", fixture: settingsConsoleFixture},
	{name: "harnesses", demo: "testdata/harnesses/demo.js", scenes: "harnesses", fixture: harnessesConsoleFixture},
	{name: "harnesses-empty", demo: "testdata/harnesses/demo.js", query: "view=empty", scenes: "harnesses", fixture: harnessesConsoleFixture},
	{name: "harnesses-manual", demo: "testdata/harnesses/demo.js", query: "view=manual", scenes: "harnesses", fixture: harnessesConsoleFixture},
	{name: "ai-sessions", demo: "testdata/ai/demo.js", scenes: "ai", fixture: aiConsoleFixture},
	{name: "ai-sessions-ended", demo: "testdata/ai/demo.js", query: "view=ended", scenes: "ai", fixture: aiConsoleFixture},
	{name: "ai-turns", demo: "testdata/ai-turns/demo.js", scenes: "ai", fixture: aiConsoleFixture},
	{name: "ai-turns-raised", demo: "testdata/ai-turns/demo.js", query: "view=raised", scenes: "ai", fixture: aiConsoleFixture},
	{name: "ai-drafts", demo: "testdata/ai-draft/demo.js", scenes: "ai", fixture: aiDraftConsoleFixture},
	{name: "ai-drafts-auto", demo: "testdata/ai-draft/demo.js", query: "view=auto", scenes: "ai", fixture: aiDraftConsoleFixture},
	{name: "ai-delegate", demo: "testdata/ai-delegate/demo.js", scenes: "ai", fixture: aiPhase9ConsoleFixture},
	{name: "ai-compare-four", demo: "testdata/ai-delegate/demo.js", query: "view=four", scenes: "ai", fixture: aiPhase9ConsoleFixture},
	{name: "ai-history", demo: "testdata/ai-history/demo.js", scenes: "ai,overview", fixture: aiConsoleFixture},
	{name: "ai-history-empty", demo: "testdata/ai-history/demo.js", query: "view=empty", scenes: "ai", fixture: aiConsoleFixture},
}

type reviewFinding struct {
	Rule   string `json:"rule"`
	Where  string `json:"where"`
	Detail string `json:"detail"`
	Scene  string `json:"scene"`
	Cell   string `json:"cell"`
}

// The phase 11 UI review: every console page, filled by its demo script, at
// 360, 768 and 1440 pixels, in light, dark and forced colours, against the
// rules of testdata/review/audit.js (accessible names, live regions, focus
// order, tap targets, contrast, no sideways scroll). No test starts a
// harness, a session or the console daemon.
func TestUIReviewBrowser(t *testing.T) {
	audit, err := os.ReadFile("testdata/review/audit.js")
	if err != nil {
		t.Fatal(err)
	}
	matrix, err := os.ReadFile("testdata/review/matrix.js")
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
			if err := os.WriteFile(checks, bytes.Join([][]byte{demo, audit, matrix}, []byte("\n;\n")), 0600); err != nil {
				t.Fatal(err)
			}
			var mu sync.Mutex
			var report struct {
				Failure  string          `json:"failure"`
				Findings []reviewFinding `json:"findings"`
			}
			reported := false
			query := "?review=" + page.name + "&scenes=" + page.scenes
			if page.query != "" {
				query += "&" + page.query
			}
			path := page.path
			if path == "" {
				path = "/w/first/"
			}
			runBrowserFixtureWithin(t, 90*time.Second, path+query, func(mux *http.ServeMux, origin string) {
				page.fixture(t, mux, origin, checks)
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

// reviewLines gives one line per finding, with the cells it was seen in.
func reviewLines(findings []reviewFinding) []string {
	cells := map[string][]string{}
	var order []string
	for _, f := range findings {
		if f.Rule == "live" {
			f.Scene = "any" // the rule reads the whole document
		}
		key := f.Rule + " | " + f.Scene + " | " + f.Where + " | " + f.Detail
		if _, ok := cells[key]; !ok {
			order = append(order, key)
		}
		cells[key] = append(cells[key], f.Cell)
	}
	sort.Strings(order)
	lines := make([]string, 0, len(order))
	for _, key := range order {
		at := strings.Join(cells[key], ", ")
		if len(cells[key]) == 9 {
			at = "every cell"
		}
		lines = append(lines, key+" ["+at+"]")
	}
	return lines
}

// pickerFixture serves the worktree picker as the daemon does, with two
// registered worktrees for a browser that sends a grant.
func pickerFixture(t *testing.T, mux *http.ServeMux, _ string, checksFile string) {
	t.Helper()
	checks, err := os.ReadFile(checksFile)
	if err != nil {
		t.Fatal(err)
	}
	page, err := assets.ReadFile("static/workspace-picker.html")
	if err != nil {
		t.Fatal(err)
	}
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = io.WriteString(w, strings.Replace(string(page), "</head>", `<script src="/fixture/checks.js" defer></script></head>`, 1))
	})
	for route, name := range map[string]string{"picker.js": "workspace-picker.js", "appearance.js": "appearance.js", "agentflow-tokens.css": "agentflow-tokens.css", "style.css": "style.css"} {
		mux.HandleFunc("GET /_agentflow/"+route, func(w http.ResponseWriter, _ *http.Request) {
			kind := "text/javascript; charset=utf-8"
			if strings.HasSuffix(name, ".css") {
				kind = "text/css; charset=utf-8"
			}
			pickerAsset(w, name, kind)
		})
	}
	mux.HandleFunc("GET /_agentflow/worktrees", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer fixture-grant" {
			http.Error(w, "no grant", http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode([]map[string]string{
			{"path": "/w/first/", "root": "/Users/sam/Projects/agentflow"},
			{"path": "/w/second/", "root": "/Users/sam/Projects/\u05e4\u05e8\u05d5\u05d9\u05e7\u05d8/a-long-worktree-folder-name-that-has-to-wrap-on-a-narrow-screen"},
			// A path whose first folder is right-to-left: its folders must still read left to right.
			{"path": "/w/third/", "root": "/\u05e4\u05e8\u05d5\u05d9\u05e7\u05d8/\u05e7\u05d5\u05d3/agentflow"},
		})
	})
	mux.HandleFunc("GET /fixture/checks.js", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/javascript")
		_, _ = w.Write(checks)
	})
}

// The audit itself is checked against a page that breaks each rule once, so
// that a rule which stopped finding anything fails here and not silently.
func TestUIReviewAuditFindsEachRule(t *testing.T) {
	runBrowserFixture(t, "/", func(mux *http.ServeMux, _ string) {
		for route, file := range map[string]string{"/{$}": "broken.html", "/broken.css": "broken.css", "/audit.js": "audit.js", "/checks.js": "audit-test.js"} {
			body, err := os.ReadFile(filepath.Join("testdata/review", file))
			if err != nil {
				t.Fatal(err)
			}
			kind := map[string]string{".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "application/javascript"}[filepath.Ext(file)]
			mux.HandleFunc("GET "+route, func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", kind)
				_, _ = w.Write(body)
			})
		}
	})
}

// The worktree picker lists each worktree as a row that is a link, and shows
// a path left to right whatever its folders are named.
func TestWorkspacePickerBrowser(t *testing.T) {
	runBrowserFixture(t, "/", func(mux *http.ServeMux, origin string) {
		pickerFixture(t, mux, origin, "testdata/review/picker-test.js")
	})
}
