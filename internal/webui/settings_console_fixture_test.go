package webui

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"sync"
	"testing"
)

// settingsFixture fakes the settings endpoints. The test page queues the
// answers; it sees its own requests by wrapping fetch.
//
//	POST /fixture/settings/answer?route=preview|save|undo  queue the body as the next answer
//
// The last queued answer of a route repeats until another is queued. With
// &reset the queue is emptied first.
type settingsFixture struct {
	mu      sync.Mutex
	answers map[string][]json.RawMessage
}

func (f *settingsFixture) answer(route string) json.RawMessage {
	f.mu.Lock()
	defer f.mu.Unlock()
	queue := f.answers[route]
	if len(queue) == 0 {
		return nil
	}
	if len(queue) > 1 {
		f.answers[route] = queue[1:]
	}
	return queue[0]
}

// settingsConsoleFixture serves the console at /w/first/ with a
// scripted event stream, the fixture catalog and fake settings endpoints,
// and runs the checks file in it.
func settingsConsoleFixture(t *testing.T, mux *http.ServeMux, origin, checksFile string) {
	t.Helper()
	worktree, s := consoleFixture(t, mux, origin, checksFile, false)
	installSettingsEndpoints(t, mux, worktree, s)
}

// installSettingsEndpoints adds the fixture catalog and the fake preview,
// save and undo endpoints of the Settings page. The checks file queues
// their answers through POST /fixture/settings/answer.
func installSettingsEndpoints(t *testing.T, mux, worktree *http.ServeMux, s *server) {
	t.Helper()
	catalog, err := os.ReadFile("testdata/settings/catalog.json")
	if err != nil {
		t.Fatal(err)
	}
	fixture := &settingsFixture{answers: map[string][]json.RawMessage{}}
	// The console's own session check, as the real endpoints run it.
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
}
