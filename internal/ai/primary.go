package ai

import (
	"context"
	"os"
	"path/filepath"
	"strings"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/gitx"
)

// RefusePrimary is the refusal of every draft in the primary checkout
// (owner answer 9, ADR "Phase 10A compatibility"), with the code phase 7
// already defines for sessions there.
func RefusePrimary() error {
	return refuse(aisession.RefusePrimaryCheckout, "Drafts run only in a task worktree, never in the primary checkout.",
		"Run agentflow start <task> --worktree and draft in the worktree it prints.")
}

// InPrimaryCheckout reports whether dir is not in a linked worktree. It
// takes git's own answer, as ai run does (the git directory is the common
// one), and the files on disk: the nearest .git above dir must be a file
// naming an admin folder <common>/worktrees/<name> whose commondir names
// <common>, and git must name the same two folders. GIT_DIR, GIT_WORK_TREE
// or GIT_COMMON_DIR in the environment can make git alone call the
// primary checkout linked, and a .git file alone can point anywhere.
// Anything it cannot read counts as the primary checkout.
func InPrimaryCheckout(ctx context.Context, dir string) bool {
	out, err := (&gitx.Repo{Dir: dir}).Git(ctx, "rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir")
	if err != nil {
		return true
	}
	lines := strings.Split(strings.TrimSpace(out), "\n")
	if len(lines) != 2 {
		return true
	}
	gitDir, common := resolved(strings.TrimSpace(lines[0])), resolved(strings.TrimSpace(lines[1]))
	if gitDir == common {
		return true
	}
	admin, diskCommon, ok := linkedOnDisk(resolved(dir))
	return !ok || admin != gitDir || diskCommon != common
}

// linkedOnDisk finds the nearest .git at or above dir and, when it is a
// linked worktree's .git file, returns its admin folder and common git
// directory as the files say.
func linkedOnDisk(dir string) (admin, common string, ok bool) {
	for d := dir; ; {
		fi, err := os.Lstat(filepath.Join(d, ".git"))
		if err == nil {
			if !fi.Mode().IsRegular() {
				return "", "", false // a folder: the primary checkout
			}
			b, err := os.ReadFile(filepath.Join(d, ".git"))
			if err != nil {
				return "", "", false
			}
			p, found := strings.CutPrefix(strings.TrimSpace(string(b)), "gitdir:")
			if !found {
				return "", "", false
			}
			admin = adminRef(d, strings.TrimSpace(p))
			c, err := os.ReadFile(filepath.Join(admin, "commondir"))
			if err != nil {
				return "", "", false // a separate git directory, not a worktree
			}
			common = adminRef(admin, strings.TrimSpace(string(c)))
			if admin == common || filepath.Dir(admin) != filepath.Join(common, "worktrees") {
				return "", "", false
			}
			return admin, common, true
		}
		parent := filepath.Dir(d)
		if parent == d {
			return "", "", false
		}
		d = parent
	}
}

// adminRef resolves p, which a git file may write relative to base.
func adminRef(base, p string) string {
	if p != "" && !filepath.IsAbs(p) {
		p = filepath.Join(base, p)
	}
	return resolved(p)
}
