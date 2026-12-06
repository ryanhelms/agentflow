package webui

import (
	"io"
	"net/http"
	"os"
	"sync/atomic"
	"testing"
)

// Exercise the console's stream reader (console/src/console/events, built as
// next/assets/event-worker.js) on its own: frame parsing, the snapshot
// store, and the SharedWorker and per-tab streams against a scripted
// stream: live, reconnecting after a
// dropped stream, resync after lost events, a session that ends and is
// renewed, and tabs that share one stream.
func TestNextEventStreamBrowser(t *testing.T) {
	requireConsoleBuild(t)
	reader, err := nextAssets.ReadFile("next/assets/event-worker.js")
	if err != nil {
		t.Fatal(err)
	}
	streamReaderFixture(t, "testdata/event-worker-test.js", reader)
}

// streamReaderFixture serves a bare page at /w/first/ with the stream reader
// as /w/first/event-worker.js and the checks file, against a scripted stream.
func streamReaderFixture(t *testing.T, checksFile string, reader []byte) {
	t.Helper()
	runBrowserFixture(t, "/w/first/", func(mux *http.ServeMux, _ string) {
		checks, err := os.ReadFile(checksFile)
		if err != nil {
			t.Fatal(err)
		}
		routes := map[string][]byte{"/checks.js": checks, "/w/first/event-worker.js": reader}
		var token atomic.Value
		token.Store("good")
		stream := newScriptedStream(func(r *http.Request) bool {
			return r.Header.Get("Authorization") == "Bearer "+token.Load().(string)
		})
		stream.install(mux)
		mux.HandleFunc("GET /w/first/api/events", stream.events)
		mux.HandleFunc("POST /fixture/stream/token", func(w http.ResponseWriter, r *http.Request) {
			token.Store(r.URL.Query().Get("value"))
			w.WriteHeader(http.StatusNoContent)
		})
		mux.HandleFunc("GET /w/first/{$}", func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = io.WriteString(w, `<!doctype html><html><body><script src="event-worker.js"></script><script src="/checks.js"></script></body></html>`)
		})
		for route, script := range routes {
			mux.HandleFunc("GET "+route, func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "application/javascript")
				_, _ = w.Write(script)
			})
		}
	})
}
