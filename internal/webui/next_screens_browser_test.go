package webui

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"sync/atomic"
	"testing"
)

// Settings receives its values from the stream and loads the catalog on opening.
func TestNextSettingsBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/screens-settings.js", func(_ *http.ServeMux, worktree *http.ServeMux, _ *server) {
		worktree.HandleFunc("GET /api/settings/catalog", func(w http.ResponseWriter, _ *http.Request) {
			data, err := os.ReadFile("testdata/settings/catalog.json")
			if err != nil {
				t.Error(err)
				http.Error(w, "catalog unavailable", 500)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write(data)
		})
		worktree.HandleFunc("POST /api/settings/preview", func(w http.ResponseWriter, r *http.Request) {
			var body struct {
				Edits []struct {
					ID    string `json:"id"`
					Value any    `json:"value"`
				} `json:"edits"`
			}
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				http.Error(w, err.Error(), 400)
				return
			}
			changes := make([]map[string]any, 0, len(body.Edits))
			for index, edit := range body.Edits {
				changes = append(changes, map[string]any{"id": edit.ID, "edit": index, "before": map[string]any{"set": false}, "after": map[string]any{"set": true, "json": edit.Value}})
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{"status": "ok", "changes": changes, "diagnostics": []any{}, "confirm": []any{}})
		})
	})
}

// TestNextSettingsFullBrowser carries over the classic Settings checks.
func TestNextSettingsFullBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/screens-settings-full.js", func(mux, worktree *http.ServeMux, s *server) {
		catalog, err := os.ReadFile("testdata/settings/catalog.json")
		if err != nil {
			t.Fatal(err)
		}
		fixture := &settingsFixture{answers: map[string][]json.RawMessage{}}
		refused := func(w http.ResponseWriter, r *http.Request) bool {
			if s.authorized(r) {
				return false
			}
			problem(w, http.StatusUnauthorized, "fixture session ended")
			return true
		}
		worktree.HandleFunc("GET /api/settings/catalog", func(w http.ResponseWriter, r *http.Request) {
			if refused(w, r) {
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write(catalog)
		})
		for _, route := range []string{"preview", "save", "undo"} {
			worktree.HandleFunc("POST /api/settings/"+route, func(w http.ResponseWriter, r *http.Request) {
				if refused(w, r) {
					return
				}
				body := fixture.answer(route)
				if body == nil {
					problem(w, http.StatusServiceUnavailable, "no fixture answer for "+route)
					return
				}
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write(body)
			})
		}
		mux.HandleFunc("POST /fixture/settings/answer", func(w http.ResponseWriter, r *http.Request) {
			body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
			if err != nil || !json.Valid(body) {
				http.Error(w, "invalid fixture answer", http.StatusBadRequest)
				return
			}
			route := r.URL.Query().Get("route")
			fixture.mu.Lock()
			if r.URL.Query().Has("reset") {
				fixture.answers[route] = nil
			}
			fixture.answers[route] = append(fixture.answers[route], body)
			fixture.mu.Unlock()
			w.WriteHeader(http.StatusNoContent)
		})
	})
}

// TestNextPluginsBrowser adapts the classic Plugins screen checks.
func TestNextPluginsBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/screens-plugins.js", nil)
}

// TestNextHarnessesBrowser carries over the classic Harnesses checks.
func TestNextHarnessesBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/screens-harnesses.js", func(mux, worktree *http.ServeMux, s *server) {
		endpoints := &harnessesEndpoints{requests: []map[string]string{}, status: map[string]int{}}
		endpoints.install(mux)
		worktree.HandleFunc("POST /api/harnesses/probe", endpoints.serve("probe", s.authorized))
		worktree.HandleFunc("POST /api/harnesses/check", endpoints.serve("check", s.authorized))
	})
}

// TestNextSettingsConnectionsAndRetryBrowser covers catalog recovery and readiness.
func TestNextSettingsConnectionsAndRetryBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/screens-settings-connections.js", func(_ *http.ServeMux, worktree *http.ServeMux, s *server) {
		var calls atomic.Int32
		worktree.HandleFunc("GET /api/settings/catalog", func(w http.ResponseWriter, r *http.Request) {
			if !s.authorized(r) {
				problem(w, http.StatusUnauthorized, "fixture session ended")
				return
			}
			if calls.Add(1) == 1 {
				problem(w, http.StatusServiceUnavailable, "fixture catalog unavailable")
				return
			}
			data, err := os.ReadFile("testdata/settings/catalog.json")
			if err != nil {
				t.Error(err)
				http.Error(w, "catalog unavailable", 500)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write(data)
		})
		worktree.HandleFunc("POST /api/readiness", func(w http.ResponseWriter, r *http.Request) {
			if !s.authorized(r) {
				problem(w, http.StatusUnauthorized, "fixture session ended")
				return
			}
			reply(w, http.StatusOK, map[string]any{"ready": true, "requirements": []map[string]any{{"role": "code_hosting", "provider": "github", "ready": true, "detail": "Fixture ready"}}})
		})
	})
}
