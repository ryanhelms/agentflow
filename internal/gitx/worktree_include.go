package gitx

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// Conditional includes outside the repository (phase 11 P9.15). A global
// or system includeIf is evaluated where git runs: listed in the primary
// checkout, a "gitdir:" or "onbranch:" condition that matches only the
// new worktree (its admin folder <common>/worktrees/<name>, or its new
// branch) is not seen, yet git worktree add checks out the new worktree
// with it. Rather than match git's patterns, the safe add counts every
// such file as included: its entries are analyzed as entries of the scope
// that names it, so a filter, hook or diff driver in it is switched off
// and a key that refuses as a direct entry refuses here too. Extra
// overrides for a file that does not match are harmless.

// maxIncludeDepth is git's own limit on nested includes.
const maxIncludeDepth = 10

// conditionalIncludes returns the entries of every file a non-local
// includeIf of es names, and of the files those include in turn, with the
// scope of the entry that names them. A missing file is skipped, as git
// skips it.
func (r runner) conditionalIncludes(ctx context.Context, dir string, es []cfgEntry) ([]cfgEntry, error) {
	type pending struct {
		from  cfgEntry
		depth int
	}
	var queue []pending
	for _, e := range es {
		if isConditionalInclude(e) {
			queue = append(queue, pending{from: e, depth: 1})
		}
	}
	seen := map[string]bool{}
	var out []cfgEntry
	for len(queue) > 0 {
		p := queue[0]
		queue = queue[1:]
		file, err := r.includePath(p.from)
		if err != nil {
			return nil, err
		}
		if file == "" || seen[resolve(file)] {
			continue
		}
		seen[resolve(file)] = true
		if p.depth > maxIncludeDepth {
			return nil, includeRefusal(p.from, "nests includes deeper than git reads")
		}
		st, err := os.Stat(file)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, includeRefusal(p.from, "names a file agentflow cannot read")
		}
		if !st.Mode().IsRegular() {
			return nil, includeRefusal(p.from, "names something other than a file")
		}
		listed, err := r.exec(ctx, dir, []string{"--no-pager", "config", "--no-includes", "--file", file, "--list", "--show-scope", "--show-origin", "-z"})
		if err != nil {
			return nil, includeRefusal(p.from, "names a file git cannot read")
		}
		got, err := parseListing([]byte(listed))
		if err != nil {
			return nil, includeRefusal(p.from, "names a file agentflow cannot parse")
		}
		for _, e := range got {
			e.Scope = p.from.Scope
			out = append(out, e)
			if isConditionalInclude(e) || isInclude(e) {
				queue = append(queue, pending{from: e, depth: p.depth + 1})
			}
		}
	}
	return out, nil
}

// isConditionalInclude: an includeIf.<condition>.path entry outside the
// repository (local and worktree includes refuse git_include already).
func isConditionalInclude(e cfgEntry) bool {
	if e.Scope == "local" || e.Scope == "worktree" || e.Scope == "command" {
		return false
	}
	sec, _, name, hasSub := e.split()
	return sec == "includeif" && hasSub && name == "path"
}

// isInclude: an include.path entry, followed inside a file that only a
// condition brings in.
func isInclude(e cfgEntry) bool {
	sec, _, name, hasSub := e.split()
	return sec == "include" && !hasSub && name == "path"
}

// includePath is the file an include entry names, as git resolves it: "~/"
// is the safe HOME, a relative path is relative to the file that holds the
// entry. "" when the entry names no file.
func (r runner) includePath(e cfgEntry) (string, error) {
	v := e.Value
	if !e.HasValue || v == "" {
		return "", nil
	}
	switch {
	case strings.HasPrefix(v, "%(prefix)/"):
		// git reads it below its own installation folder; agentflow does not
		// resolve that, so it cannot see the file.
		return "", includeRefusal(e, "starts with %(prefix)/")
	case strings.HasPrefix(v, "~/"):
		if r.env.Home == "" {
			return "", includeRefusal(e, "starts with ~ and the safe HOME is not set")
		}
		return filepath.Join(r.env.Home, v[2:]), nil
	case strings.HasPrefix(v, "~"):
		return "", includeRefusal(e, "names another account's home folder")
	case filepath.IsAbs(v):
		return filepath.Clean(v), nil
	}
	origin, ok := strings.CutPrefix(e.Origin, "file:")
	if !ok || !filepath.IsAbs(origin) {
		return "", includeRefusal(e, "is a relative path in configuration that is not a file")
	}
	return filepath.Join(filepath.Dir(origin), v), nil
}

func includeRefusal(e cfgEntry, why string) error {
	return &SafeRefusal{Code: CodeGitInclude, Message: "The git configuration's include " + Visible(e.Key) + " " + why + ", so agentflow cannot see what a new worktree would read.",
		Keys: []string{e.String()}}
}
