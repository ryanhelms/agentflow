package webui

import (
	"net/http"
	"testing"
)

// pluginsConsoleFixture serves the console at /w/first/ with a scripted
// event stream and runs the checks file in it.
func pluginsConsoleFixture(t *testing.T, mux *http.ServeMux, origin, checksFile string) {
	t.Helper()
	consoleFixture(t, mux, origin, checksFile, false)
}
