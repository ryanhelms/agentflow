package webui

import (
	"bytes"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// TestNextLookBrowser pins the sizes that make a page of the React console look like the same page
// of the original console: the text, the headings, a panel, a tag, the page's margins and the icon
// rail (testdata/next/look-test.js). The pages carry the original console's own style rules
// (console/src/console/classic.css); a rule that overrides one of them fails here.
func TestNextLookBrowser(t *testing.T) { nextDemoChecks(t, 60*time.Second, "look-test.js") }

// TestNextScrollBrowser proves that every screen of the React console scrolls: with more content
// than the window holds, one part of the screen scrolls, by the mouse and by the keyboard, and
// the end of the content comes into view (testdata/next/scroll-test.js), at 1440 by 900 and
// 1280 by 800 pixels.
func TestNextScrollBrowser(t *testing.T) { nextDemoChecks(t, 180*time.Second, "scroll-test.js") }

// nextDemoChecks opens the React console on the Plugins demo's data and runs one checks file
// from testdata/next in it.
func nextDemoChecks(t *testing.T, limit time.Duration, script string) {
	t.Helper()
	demo, err := os.ReadFile("testdata/plugins/demo.js")
	if err != nil {
		t.Fatal(err)
	}
	look, err := os.ReadFile("testdata/next/" + script)
	if err != nil {
		t.Fatal(err)
	}
	checks := filepath.Join(t.TempDir(), "checks.js")
	if err := os.WriteFile(checks, bytes.Join([][]byte{reactDemo(demo), look}, []byte("\n;\n")), 0600); err != nil {
		t.Fatal(err)
	}
	runBrowserFixtureWithin(t, limit, "/w/first/next/", func(mux *http.ServeMux, origin string) {
		pluginsConsoleFixture(t, mux, origin, checks)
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
			_, _ = w.Write(bytes.Replace(page, []byte("</head>"), []byte(`<script src="/fixture/checks.js" defer></script></head>`), 1))
		})
	})
}
