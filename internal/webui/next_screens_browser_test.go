package webui

import (
	"encoding/json"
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

// TestNextSettingsFullBrowser carries over the original console's Settings checks.
func TestNextSettingsFullBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/screens-settings-full.js", func(mux, worktree *http.ServeMux, s *server) {
		installSettingsEndpoints(t, mux, worktree, s)
	})
}

// TestNextPluginsBrowser adapts the original console's Plugins screen checks.
func TestNextPluginsBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/screens-plugins.js", nil)
}

// TestNextHarnessesBrowser carries over the original console's Harnesses checks.
func TestNextHarnessesBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/screens-harnesses.js", installHarnessesEndpoints)
}

// TestNextHarnessInstallBrowser covers installing a harness from its card:
// the dialog, the request, the streamed output and how it ends.
func TestNextHarnessInstallBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/harness-install-test.js", installHarnessesEndpoints)
}

// TestNextHarnessLogosBrowser covers the registry's mark on a harness card:
// drawn as a mask from the daemon's own icon route, never as markup, and
// only for the harnesses the state names.
func TestNextHarnessLogosBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/harness-logo-test.js", func(mux, worktree *http.ServeMux, s *server) {
		installHarnessesEndpoints(mux, worktree, s)
		worktree.HandleFunc("GET /harness-icons/{file}", harnessIcon)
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
