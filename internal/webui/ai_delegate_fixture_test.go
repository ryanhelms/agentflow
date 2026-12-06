package webui

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"testing"
)

// aiPhase9ConsoleFixture is the AI page's fixture (the embedded console at
// /w/first/, a scripted event stream, the fake respond and cancel
// endpoints) with one more route for the checks file:
//
//	POST /fixture/phase9/shell  read the body, the words of a line the page
//	                            quoted, back through ?shell= (bash, zsh or fish)
//
// The shell reads the words as the arguments of printf, with its home folder
// set to an empty temporary folder, whose path the answer carries as "home".
// The line is never run as a command of its own.
func aiPhase9ConsoleFixture(t *testing.T, mux *http.ServeMux, origin, checksFile string) {
	t.Helper()
	aiConsoleFixture(t, mux, origin, checksFile)
	dir := t.TempDir()
	mux.HandleFunc("POST /fixture/phase9/shell", func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<16))
		out, available, err := shellWords(r.Context(), r.URL.Query().Get("shell"), dir, string(body))
		// A word that ran as a command would leave a file behind.
		left, _ := os.ReadDir(dir)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"available": available, "out": out, "failed": err != nil, "files": len(left), "home": dir})
	})
}
