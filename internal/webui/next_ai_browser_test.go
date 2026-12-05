package webui

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"sync"
	"testing"
)

// TestNextAIPanelBrowser exercises stream updates and the panel's action requests.
func TestNextAIPanelBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/ai-panel-test.js", func(mux, worktree *http.ServeMux, s *server) {
		var mu sync.Mutex
		calls := []map[string]any{}
		for _, path := range []string{"respond", "cancel"} {
			worktree.HandleFunc("POST /api/ai/"+path, func(w http.ResponseWriter, r *http.Request) {
				if !s.authorized(r) {
					w.WriteHeader(http.StatusUnauthorized)
					return
				}
				var body map[string]any
				_ = json.NewDecoder(r.Body).Decode(&body)
				mu.Lock()
				calls = append(calls, map[string]any{"path": path, "body": body, "marker": r.Header.Get("X-Agentflow-Request")})
				mu.Unlock()
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{}`))
			})
		}
		mux.HandleFunc("GET /fixture/ai/calls", func(w http.ResponseWriter, _ *http.Request) {
			mu.Lock()
			defer mu.Unlock()
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(calls)
		})
	})
}

func TestNextAIDraftBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/ai-draft-test.js", nil)
}

func TestNextAIViewsBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/ai-views-test.js", nil)
}

// nextAIFixture installs the same scripted endpoints used by the classic AI checks.
func nextAIFixture(t *testing.T, checks string) {
	t.Helper()
	nextLiveFixture(t, checks, func(mux, worktree *http.ServeMux, s *server) {
		endpoints := &aiEndpoints{requests: []map[string]string{}, status: map[string]int{}}
		endpoints.install(mux)
		worktree.HandleFunc("POST /api/ai/respond", endpoints.serve("respond", s.authorized))
		worktree.HandleFunc("POST /api/ai/cancel", endpoints.serve("cancel", s.authorized))
		drafts := &aiDraftEndpoints{requests: []map[string]string{}, answers: map[string]aiDraftAnswer{}}
		drafts.install(t, mux)
		dir := t.TempDir()
		mux.HandleFunc("POST /fixture/phase9/shell", func(w http.ResponseWriter, r *http.Request) {
			body, _ := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<16))
			out, available, err := shellWords(r.Context(), r.URL.Query().Get("shell"), dir, string(body))
			left, _ := os.ReadDir(dir)
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{"available": available, "out": out, "failed": err != nil, "files": len(left), "home": dir})
		})
	})
}

func TestNextAIFullPanel(t *testing.T)    { nextAIFixture(t, "testdata/next/ai-full-panel-test.js") }
func TestNextAIPhase11(t *testing.T)      { nextAIFixture(t, "testdata/next/ai-phase11-test.js") }
func TestNextAITurns(t *testing.T)        { nextAIFixture(t, "testdata/next/ai-turns-test.js") }
func TestNextAIRouteConfirm(t *testing.T) { nextAIFixture(t, "testdata/next/ai-route-confirm-test.js") }
func TestNextAIFullDraft(t *testing.T)    { nextAIFixture(t, "testdata/next/ai-full-draft-test.js") }
func TestNextAIDelegate(t *testing.T)     { nextAIFixture(t, "testdata/next/ai-delegate-test.js") }
func TestNextAICompare(t *testing.T)      { nextAIFixture(t, "testdata/next/ai-compare-test.js") }
func TestNextAIHistory(t *testing.T)      { nextAIFixture(t, "testdata/next/ai-history-test.js") }
func TestNextAIReport(t *testing.T)       { nextAIFixture(t, "testdata/next/ai-report-test.js") }
