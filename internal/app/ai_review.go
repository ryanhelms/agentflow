package app

// The read method of a second opinion (ADR "Phase 9 second opinion"). It
// returns the branch's changes against its base, the staged changes, the
// commits on the branch and the task, as the ac draft reads them, and
// refusals. It never stages, posts or starts anything. Untracked files are
// not read: neither diff holds them.

import (
	"context"
	"strings"
)

// ReviewFile is one changed file a review numbers as a target.
type ReviewFile struct {
	Status string // A, M, D, R or C
	// Path is the file's name as the files list shows it: the new name,
	// or "OLD -> NEW" for a move, quoted when it holds a control
	// character.
	Path string
}

// ReviewDraft is the material of a second opinion.
type ReviewDraft struct {
	Branch  DraftDiff // the branch against its base
	Staged  DraftDiff
	Files   []ReviewFile // the files of both, each once, in the order listed
	Commits string
	Task    DraftTask
	Source  string // the task provider
}

// ReviewDraftContext reads what a second opinion sends. It refuses
// no_base when the branch's base cannot be resolved and nothing_to_draft
// when neither the branch nor the index holds a change. A task is
// optional context.
func (a *App) ReviewDraftContext(ctx context.Context, git DraftGit) (*ReviewDraft, error) {
	_, from, err := a.draftBase(ctx)
	if err != nil {
		return nil, err
	}
	// One commit for both diffs, so the branch's changes and the staged ones
	// are read against the same HEAD.
	out, err := a.Repo.Git(ctx, "rev-parse", "--verify", "--quiet", "HEAD^{commit}")
	if err != nil {
		return nil, deliveryRefusal("nothing_to_draft", "The branch has no commit to review.", "Commit your work, then ask again.")
	}
	head := strings.TrimSpace(out)
	branch, err := draftRange(ctx, git, from, head)
	if err != nil {
		return nil, err
	}
	staged, err := draftRange(ctx, git, "--cached", head)
	if err != nil {
		return nil, err
	}
	if branch.Diff == "" && staged.Diff == "" {
		return nil, deliveryRefusal("nothing_to_draft", "The branch has no change to review.", "Commit or stage your work, then ask again.")
	}
	commits, err := a.draftCommits(ctx, from)
	if err != nil {
		return nil, err
	}
	d := &ReviewDraft{Branch: branch, Staged: staged, Commits: commits, Task: a.draftTask(ctx), Source: a.draftTaskSource()}
	seen := map[string]bool{}
	for _, list := range []string{branch.Files, staged.Files} {
		for _, line := range strings.Split(list, "\n") {
			status, path, ok := strings.Cut(line, " ")
			if !ok || path == "" || seen[path] {
				continue
			}
			seen[path] = true
			d.Files = append(d.Files, ReviewFile{Status: status, Path: path})
		}
	}
	return d, nil
}
