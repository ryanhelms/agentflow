//go:build !windows

package gitx

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"
)

// Phase 11 lane 11.10: P9.16 (commits held only by reflogs and pseudorefs
// are listed) and P9.18 (a bare repository inside a worktree refuses).

// looseCommit makes a commit in the worktree that no ref holds, and
// returns its full and short names.
func looseCommit(c *gcase, path, msg string) (string, string) {
	c.t.Helper()
	sha := c.setup(path, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", msg)
	return sha, c.setup(path, "rev-parse", "--short", sha)
}

func adminOf(c *gcase, path string) string {
	c.t.Helper()
	gd, _, err := PinnedDirs(path)
	if err != nil {
		c.t.Fatal(err)
	}
	return gd
}

func TestP916ReflogAndPseudorefCommitsListed(t *testing.T) {
	c, a, path := removalCase(t, "compare/aic_p916/a")
	admin := adminOf(c, path)

	// A commit reset away: only the worktree's HEAD reflog, the branch's
	// reflog and ORIG_HEAD still name it.
	c.write(filepath.Join(path, "r.txt"), "r\n")
	c.setup(path, "add", "r.txt")
	c.setup(path, "commit", "-qm", "reset away")
	reset := c.setup(path, "rev-parse", "--short", "HEAD")
	c.setup(path, "reset", "-q", "--hard", "HEAD~1")
	// A commit only MERGE_HEAD names, one only CHERRY_PICK_HEAD names, and
	// one only a reflog line names.
	merge, mergeShort := looseCommit(c, path, "merge head")
	pick, pickShort := looseCommit(c, path, "cherry pick")
	logged, loggedShort := looseCommit(c, path, "reflog only")
	c.write(filepath.Join(admin, "MERGE_HEAD"), merge+"\n")
	c.write(filepath.Join(admin, "CHERRY_PICK_HEAD"), pick+"\n")
	c.appendFile(filepath.Join(admin, "logs", "HEAD"), strings.Repeat("0", 40)+" "+logged+" t <t@example.com> 0 +0000\tplanted\n")
	// A tree (AUTO_MERGE) and a name the repository does not have list
	// nothing and block nothing.
	c.write(filepath.Join(admin, "AUTO_MERGE"), c.setup(path, "rev-parse", "HEAD^{tree}")+"\n")
	c.write(filepath.Join(admin, "FETCH_HEAD"), strings.Repeat("ab", 20)+"\t\tbranch 'x' of nowhere\n")

	plan, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{reset + " reset away", mergeShort + " merge head", pickShort + " cherry pick", loggedShort + " reflog only"} {
		if !slices.Contains(loss.Commits, want) {
			t.Errorf("Commits = %q, missing %q", loss.Commits, want)
		}
	}
	if len(loss.Commits) != 4 {
		t.Errorf("Commits = %q, want 4", loss.Commits)
	}

	// A reflog line added after the plan changes it: nothing is removed.
	late, _ := looseCommit(c, path, "late")
	c.appendFile(filepath.Join(admin, "logs", "HEAD"), strings.Repeat("0", 40)+" "+late+" t <t@example.com> 0 +0000\tlate\n")
	if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, plan); refusalCode(err) != CodeChanged {
		t.Fatalf("apply after a new reflog line: %v, want %s", err, CodeChanged)
	}
	if _, err := os.Lstat(filepath.Join(path, "a.txt")); err != nil {
		t.Fatal("the refused removal deleted the worktree")
	}
	plan, _, err = PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, plan); err != nil {
		t.Fatalf("apply: %v", err)
	}
}

// A commit a branch also reaches is not listed, from a reflog either.
func TestP916ReflogCommitOnABranchNotListed(t *testing.T) {
	c, a, path := removalCase(t, "compare/aic_p916/b")
	c.write(filepath.Join(path, "s.txt"), "s\n")
	c.setup(path, "add", "s.txt")
	c.setup(path, "commit", "-qm", "shared")
	c.setup(path, "branch", "keep", "HEAD")
	c.setup(path, "reset", "-q", "--hard", "HEAD~1")
	_, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	if len(loss.Commits) != 0 {
		t.Errorf("Commits = %q, want none", loss.Commits)
	}
}

// A link, pipe or folder where a reflog or pseudoref belongs refuses, and
// nothing is removed.
func TestP916HistoryFilesNotFollowed(t *testing.T) {
	cases := []struct {
		name string
		make func(t *testing.T, c *gcase, admin string)
	}{
		{"reflog link", func(t *testing.T, c *gcase, admin string) {
			hl := filepath.Join(admin, "logs", "HEAD")
			if err := os.Rename(hl, hl+".real"); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(hl+".real", hl); err != nil {
				t.Fatal(err)
			}
		}},
		{"logs folder link", func(t *testing.T, c *gcase, admin string) {
			logs := filepath.Join(admin, "logs")
			if err := os.Rename(logs, filepath.Join(c.D, "moved-logs")); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(filepath.Join(c.D, "moved-logs"), logs); err != nil {
				t.Fatal(err)
			}
		}},
		{"pseudoref pipe", func(t *testing.T, c *gcase, admin string) {
			_ = os.Remove(filepath.Join(admin, "ORIG_HEAD"))
			if err := syscall.Mkfifo(filepath.Join(admin, "ORIG_HEAD"), 0o600); err != nil {
				t.Fatal(err)
			}
		}},
		{"pseudoref folder", func(t *testing.T, c *gcase, admin string) {
			if err := os.Mkdir(filepath.Join(admin, "MERGE_HEAD"), 0o700); err != nil {
				t.Fatal(err)
			}
		}},
		// noLinks refuses this one before the history is read.
		{"branch reflog link", func(t *testing.T, c *gcase, admin string) {
			bl := filepath.Join(c.R, ".git", "logs", "refs", "heads", "compare", "aic_p916", "c")
			if err := os.Rename(bl, bl+".real"); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(bl+".real", bl); err != nil {
				t.Fatal(err)
			}
		}},
	}
	for _, k := range cases {
		t.Run(k.name, func(t *testing.T) {
			c, a, path := removalCase(t, "compare/aic_p916/c")
			k.make(t, c, adminOf(c, path))
			_, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
			if code := refusalCode(err); code != CodeChanged && code != CodeGitConfigUnsafe {
				t.Fatalf("plan: %v, want a refusal", err)
			}
			if _, err := os.Lstat(filepath.Join(path, "a.txt")); err != nil {
				t.Error("the refused removal deleted the worktree")
			}
		})
	}
}

func TestP918BareRepositoryRefused(t *testing.T) {
	for _, rel := range []string{"inner.git", filepath.Join("x", "y", "bare")} {
		t.Run(rel, func(t *testing.T) {
			c, a, path := removalCase(t, "compare/aic_p918/a")
			c.setup(path, "init", "-q", "--bare", filepath.Join(path, rel))
			_, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
			if refusalCode(err) != CodeNestedRepository {
				t.Fatalf("plan: %v, want %s", err, CodeNestedRepository)
			}
			if !strings.Contains(err.Error(), " "+filepath.ToSlash(rel)+" (a git directory)") {
				t.Errorf("message: %v", err)
			}
			if _, err := os.Lstat(filepath.Join(path, rel, "HEAD")); err != nil {
				t.Error("the refused removal deleted the bare repository")
			}
		})
	}
	t.Run("made between plan and apply", func(t *testing.T) {
		c, a, path := removalCase(t, "compare/aic_p918/b")
		plan, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
		if err != nil {
			t.Fatal(err)
		}
		c.setup(path, "init", "-q", "--bare", filepath.Join(path, "late"))
		if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, plan); refusalCode(err) != CodeNestedRepository {
			t.Fatalf("apply: %v", err)
		}
		if _, err := os.Lstat(filepath.Join(path, "a.txt")); err != nil {
			t.Error("the refused removal deleted the worktree")
		}
	})
}

// Many stale names cost one cat-file, not one git run each, and the
// revisions reach git log on standard input.
func TestP916ManyStaleNamesOneBatch(t *testing.T) {
	c, a, path := removalCase(t, "compare/aic_p916/d")
	admin := adminOf(c, path)
	real, short := looseCommit(c, path, "kept")
	var b strings.Builder
	for i := range 5000 {
		fmt.Fprintf(&b, "%s %040x t <t@example.com> 0 +0000\tstale\n", strings.Repeat("0", 40), i+1)
	}
	fmt.Fprintf(&b, "%s %s t <t@example.com> 0 +0000\treal\n", strings.Repeat("0", 40), real)
	c.appendFile(filepath.Join(admin, "logs", "HEAD"), b.String())
	start := time.Now()
	_, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(loss.Commits, []string{short + " kept"}) {
		t.Errorf("Commits = %q", loss.Commits)
	}
	if d := time.Since(start); d > 20*time.Second {
		t.Errorf("the plan took %s", d)
	}
}

// A rebase, cherry-pick or revert in progress refuses: its todo list names
// commits by abbreviated names.
func TestP916OperationInProgressRefuses(t *testing.T) {
	for _, dir := range []string{"rebase-merge", "rebase-apply", "sequencer"} {
		t.Run(dir, func(t *testing.T) {
			c, a, path := removalCase(t, "compare/aic_p916/e")
			_, short := looseCommit(c, path, "todo")
			c.write(filepath.Join(adminOf(c, path), dir, "git-rebase-todo"), "pick "+short+" todo\n")
			_, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
			if refusalCode(err) != CodeChanged || !strings.Contains(err.Error(), "in progress") {
				t.Fatalf("plan: %v", err)
			}
			if _, err := os.Lstat(filepath.Join(path, "a.txt")); err != nil {
				t.Error("the refused removal deleted the worktree")
			}
		})
	}
}

// A folder with HEAD and commondir is a git directory too.
func TestP918CommondirFolderRefused(t *testing.T) {
	c, a, path := removalCase(t, "compare/aic_p918/c")
	c.write(filepath.Join(path, "x", "admin", "HEAD"), "ref: refs/heads/main\n")
	c.write(filepath.Join(path, "x", "admin", "commondir"), "../..\n")
	_, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if refusalCode(err) != CodeNestedRepository || !strings.Contains(err.Error(), " x/admin (a git directory)") {
		t.Fatalf("plan: %v", err)
	}
}
