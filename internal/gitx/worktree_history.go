package gitx

import (
	"context"
	"errors"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// Commits that only the files a removal deletes still name (phase 11
// P9.16, decision D14): the worktree's reflogs and pseudorefs in its admin
// folder, and the branch's reflog in the common directory. git log reads
// none of them as a start, so they are read here and passed to it.

const (
	// maxHistoryFile caps one reflog, pseudoref or sequencer file.
	maxHistoryFile = 8 << 20
	// maxHistoryCommits caps the commits these files name. Past it the
	// removal refuses rather than list part of them.
	maxHistoryCommits = 10000
)

// pseudorefRe is git's rule for a pseudoref's name: capitals, digits and
// underscores (ORIG_HEAD, MERGE_HEAD, CHERRY_PICK_HEAD, AUTO_MERGE, ...).
var pseudorefRe = regexp.MustCompile(`^[A-Z][A-Z0-9_]*$`)

// operationDirs hold the state of a rebase, cherry-pick or revert in
// progress. Their todo lists name commits by abbreviated names, which are
// not read: a removal refuses while one exists.
var operationDirs = []string{"rebase-merge", "rebase-apply", "sequencer"}

// worktreeHistory returns, sorted and without repeats, every full commit
// name in the worktree's admin folder's pseudorefs and reflogs, and in the
// branch's reflog. A rebase, cherry-pick or revert in progress refuses. The all-zero name a reflog starts
// with is left out. A link, pipe or folder where a file is expected, a
// file over maxHistoryFile, or more than maxHistoryCommits names refuses.
func worktreeHistory(admin, common, branch string) ([]string, error) {
	seen := map[string]bool{}
	ar, err := os.OpenRoot(admin)
	if err != nil {
		return nil, historyRefusal("agentflow cannot open the worktree's folder " + Visible(admin) + ".")
	}
	defer func() { _ = ar.Close() }()
	top, err := ar.FS().(fs.ReadDirFS).ReadDir(".")
	if err != nil {
		return nil, historyRefusal("agentflow cannot read the worktree's folder " + Visible(admin) + ".")
	}
	for _, e := range top {
		name := e.Name()
		switch {
		case name != "HEAD" && pseudorefRe.MatchString(name):
			if err := historyFile(ar, name, admin, seen); err != nil {
				return nil, err
			}
		case name == "logs":
			if err := historyTree(ar, name, admin, seen); err != nil {
				return nil, err
			}
		case slices.Contains(operationDirs, name):
			return nil, &SafeRefusal{Code: CodeChanged, Message: "A rebase, cherry-pick or revert is in progress in the worktree (" + shownPath(admin, name) +
				"), and the commits it still needs are not all listed. Finish or abort it in the worktree (git rebase --abort, git cherry-pick --abort or git revert --abort), then discard again."}
		}
	}
	cr, err := os.OpenRoot(common)
	if err != nil {
		return nil, historyRefusal("agentflow cannot open the repository's folder " + Visible(common) + ".")
	}
	defer func() { _ = cr.Close() }()
	if err := historyFile(cr, path.Join("logs", "refs", "heads", branch), common, seen); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	if len(seen) > maxHistoryCommits {
		return nil, &SafeRefusal{Code: CodeGitArgs, Message: "The worktree's reflogs and pseudorefs name more than " +
			strconv.Itoa(maxHistoryCommits) + " commits, too many for agentflow to list. Remove the worktree yourself if you want it gone."}
	}
	out := make([]string, 0, len(seen))
	for s := range seen {
		out = append(out, s)
	}
	slices.Sort(out)
	return out, nil
}

// historyTree reads every file below dir in r. A link or other
// non-regular entry refuses; so does dir itself when it is not a folder.
func historyTree(r *os.Root, dir, base string, seen map[string]bool) error {
	fi, err := r.Lstat(dir)
	if err != nil {
		return historyRefusal("agentflow cannot read " + shownPath(base, dir) + ".")
	}
	if !fi.IsDir() {
		return historyRefusal(shownPath(base, dir) + " is not a folder.")
	}
	return fs.WalkDir(r.FS(), dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return historyRefusal("agentflow cannot read " + shownPath(base, p) + ".")
		}
		switch {
		case d.IsDir():
			return nil
		case d.Type().IsRegular():
			return historyFile(r, p, base, seen)
		default:
			return historyRefusal(shownPath(base, p) + " is a link or a special file, where git keeps a file.")
		}
	})
}

// historyFile adds the commit names in the regular file rel of r. A file
// that does not exist returns fs.ErrNotExist.
func historyFile(r *os.Root, rel, base string, seen map[string]bool) error {
	shown := shownPath(base, rel)
	fi, err := r.Lstat(rel)
	if errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if err != nil {
		return historyRefusal("agentflow cannot read " + shown + ".")
	}
	if !fi.Mode().IsRegular() {
		return historyRefusal(shown + " is a link, a folder or a special file, where git keeps a file.")
	}
	f, err := r.OpenFile(rel, os.O_RDONLY|openNoBlock, 0)
	if err != nil {
		return historyRefusal("agentflow cannot read " + shown + ".")
	}
	defer func() { _ = f.Close() }()
	if st, err := f.Stat(); err != nil || !st.Mode().IsRegular() || !os.SameFile(fi, st) {
		return historyRefusal(shown + " changed while agentflow read it.")
	}
	b, err := io.ReadAll(io.LimitReader(f, maxHistoryFile+1))
	if err != nil {
		return historyRefusal("agentflow cannot read " + shown + ".")
	}
	if len(b) > maxHistoryFile {
		return historyRefusal(shown + " is larger than agentflow reads.")
	}
	for _, w := range strings.Fields(string(b)) {
		if shaRe.MatchString(w) && strings.Trim(w, "0") != "" {
			seen[w] = true
		}
	}
	return nil
}

func historyRefusal(msg string) error {
	return &SafeRefusal{Code: CodeChanged, Message: msg + " It may name commits removing the worktree would lose, so nothing is removed."}
}

// shownPath is rel below base, for a message.
func shownPath(base, rel string) string { return Visible(filepath.Join(base, filepath.FromSlash(rel))) }

// commitsOf keeps the names in list that are commits or tags in the
// repository at top, with one cat-file --batch-check on standard input. A
// missing name, a tree or a blob holds no commit to lose.
func commitsOf(ctx context.Context, top string, list []string) ([]string, error) {
	if len(list) == 0 {
		return list, nil
	}
	out, err := safeGitInput(ctx, top, strings.Join(list, "\n")+"\n", "cat-file", "--batch-check")
	if err != nil {
		return nil, err
	}
	lines := strings.Split(strings.TrimSuffix(out, "\n"), "\n")
	if len(lines) != len(list) {
		return nil, &SafeRefusal{Code: CodeChanged, Message: "git cat-file gave an unexpected answer for the worktree's reflogs and pseudorefs, so nothing is removed."}
	}
	kept := list[:0:0]
	for i, l := range lines {
		f := strings.Fields(l)
		if len(f) < 2 || f[0] != list[i] {
			return nil, &SafeRefusal{Code: CodeChanged, Message: "git cat-file gave an unexpected answer for " + Visible(list[i]) + ", so nothing is removed."}
		}
		if f[1] == "commit" || f[1] == "tag" {
			kept = append(kept, list[i])
		}
	}
	return kept, nil
}
