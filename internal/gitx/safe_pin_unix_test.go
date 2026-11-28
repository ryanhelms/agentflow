//go:build !windows

package gitx

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A worktree made with worktree.useRelativePaths (git 2.48+) records
// relative paths in its .git file and its admin folder's gitdir; pinRepo
// reads them against the admin folder, not the current folder.
func TestPinRelativePathWorktree(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	rel := filepath.Join(c.D, "relwt")
	cmdOut, err := c.control(c.R, "-c", "worktree.useRelativePaths=true", "-c", "core.hooksPath="+filepath.Join(c.D, "nohooks"), "worktree", "add", "-q", "-b", "rel", rel, "HEAD")
	if err != nil {
		t.Skipf("not proven on %s: git cannot make a relative-path worktree: %v %s", gitVersionText, err, cmdOut)
	}
	if b, _ := os.ReadFile(filepath.Join(rel, ".git")); !strings.Contains(string(b), "gitdir: ..") {
		t.Skipf("not proven on %s: the worktree's .git is %q, not relative", gitVersionText, b)
	}
	admin := c.setup(rel, "rev-parse", "--absolute-git-dir")
	if b, _ := os.ReadFile(filepath.Join(admin, "gitdir")); filepath.IsAbs(strings.TrimSpace(string(b))) {
		t.Skipf("not proven on %s: the admin gitdir %q is absolute", gitVersionText, b)
	}
	out, err := SafeGit(c.ctx, rel, "rev-parse", "--show-toplevel")
	if err != nil || resolve(strings.TrimSpace(out)) != resolve(rel) {
		t.Fatalf("SafeGit in a relative-path worktree: %q %v", out, err)
	}
	if _, err := SafeDiffDetail(c.ctx, rel, c.sha, nil); err != nil {
		t.Errorf("SafeDiffDetail: %v", err)
	}
	// A compare-style add and remove next to it.
	a, path := addSafe(t, c, "compare/aic_rel/fake")
	rp, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, rp); err != nil {
		t.Fatal(err)
	}
	// And a removal of a worktree whose paths were made relative.
	a2, path2 := addSafe(t, c, "delegate/aid_rel")
	if out, err := c.control(path2, "-c", "core.hooksPath="+filepath.Join(c.D, "nohooks"), "worktree", "repair", "--relative-paths"); err != nil {
		t.Skipf("not proven on %s: worktree repair --relative-paths: %v %s", gitVersionText, err, out)
	}
	rp2, _, err := PlanSafeRemove(c.ctx, c.R, path2, a2.Branch)
	if err != nil {
		t.Fatalf("plan for a relative-path worktree: %v", err)
	}
	if err := ApplySafeRemove(c.ctx, c.R, path2, a2.Branch, rp2); err != nil {
		t.Fatal(err)
	}
}

// A submodule checkout and a --separate-git-dir clone have a .git file that
// names no linked worktree's folder: refused, with the fix.
func TestPinUnsupportedCheckouts(t *testing.T) {
	want := func(t *testing.T, err error) {
		t.Helper()
		if refusalCode(err) != CodeGitConfig || !strings.Contains(err.Error(), "agentflow supports only a checkout whose .git is a folder, or a linked worktree of one: run it from such a checkout.") {
			t.Errorf("got %v", err)
		}
	}
	t.Run("separate git dir", func(t *testing.T) {
		c := newCase(t)
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		sep := filepath.Join(c.D, "sep")
		c.setup("", "clone", "-q", "--no-local", "--separate-git-dir", filepath.Join(c.D, "sep.git"), c.R, sep)
		_, err := SafeGit(c.ctx, sep, "rev-parse", "--show-toplevel")
		want(t, err)
	})
	t.Run("submodule", func(t *testing.T) {
		c := newCase(t)
		sub := filepath.Join(c.D, "subsrc")
		c.setup("", "init", "-q", "-b", "main", sub)
		c.write(filepath.Join(sub, "s.txt"), "s\n")
		c.setup(sub, "add", "-A")
		c.setup(sub, "commit", "-qm", "s")
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		c.setup(c.R, "submodule", "-q", "add", sub, "sub")
		_, err := SafeGit(c.ctx, filepath.Join(c.R, "sub"), "rev-parse", "--show-toplevel")
		want(t, err)
	})
}
