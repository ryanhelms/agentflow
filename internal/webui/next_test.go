package webui

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
)

// The React console is served beside the current one, under the same
// headers, and its page asks only this origin for files.
func TestNextConsoleIsServed(t *testing.T) {
	s := testServer(t)
	h := s.handler()
	get := func(path string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, s.origin+path, nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	page := get("/next/")
	if page.Code != http.StatusOK || !strings.HasPrefix(page.Header().Get("Content-Type"), "text/html") {
		t.Fatalf("GET /next/ = %d %s", page.Code, page.Header().Get("Content-Type"))
	}
	if csp := page.Header().Get("Content-Security-Policy"); !strings.Contains(csp, "script-src 'self'") || !strings.Contains(csp, "style-src 'self'") {
		t.Errorf("the React console is served without the console's policy: %q", csp)
	}
	if page.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store: the file names carry no hash", page.Header().Get("Cache-Control"))
	}
	body := page.Body.String()
	if !strings.Contains(body, `<div id="root">`) {
		t.Error("the page has no root element")
	}
	// The policy refuses inline scripts and styles, so the page may hold none.
	for _, inline := range []string{`<script>`, `<style`, ` style="`, ` onload=`, ` onclick=`} {
		if strings.Contains(body, inline) {
			t.Errorf("the page holds %q, which the console's policy refuses", inline)
		}
	}
	refs := regexp.MustCompile(`(?:src|href)="([^"]+)"`).FindAllStringSubmatch(body, -1)
	if len(refs) < 2 {
		t.Fatalf("the page names %d files, want its script and its stylesheet", len(refs))
	}
	for _, ref := range refs {
		if !strings.HasPrefix(ref[1], "./assets/") {
			t.Errorf("the page asks for %q: every file must be under ./assets/ of this origin", ref[1])
			continue
		}
		file := get("/next/" + strings.TrimPrefix(ref[1], "./"))
		if file.Code != http.StatusOK || file.Body.Len() == 0 {
			t.Errorf("GET %s = %d with %d bytes", ref[1], file.Code, file.Body.Len())
		}
		if strings.HasSuffix(ref[1], ".js") && !strings.Contains(file.Header().Get("Content-Type"), "javascript") {
			t.Errorf("%s is served as %q: a module script needs a JavaScript type", ref[1], file.Header().Get("Content-Type"))
		}
	}
	if other := get("/next/assets/missing.js"); other.Code != http.StatusNotFound {
		t.Errorf("a missing file = %d, want 404", other.Code)
	}
	// The api stays behind the session, whatever page asks.
	if state := get("/api/state"); state.Code != http.StatusUnauthorized {
		t.Errorf("GET /api/state without a session = %d, want 401", state.Code)
	}
}

// The embedded build never asks another host for anything: fonts and icons
// are files of the build. A stylesheet or script that names another host
// would be refused by the policy and would say where the console is used.
func TestNextConsoleAsksNoOtherHost(t *testing.T) {
	files, err := fs.Sub(nextAssets, "next")
	if err != nil {
		t.Fatal(err)
	}
	loads := regexp.MustCompile(`url\(\s*["']?(?:https?:)?//|@import\s+["']?(?:https?:)?//|fonts\.googleapis\.com|fonts\.gstatic\.com`)
	seen := 0
	err = fs.WalkDir(files, ".", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		seen++
		if !strings.HasSuffix(path, ".css") && !strings.HasSuffix(path, ".html") && !strings.HasSuffix(path, ".js") {
			return nil
		}
		data, err := fs.ReadFile(files, path)
		if err != nil {
			return err
		}
		if m := loads.Find(data); m != nil {
			t.Errorf("%s loads from another host: %q", path, m)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if seen < 3 {
		t.Fatalf("the embedded build holds %d files: run `make console`", seen)
	}
}
