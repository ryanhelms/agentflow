package webui

import (
	"embed"
	"io/fs"
	"net/http"
	"strings"
)

// The console (console/ at the repository root), built by Vite into next/
// and embedded. It is served at its worktree's address, <worktree>/
// (docs/repository-console.md).
//
// The build is output and is never committed: in git, next/ holds only an
// empty .gitkeep (so the embed pattern matches on a fresh clone), and
// `make console` fills it. A binary compiled without that build serves
// placeholder.html at every address instead of the console, so `go build`
// and the tests of other packages need no Node. Released binaries carry the
// console: the release workflow builds it before GoReleaser compiles.
//
//go:embed all:next
var nextAssets embed.FS

//go:embed placeholder.html
var consolePlaceholder []byte

// formerConsolePath is where a worktree's console served the React console
// while the original console had the worktree's address. Bookmarks and open
// tabs still name it, so it redirects for good.
const formerConsolePath = "/next/"

// consoleFiles serves the embedded build. Its files are fixed names under
// assets/, and the daemon's headers apply to them as to every file.
func consoleFiles() http.Handler {
	files, _ := fs.Sub(nextAssets, "next")
	return consoleHandler(files)
}

// consoleHandler serves files, or the placeholder page at every address when
// files holds no build (no index.html).
func consoleHandler(files fs.FS) http.Handler {
	if _, err := fs.Stat(files, "index.html"); err != nil {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusOK)
			if r.Method != http.MethodHead {
				_, _ = w.Write(consolePlaceholder)
			}
		})
	}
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
