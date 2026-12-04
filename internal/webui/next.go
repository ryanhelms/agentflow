package webui

import (
	"embed"
	"io/fs"
	"net/http"
)

// The React console (console/ at the repository root), built by Vite into
// next/ and committed, so building agentflow needs no Node. It is served
// under <worktree>/next/ and is the console's home: the current console
// (static/) hands a launch for the overview over to it, and keeps every
// screen that has not moved yet (docs/repository-console.md, "The new console").
//
// CI rebuilds next/ from console/ and fails when the two differ, so never
// edit a file under next/ by hand: change console/ and run `make console`.
//
//go:embed all:next
var nextAssets embed.FS

// NextConsolePath is where a worktree's console serves the React console.
const NextConsolePath = "/next/"

// nextConsole serves the embedded React build. Its files are fixed names
// under assets/, and the daemon's headers apply to them as to every file.
func nextConsole() http.Handler {
	files, _ := fs.Sub(nextAssets, "next")
	return http.StripPrefix("/next", http.FileServerFS(files))
}
