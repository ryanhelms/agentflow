package webui

import (
	"embed"
	"io/fs"
	"net/http"
	"strings"
)

// The console (console/ at the repository root), built by Vite into next/
// and committed, so building agentflow needs no Node. It is served at its
// worktree's address, <worktree>/ (docs/repository-console.md).
//
// CI rebuilds next/ from console/ and fails when the two differ, so never
// edit a file under next/ by hand: change console/ and run `make console`.
//
//go:embed all:next
var nextAssets embed.FS

// formerConsolePath is where a worktree's console served the React console
// while the original console had the worktree's address. Bookmarks and open
// tabs still name it, so it redirects for good.
const formerConsolePath = "/next/"

// consoleFiles serves the embedded build. Its files are fixed names under
// assets/, and the daemon's headers apply to them as to every file.
func consoleFiles() http.Handler {
	files, _ := fs.Sub(nextAssets, "next")
	return http.FileServerFS(files)
}

// formerConsole sends an address under next/ to the same file of the
// worktree's own address. The browser keeps the fragment, so a launch link
// or a bookmarked page arrives where it pointed.
func (s *server) formerConsole(w http.ResponseWriter, r *http.Request) {
	target := s.worktreePath + strings.TrimPrefix(r.URL.Path, formerConsolePath)
	if r.URL.RawQuery != "" {
		target += "?" + r.URL.RawQuery
	}
	w.Header().Set("Location", target)
	w.WriteHeader(http.StatusPermanentRedirect)
}
