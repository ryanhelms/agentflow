//go:build !windows

package gitx

import (
	"crypto/sha1"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// Regression tests for the third security review of safe git (findings 1
// to 4). Each plants what the reviewer planted, shows with a control run
// that plain git is affected where git's behaviour allows it, and asserts
// the rule.

// plantAll configures a program for everything log, diff, status,
// cat-file and for-each-ref might start, a signed commit and a signed tag,
// and leaves a.txt changed.
func plantAll(c *gcase) string {
	gpg := c.mk("gpg")
	c.write(".gitattributes", "* diff=x filter=f\n")
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	tree := c.setup(c.R, "rev-parse", "HEAD^{tree}")
	body := "tree " + tree + "\nparent " + c.sha + "\nauthor t <t@example.com> 0 +0000\ncommitter t <t@example.com> 0 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n xx\n -----END PGP SIGNATURE-----\n\nsigned\n"
	c.write(filepath.Join(c.D, "cobj"), body)
	sc := c.setup(c.R, "hash-object", "-t", "commit", "-w", filepath.Join(c.D, "cobj"))
	c.setup(c.R, "update-ref", "refs/heads/main", sc)
	c.sha = sc
	tag := "object " + sc + "\ntype commit\ntag v1\ntagger t <t@example.com> 0 +0000\n\nmsg\n-----BEGIN PGP SIGNATURE-----\n\nxx\n-----END PGP SIGNATURE-----\n"
	c.write(filepath.Join(c.D, "tagobj"), tag)
	to := c.setup(c.R, "hash-object", "-t", "tag", "-w", filepath.Join(c.D, "tagobj"))
	c.setup(c.R, "update-ref", "refs/tags/v1", to)
	for _, kv := range [][2]string{
		{"gpg.program", gpg}, {"format.pretty", "%h %G? %GS"}, {"log.showSignature", "true"},
		{"diff.x.textconv", c.mk("textconv")}, {"diff.x.command", c.mk("drvcmd")}, {"diff.external", c.mk("extdiff")},
		{"core.pager", c.mk("pager")}, {"pager.log", c.mk("pager")}, {"pager.diff", c.mk("pager")},
		{"filter.f.clean", c.mk("clean")}, {"filter.f.smudge", c.mk("smudge")},
		{"pretty.h", "%G?"},
	} {
		c.setup(c.R, "config", kv[0], kv[1])
	}
	c.write("a.txt", "changed\n")
	_ = os.Chmod(filepath.Join(c.R, "a.txt"), 0o755)
	return sc
}

// plantPathFalse puts a "false" first on PATH that leaves a marker, so a
// signing program set to the bare name "false" would run it.
func plantPathFalse(c *gcase) {
	pdir := filepath.Join(c.D, "pathdir")
	if err := os.MkdirAll(pdir, 0o755); err != nil {
		c.t.Fatal(err)
	}
	script := fmt.Sprintf("#!/bin/sh\ntouch %q\nexit 1\n", filepath.Join(c.M, "PATHfalse"))
	if err := os.WriteFile(filepath.Join(pdir, "false"), []byte(script), 0o755); err != nil {
		c.t.Fatal(err)
	}
	c.env.PATH = append([]string{pdir}, c.env.PATH...)
	c.ctx = WithSafeEnv(c.ctx, c.env)
}

// Finding 1: log without --format used the repository's format.pretty,
// whose %G? ran gpg.program; gpg.program=false found "false" on PATH.
func TestR3LogFormatPretty(t *testing.T) {
	c := newCase(t)
	sc := plantAll(c)
	plantPathFalse(c)
	c.clearMarkers()
	_, _ = c.control(c.R, "log", "-1", sc)
	control := c.markers()
	c.clearMarkers()
	_, _ = c.control(c.R, "-c", "gpg.program=false", "log", "-1", sc)
	pathControl := c.markers()
	c.clearMarkers()
	for _, a := range [][]string{{"log", "-1"}, {"log", "-1", sc}, {"log", "-1", "-p", sc}, {"log", "-p", "-z"}} {
		if _, err := SafeGit(c.ctx, c.R, a...); refusalCode(err) != CodeGitArgs {
			t.Errorf("%v without a format: %v, want %s", a, err, CodeGitArgs)
		}
	}
	for _, a := range [][]string{
		{"log", "-1", "--format=%h %s", sc}, {"log", "-1", "-p", "--format=%h %s", sc}, {"log", "-p", "-z", "--format=%h"},
		{"log", "-1", "--format=%B", "v1"}, {"log", "--format=%h %s", "--branches"}, {"log", "-1", "--format=%cI", sc},
		{"diff", "--stat"}, {"diff", "--numstat"}, {"diff", "--stat", sc}, {"diff", "--cached", "--stat"}, {"diff", "--name-status", sc},
		{"status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored=traditional"},
		{"cat-file", "-p", "v1"}, {"cat-file", "-p", sc}, {"cat-file", "-p", "HEAD:a.txt"},
		{"for-each-ref"}, {"for-each-ref", "--format=%(refname) %(subject)"},
		{"rev-list", "--count", "HEAD"}, {"ls-files", "-s", "-z"}, {"ls-files", "-v", "-s", "-z"}, {"ls-tree", "-r", "-z", "HEAD"},
	} {
		c.clearMarkers()
		if _, err := SafeGit(c.ctx, c.R, a...); err != nil {
			t.Errorf("%v: %v", a, err)
		}
		if m := c.markers(); len(m) > 0 {
			t.Errorf("%v ran %v", a, m)
		}
	}
	c.proven("format.pretty with %G?", control, "gpg")
	c.proven("gpg.program=false found on PATH", pathControl, "PATHfalse")
}

// Finding 1, each signature format: the planted "false" on PATH never runs
// from a read agentflow makes.
func TestR3SignatureFormatsPathFalse(t *testing.T) {
	for _, format := range []string{"openpgp", "ssh", "x509"} {
		t.Run(format, func(t *testing.T) {
			c := newCase(t)
			c.write("a.txt", "hi\n")
			c.commitAll("init")
			tree := c.setup(c.R, "rev-parse", "HEAD^{tree}")
			sig := map[string]string{
				"openpgp": "-----BEGIN PGP SIGNATURE-----\n \n xx\n -----END PGP SIGNATURE-----",
				"ssh":     "-----BEGIN SSH SIGNATURE-----\n xx\n -----END SSH SIGNATURE-----",
				"x509":    "-----BEGIN SIGNED MESSAGE-----\n xx\n -----END SIGNED MESSAGE-----",
			}[format]
			body := "tree " + tree + "\nauthor t <t@example.com> 0 +0000\ncommitter t <t@example.com> 0 +0000\ngpgsig " + sig + "\n\nsigned\n"
			c.write(filepath.Join(c.D, "cobj"), body)
			sc := c.setup(c.R, "hash-object", "-t", "commit", "-w", filepath.Join(c.D, "cobj"))
			c.setup(c.R, "config", "format.pretty", "%G?")
			c.setup(c.R, "config", "gpg.format", format)
			if format == "ssh" {
				c.write(filepath.Join(c.D, "allowed"), "t@t ssh-ed25519 AAAA\n")
				c.setup(c.R, "config", "gpg.ssh.allowedSignersFile", filepath.Join(c.D, "allowed"))
			}
			plantPathFalse(c)
			c.clearMarkers()
			key := map[string]string{"openpgp": "gpg.program", "ssh": "gpg.ssh.program", "x509": "gpg.x509.program"}[format]
			_, _ = c.control(c.R, "-c", key+"=false", "log", "-1", "--format=%G?", sc)
			control := c.markers()
			c.clearMarkers()
			for _, a := range [][]string{{"log", "-1", "--format=%h %s", sc}, {"log", "-1", "--format=%B", sc}, {"cat-file", "-p", sc}} {
				if _, err := SafeGit(c.ctx, c.R, a...); err != nil {
					t.Errorf("%v: %v", a, err)
				}
			}
			c.expectNoMarkers("reads of a " + format + " signed commit")
			c.proven(key+"=false found on PATH", control, "PATHfalse")
		})
	}
}

// removalCase makes a repository with a.txt and an ignored build/, and a
// worktree added through the safe add.
func removalCase(t *testing.T, branch string) (*gcase, SafeAdd, string) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.write(".gitignore", "build/\n")
	c.commitAll("init")
	a, path := addSafe(t, c, branch)
	return c, a, path
}

// Findings 2 to 4: a loss made between plan and apply that the plan did not
// show refuses changed or the new refusal, and nothing is removed.
func TestR3HiddenLossRefused(t *testing.T) {
	cases := []struct {
		name   string
		before func(c *gcase, path string)
		change func(c *gcase, path string)
		want   string
	}{
		{name: "assume-unchanged edit", want: CodeChanged, change: func(c *gcase, path string) {
			c.setup(path, "update-index", "--assume-unchanged", "a.txt")
			c.write(filepath.Join(path, "a.txt"), "hidden edit\n")
		}},
		{name: "skip-worktree edit", want: CodeChanged, change: func(c *gcase, path string) {
			c.setup(path, "update-index", "--skip-worktree", "a.txt")
			c.write(filepath.Join(path, "a.txt"), "hidden edit\n")
		}},
		{name: "a nested repository made after the plan", want: CodeNestedRepository, change: func(c *gcase, path string) {
			c.setup(path, "init", "-q", filepath.Join(path, "nested"))
			c.write(filepath.Join(path, "nested", "work.go"), "x\n")
		}},
		{name: "a commit held only by refs/worktree", want: CodeChanged, change: func(c *gcase, path string) {
			c.write(filepath.Join(path, "w.txt"), "w\n")
			c.setup(path, "add", "w.txt")
			c.setup(path, "commit", "-qm", "kept by a worktree ref")
			c.setup(path, "update-ref", "refs/worktree/keep", c.setup(path, "rev-parse", "HEAD"))
			c.setup(path, "reset", "-q", "--hard", "HEAD~1")
		}},
		{name: "a commit held only by refs/bisect", want: CodeChanged, change: func(c *gcase, path string) {
			c.write(filepath.Join(path, "w.txt"), "w\n")
			c.setup(path, "add", "w.txt")
			c.setup(path, "commit", "-qm", "kept by a bisect ref")
			c.setup(path, "update-ref", "refs/bisect/bad", c.setup(path, "rev-parse", "HEAD"))
			c.setup(path, "reset", "-q", "--hard", "HEAD~1")
		}},
		{name: "a commit on a detached HEAD", want: CodeChanged, change: func(c *gcase, path string) {
			c.setup(path, "checkout", "-q", "--detach")
			c.write(filepath.Join(path, "w.txt"), "w\n")
			c.setup(path, "add", "w.txt")
			c.setup(path, "commit", "-qm", "on a detached HEAD")
		}},
	}
	for i, k := range cases {
		t.Run(k.name, func(t *testing.T) {
			c, a, path := removalCase(t, fmt.Sprintf("delegate/aid_r3_%d", i))
			if k.before != nil {
				k.before(c, path)
			}
			rp, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
			if err != nil {
				t.Fatal(err)
			}
			k.change(c, path)
			err = ApplySafeRemove(c.ctx, c.R, path, a.Branch, rp)
			if refusalCode(err) != k.want {
				t.Fatalf("apply: %v, want %s", err, k.want)
			}
			if _, err := os.Lstat(filepath.Join(path, "a.txt")); err != nil {
				t.Errorf("the refused removal deleted the worktree: %v", err)
			}
			if got := c.setup(c.R, "rev-parse", "--verify", "refs/heads/"+a.Branch); got != rp.Tip {
				t.Errorf("the branch moved to %s", got)
			}
		})
	}
}

// Finding 2: a hidden edit is listed in Loss.Changed with its mark, in
// loss_sha256; an unedited hidden path and an absent skip-worktree path
// (a sparse checkout) are not.
func TestR3HiddenEditsListed(t *testing.T) {
	c, a, path := removalCase(t, "delegate/aid_r3_h")
	c.write(filepath.Join(path, "b.txt"), "b\n")
	c.write(filepath.Join(path, "c.txt"), "c\n")
	c.write(filepath.Join(path, "d.txt"), "d\n")
	c.setup(path, "add", "b.txt", "c.txt", "d.txt")
	c.setup(path, "commit", "-qm", "more")
	before, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	c.setup(path, "update-index", "--assume-unchanged", "a.txt", "c.txt")
	c.setup(path, "update-index", "--skip-worktree", "b.txt", "d.txt")
	c.write(filepath.Join(path, "a.txt"), "edit\n")
	c.write(filepath.Join(path, "b.txt"), "edit\n")
	if err := os.Remove(filepath.Join(path, "d.txt")); err != nil {
		t.Fatal(err)
	}
	if out := c.setup(path, "status", "--porcelain"); out != "" {
		t.Fatalf("status shows %q; the test needs edits status hides", out)
	}
	plan, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"a.txt (hidden from git status: assume-unchanged)", "b.txt (hidden from git status: skip-worktree)"}
	if !slices.Equal(loss.Changed, want) {
		t.Errorf("Changed = %q, want %q", loss.Changed, want)
	}
	if plan.LossSHA256 == before.LossSHA256 {
		t.Error("loss_sha256 does not bind the hidden edits")
	}
	if !strings.Contains(plan.Notes[0], "loses 2 changed") {
		t.Errorf("note: %q", plan.Notes[0])
	}
}

// Finding 2: a hidden symbolic link that now points elsewhere is an edit.
func TestR3HiddenSymlinkEdit(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	if err := os.Symlink("a.txt", filepath.Join(c.R, "l")); err != nil {
		t.Fatal(err)
	}
	c.commitAll("init")
	a, path := addSafe(t, c, "delegate/aid_r3_l")
	c.setup(path, "update-index", "--assume-unchanged", "l")
	if _, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch); err != nil || len(loss.Changed) != 0 {
		t.Fatalf("an unchanged link: %v %q", err, loss.Changed)
	}
	if err := os.Remove(filepath.Join(path, "l")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("elsewhere", filepath.Join(path, "l")); err != nil {
		t.Fatal(err)
	}
	_, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(loss.Changed, []string{"l (hidden from git status: assume-unchanged)"}) {
		t.Errorf("Changed = %q", loss.Changed)
	}
}

// Finding 2: a local core.checkStat=minimal and core.trustctime=false let
// status miss a same-size edit with the old mtime; the -c list sets them back.
func TestR3CheckStatOverride(t *testing.T) {
	c, a, path := removalCase(t, "delegate/aid_r3_s")
	c.setup(path, "config", "core.checkStat", "minimal")
	c.setup(path, "config", "core.trustctime", "false")
	f := filepath.Join(path, "a.txt")
	old := time.Unix(1577836800, 0)
	if err := os.Chtimes(f, old, old); err != nil {
		t.Fatal(err)
	}
	// The index entry holds the old mtime and today's ctime; the edit a
	// while later keeps the size and the mtime, so only ctime differs.
	c.setup(path, "update-index", "--refresh")
	time.Sleep(1100 * time.Millisecond)
	if err := os.WriteFile(f, []byte("ho\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(f, old, old); err != nil {
		t.Fatal(err)
	}
	ctl, _ := c.control(path, "status", "--porcelain")
	_, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(loss.Changed, []string{"a.txt"}) {
		t.Errorf("Changed = %q", loss.Changed)
	}
	if strings.TrimSpace(ctl) != "" {
		t.Skipf("not proven on %s: plain status saw the edit (%q) despite core.checkStat=minimal and core.trustctime=false", gitVersionText, ctl)
	}
}

// Finding 3: a nested repository, a gitlink folder holding .git or a .git
// in another case refuses at plan, names the path and deletes nothing; an
// uninitialised submodule folder does not refuse.
func TestR3NestedRepository(t *testing.T) {
	cases := []struct {
		name, want string
		make       func(c *gcase, path string)
	}{
		{name: "untracked nested repository", want: "nested", make: func(c *gcase, path string) {
			c.setup(path, "init", "-q", filepath.Join(path, "nested"))
		}},
		{name: "deep nested repository", want: "x/y/nested", make: func(c *gcase, path string) {
			c.setup(path, "init", "-q", filepath.Join(path, "x", "y", "nested"))
		}},
		{name: "a .GIT file", want: "odd", make: func(c *gcase, path string) {
			c.write(filepath.Join(path, "odd", ".GIT"), "gitdir: /nowhere\n")
		}},
		{name: "a .git link", want: "ln", make: func(c *gcase, path string) {
			if err := os.MkdirAll(filepath.Join(path, "ln"), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(filepath.Join(c.R, ".git"), filepath.Join(path, "ln", ".git")); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "gitlink folder", want: "sub", make: func(c *gcase, path string) {
			inner := filepath.Join(path, "sub")
			c.setup(path, "init", "-q", inner)
			c.write(filepath.Join(inner, "s.txt"), "s\n")
			c.setup(inner, "add", "s.txt")
			c.setup(inner, "commit", "-qm", "inner")
			c.setup(path, "add", "sub")
			c.setup(path, "commit", "-qm", "add gitlink")
		}},
	}
	for i, k := range cases {
		t.Run(k.name, func(t *testing.T) {
			c, a, path := removalCase(t, fmt.Sprintf("delegate/aid_r3_n%d", i))
			k.make(c, path)
			_, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
			if refusalCode(err) != CodeNestedRepository {
				t.Fatalf("plan: %v, want %s", err, CodeNestedRepository)
			}
			if !strings.Contains(err.Error(), " "+k.want+" ") || !strings.Contains(err.Error(), "remove the worktree yourself") {
				t.Errorf("message: %v", err)
			}
			if _, err := os.Lstat(filepath.Join(path, "a.txt")); err != nil {
				t.Error("the refused removal deleted the worktree")
			}
		})
	}
	t.Run("a repository made between plan and apply", func(t *testing.T) {
		c, a, path := removalCase(t, "delegate/aid_r3_na")
		rp, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
		if err != nil {
			t.Fatal(err)
		}
		c.setup(path, "init", "-q", filepath.Join(path, "late"))
		if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, rp); refusalCode(err) != CodeNestedRepository {
			t.Fatalf("apply: %v", err)
		}
	})
	t.Run("an uninitialised submodule folder", func(t *testing.T) {
		c, a, path := removalCase(t, "delegate/aid_r3_nu")
		if err := os.MkdirAll(filepath.Join(path, "sub"), 0o755); err != nil {
			t.Fatal(err)
		}
		c.write(filepath.Join(path, "git.txt"), ".git is only a name here\n")
		rp, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
		if err != nil {
			t.Fatal(err)
		}
		if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, rp); err != nil {
			t.Fatal(err)
		}
	})
}

func TestIsDotGit(t *testing.T) {
	for _, n := range []string{".git", ".GIT", ".Git", ".g\u200cit", "\ufeff.git", ".git.", ".git ", "GIT~1", "git~1"} {
		if !isDotGit(n) {
			t.Errorf("%q is not .git", n)
		}
	}
	for _, n := range []string{"git", ".gitignore", ".gitattributes", "..git", ".git2", "a.git", "git~2"} {
		if isDotGit(n) {
			t.Errorf("%q is .git", n)
		}
	}
}

// Finding 4: commits held only by the worktree's own refs or its detached
// HEAD are listed; ones a branch also reaches are not.
func TestR3WorktreeRefsListed(t *testing.T) {
	c, a, path := removalCase(t, "delegate/aid_r3_w")
	commit := func(msg string) string {
		c.write(filepath.Join(path, msg+".txt"), msg+"\n")
		c.setup(path, "add", msg+".txt")
		c.setup(path, "commit", "-qm", msg)
		return c.setup(path, "rev-parse", "--short", "HEAD")
	}
	w := commit("wt")
	c.setup(path, "update-ref", "refs/worktree/keep", "HEAD")
	c.setup(path, "reset", "-q", "--hard", "HEAD~1")
	b := commit("bisect")
	c.setup(path, "update-ref", "refs/bisect/bad", "HEAD")
	c.setup(path, "reset", "-q", "--hard", "HEAD~1")
	// A commit another branch also reaches is not lost.
	commit("shared")
	c.setup(path, "update-ref", "refs/worktree/shared", "HEAD")
	c.setup(path, "branch", "other", "HEAD")
	c.setup(path, "reset", "-q", "--hard", "HEAD~1")
	_, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{b + " bisect", w + " wt"}; !slices.Equal(loss.Commits, want) {
		t.Errorf("Commits = %q, want %q", loss.Commits, want)
	}
	// A detached HEAD is no longer the worktree agentflow created: the
	// plan refuses before anything is listed or removed.
	c.setup(path, "checkout", "-q", "--detach")
	if _, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch); refusalCode(err) != CodeChanged {
		t.Errorf("detached HEAD: %v, want %s", err, CodeChanged)
	}
}

// rewriteIndexSHA gives path's entry in a version 2 index the object name
// old, keeping its stat data, and fixes the checksum: what a same-user
// process can write so status sees an edited file as clean.
func rewriteIndexSHA(t *testing.T, index, path string, old []byte) {
	t.Helper()
	b, err := os.ReadFile(index)
	if err != nil {
		t.Fatal(err)
	}
	if string(b[:4]) != "DIRC" || b[7] != 2 || len(old) != 20 {
		t.Skipf("not proven: the crafted entry needs a version 2 index with SHA-1 names (index version %d)", b[7])
	}
	i := strings.Index(string(b), path+"\x00")
	if i < 62 {
		t.Fatal("entry not found")
	}
	entry := i - 62 // the name starts 62 bytes into the entry, the object name at 40
	copy(b[entry+40:entry+60], old)
	sum := sha1.Sum(b[:len(b)-20])
	copy(b[len(b)-20:], sum[:])
	if err := os.WriteFile(index, b, 0o600); err != nil {
		t.Fatal(err)
	}
	future := time.Now().Add(10 * time.Second)
	if err := os.Chtimes(index, future, future); err != nil {
		t.Fatal(err)
	}
}

// Re-review 4: an index crafted so status sees an edited file as clean.
// The fresh-index status lists the edit, so apply refuses changed.
func TestR4CraftedIndexStat(t *testing.T) {
	c, a, path := removalCase(t, "delegate/aid_r4_c")
	rp, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	old, _ := hex.DecodeString(c.setup(path, "rev-parse", "HEAD:a.txt"))
	time.Sleep(1100 * time.Millisecond)
	c.write(filepath.Join(path, "a.txt"), "hidden edit\n")
	c.setup(path, "add", "a.txt")
	rewriteIndexSHA(t, filepath.Join(c.setup(path, "rev-parse", "--absolute-git-dir"), "index"), "a.txt", old)
	if st, _ := c.control(path, "status", "--porcelain"); strings.TrimSpace(st) != "" {
		t.Skipf("not proven on %s: plain status still sees the edit (%q)", gitVersionText, st)
	}
	_, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"a.txt (hidden from git status: the index says it is unchanged)"}; !slices.Equal(loss.Changed, want) {
		t.Errorf("Changed = %q, want %q", loss.Changed, want)
	}
	if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, rp); refusalCode(err) != CodeChanged {
		t.Fatalf("apply: %v, want %s", err, CodeChanged)
	}
	if _, err := os.Lstat(filepath.Join(path, "a.txt")); err != nil {
		t.Error("the refused removal deleted the worktree")
	}
}

// Re-review 4: a sparse checkout's absent files and an eol=crlf file are
// no loss, and the plan writes nothing in the repository.
func TestR4FreshIndexNoFalseLoss(t *testing.T) {
	t.Run("sparse checkout", func(t *testing.T) {
		c := newCase(t)
		c.write("keep/a.txt", "a\n")
		c.write("drop/b.txt", "b\n")
		c.commitAll("init")
		a, path := addSafe(t, c, "delegate/aid_r4_s")
		c.setup(path, "sparse-checkout", "set", "--no-cone", "/keep/")
		if _, err := os.Lstat(filepath.Join(path, "drop", "b.txt")); err == nil {
			t.Fatal("the sparse checkout left drop/b.txt")
		}
		_, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
		if err != nil {
			t.Fatal(err)
		}
		if len(loss.Changed) != 0 || len(loss.Untracked) != 0 {
			t.Errorf("loss = %+v", loss)
		}
	})
	t.Run("eol=crlf", func(t *testing.T) {
		c := newCase(t)
		c.write(".gitattributes", "*.txt text eol=crlf\n")
		c.write("a.txt", "one\ntwo\n")
		c.commitAll("init")
		a, path := addSafe(t, c, "delegate/aid_r4_e")
		b, err := os.ReadFile(filepath.Join(path, "a.txt"))
		if err != nil || string(b) != "one\r\ntwo\r\n" {
			t.Fatalf("checkout wrote %q: %v", b, err)
		}
		_, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
		if err != nil {
			t.Fatal(err)
		}
		if len(loss.Changed) != 0 {
			t.Errorf("Changed = %q", loss.Changed)
		}
	})
	t.Run("plan writes nothing", func(t *testing.T) {
		c, a, path := removalCase(t, "delegate/aid_r4_w")
		c.setup(path, "update-index", "--assume-unchanged", "a.txt")
		c.write(filepath.Join(path, "a.txt"), "e\n")
		c.write(filepath.Join(path, "u.txt"), "u\n")
		snap := func() string {
			var b strings.Builder
			_ = filepath.Walk(c.D, func(p string, fi os.FileInfo, err error) error {
				if err == nil && !strings.HasPrefix(p, c.M) && !strings.HasPrefix(p, c.env.Scratch) {
					fmt.Fprintf(&b, "%s %d %d\n", p, fi.Size(), fi.ModTime().UnixNano())
				}
				return nil
			})
			return b.String()
		}
		before := snap()
		time.Sleep(20 * time.Millisecond)
		if _, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch); err != nil {
			t.Fatal(err)
		}
		if after := snap(); after != before {
			t.Errorf("the plan changed files:\n%s", diffLines(before, after))
		}
	})
}

func diffLines(a, b string) string {
	in := map[string]bool{}
	for _, l := range strings.Split(a, "\n") {
		in[l] = true
	}
	var out []string
	for _, l := range strings.Split(b, "\n") {
		if !in[l] {
			out = append(out, l)
		}
	}
	return strings.Join(out, "\n")
}

// Re-review 5, finding 1: a commondir naming another repository made the
// worktree's refs, log and status read that one, so the plan listed
// nothing and the removal deleted the real branch and its commit.
func TestR5CommondirRedirect(t *testing.T) {
	redirect := func(c *gcase, path, branch string) (other, real string) {
		c.write(filepath.Join(path, "w.txt"), "important\n")
		c.setup(path, "add", "w.txt")
		c.setup(path, "commit", "-qm", "only on the branch")
		real = c.setup(path, "rev-parse", "HEAD")
		b := filepath.Join(c.D, "B")
		c.setup("", "clone", "-q", "--no-local", c.R, b)
		other = filepath.Join(b, ".git")
		c.write(filepath.Join(other, "objects", "info", "alternates"), filepath.Join(c.R, ".git", "objects")+"\n")
		c.setup(other, "update-ref", "refs/heads/"+branch, c.sha)
		admin := c.setup(path, "rev-parse", "--absolute-git-dir")
		c.write(filepath.Join(admin, "commondir"), other+"\n")
		c.setup(path, "read-tree", c.sha)
		_ = os.Remove(filepath.Join(path, "w.txt"))
		return other, real
	}
	check := func(t *testing.T, c *gcase, path, branch, real string) {
		t.Helper()
		if got, _ := c.control(c.R, "rev-parse", "--verify", "--quiet", "refs/heads/"+branch); strings.TrimSpace(got) != real {
			t.Errorf("the real branch is at %q, want %s", got, real)
		}
		if _, err := os.Lstat(path); err != nil {
			t.Error("the worktree was removed")
		}
	}
	t.Run("before the plan", func(t *testing.T) {
		c := newCase(t)
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		a, path := addSafe(t, c, "delegate/aid_r5_c")
		_, real := redirect(c, path, a.Branch)
		if st, _ := c.control(path, "status", "--porcelain"); strings.TrimSpace(st) != "" {
			t.Logf("plain status in the worktree: %q", st)
		}
		_, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
		if refusalCode(err) != CodeGitConfig || !strings.Contains(err.Error(), "commondir") {
			t.Fatalf("plan: %v, want %s naming commondir", err, CodeGitConfig)
		}
		check(t, c, path, a.Branch, real)
		for _, args := range [][]string{{"status", "--porcelain=v1", "-z"}, {"rev-parse", "--verify", "HEAD"}} {
			if _, err := SafeGit(c.ctx, path, args...); refusalCode(err) != CodeGitConfig {
				t.Errorf("SafeGit %v: %v", args, err)
			}
		}
		if _, err := SafeDiffDetail(c.ctx, path, c.sha, nil); refusalCode(err) != CodeGitConfig {
			t.Errorf("SafeDiffDetail: %v", err)
		}
	})
	t.Run("between plan and apply", func(t *testing.T) {
		c := newCase(t)
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		a, path := addSafe(t, c, "delegate/aid_r5_d")
		rp, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
		if err != nil {
			t.Fatal(err)
		}
		_, real := redirect(c, path, a.Branch)
		if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, rp); err == nil {
			t.Fatal("apply removed the worktree")
		}
		check(t, c, path, a.Branch, real)
	})
	t.Run("a whole other repository", func(t *testing.T) {
		// .git, gitdir and commondir all agree, but on another repository:
		// the bound common directory refuses it.
		c := newCase(t)
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		a, path := addSafe(t, c, "delegate/aid_r5_o")
		b := filepath.Join(c.D, "B")
		c.setup("", "clone", "-q", "--no-local", c.R, b)
		c.setup(b, "worktree", "add", "-q", "-b", a.Branch, filepath.Join(c.D, "Bwt"), "HEAD")
		bAdmin := c.setup(filepath.Join(c.D, "Bwt"), "rev-parse", "--absolute-git-dir")
		c.write(filepath.Join(bAdmin, "gitdir"), filepath.Join(path, ".git")+"\n")
		c.write(filepath.Join(path, ".git"), "gitdir: "+bAdmin+"\n")
		if _, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch); err == nil {
			t.Fatal("plan accepted a worktree of another repository")
		}
		ctx := WithSafeCommon(c.ctx, filepath.Join(c.R, ".git"))
		if _, err := SafeGit(ctx, path, "status", "--porcelain=v1", "-z"); refusalCode(err) != CodeGitConfig {
			t.Errorf("bound SafeGit: %v", err)
		}
		if _, err := SafeDiffDetail(ctx, path, c.sha, nil); refusalCode(err) != CodeGitConfig {
			t.Errorf("bound SafeDiffDetail: %v", err)
		}
	})
	t.Run("a .git link", func(t *testing.T) {
		c := newCase(t)
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		a, path := addSafe(t, c, "delegate/aid_r5_l")
		target := filepath.Join(c.D, "dotgit")
		c.write(target, "gitdir: "+c.setup(path, "rev-parse", "--absolute-git-dir")+"\n")
		_ = os.Remove(filepath.Join(path, ".git"))
		if err := os.Symlink(target, filepath.Join(path, ".git")); err != nil {
			t.Fatal(err)
		}
		if _, err := SafeGit(c.ctx, path, "status", "--porcelain=v1", "-z"); refusalCode(err) != CodeGitConfig {
			t.Errorf("SafeGit: %v", err)
		}
		if _, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch); err == nil {
			t.Error("plan accepted a .git link")
		}
	})
	t.Run("a subfolder of a worktree is read through its top", func(t *testing.T) {
		c := newCase(t)
		c.write("d/a.txt", "hi\n")
		c.commitAll("init")
		_, path := addSafe(t, c, "delegate/aid_r5_s")
		out, err := SafeGit(c.ctx, filepath.Join(path, "d"), "rev-parse", "--show-toplevel")
		if err != nil || resolve(strings.TrimSpace(out)) != resolve(path) {
			t.Errorf("top %q: %v", out, err)
		}
		if _, err := SafeGit(c.ctx, c.D, "status"); err == nil || refusalCode(err) != "" {
			t.Errorf("outside any working tree: %v, want a plain error", err)
		}
	})
}

// Re-review 5: a shallow file that names a commit only the branch holds
// refuses; a shallow clone's own boundary does not. info/grafts is not
// read.
func TestR5ShallowAndGrafts(t *testing.T) {
	t.Run("forged shallow entry", func(t *testing.T) {
		c, a, path := removalCase(t, "delegate/aid_r5_sh")
		c.write(filepath.Join(path, "1.txt"), "1\n")
		c.setup(path, "add", "1.txt")
		c.setup(path, "commit", "-qm", "one")
		one := c.setup(path, "rev-parse", "HEAD")
		c.write(filepath.Join(path, "2.txt"), "2\n")
		c.setup(path, "add", "2.txt")
		c.setup(path, "commit", "-qm", "two")
		c.write(filepath.Join(c.R, ".git", "shallow"), one+"\n")
		if _, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch); refusalCode(err) != CodeShallowHistory {
			t.Fatalf("plan: %v, want %s", err, CodeShallowHistory)
		}
	})
	t.Run("a shallow clone's boundary", func(t *testing.T) {
		c := newCase(t)
		c.write("a.txt", "1\n")
		root := c.commitAll("root")
		c.write("a.txt", "2\n")
		c.commitAll("tip")
		c.write(filepath.Join(c.R, ".git", "shallow"), c.setup(c.R, "rev-parse", "HEAD")+"\n")
		_ = root
		a, path := addSafe(t, c, "delegate/aid_r5_sb")
		c.write(filepath.Join(path, "w.txt"), "w\n")
		c.setup(path, "add", "w.txt")
		c.setup(path, "commit", "-qm", "work")
		_, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
		if err != nil {
			t.Fatal(err)
		}
		if len(loss.Commits) != 1 {
			t.Errorf("Commits = %q", loss.Commits)
		}
	})
	t.Run("info/grafts", func(t *testing.T) {
		c, a, path := removalCase(t, "delegate/aid_r5_g")
		c.write(filepath.Join(path, "1.txt"), "1\n")
		c.setup(path, "add", "1.txt")
		c.setup(path, "commit", "-qm", "one")
		c.write(filepath.Join(path, "2.txt"), "2\n")
		c.setup(path, "add", "2.txt")
		c.setup(path, "commit", "-qm", "two")
		two := c.setup(path, "rev-parse", "HEAD")
		c.write(filepath.Join(c.R, ".git", "info", "grafts"), two+"\n")
		ctl, _ := c.control(c.R, "log", "--format=%s", "refs/heads/"+a.Branch, "--not", "main")
		_, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
		if err != nil {
			t.Fatal(err)
		}
		if len(loss.Commits) != 2 {
			t.Errorf("Commits = %q, want both", loss.Commits)
		}
		if strings.Count(strings.TrimSpace(ctl), "\n") != 0 {
			t.Skipf("not proven on %s: plain git log ignored the graft (%q)", gitVersionText, ctl)
		}
	})
}

// Re-review 5, finding 2: a rename in the worktree column (" R", from
// add -N) is one entry with its source, not two.
func TestR5WorktreeRename(t *testing.T) {
	c := newCase(t)
	c.write("zz/a.txt", strings.Repeat("line\n", 20))
	c.write("b.txt", "b\n")
	c.commitAll("init")
	a, path := addSafe(t, c, "delegate/aid_r5_r")
	_ = os.Remove(filepath.Join(path, "zz", "a.txt"))
	c.write(filepath.Join(path, "new.txt"), strings.Repeat("line\n", 20))
	c.setup(path, "add", "-N", "new.txt")
	st, _ := c.control(path, "status", "--porcelain=v1", "-z")
	_, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"new.txt", "zz/a.txt"}; !slices.Equal(loss.Changed, want) {
		t.Errorf("Changed = %q, want %q", loss.Changed, want)
	}
	if !strings.HasPrefix(st, " R ") {
		t.Skipf("not proven on %s: status shows no worktree rename (%q)", gitVersionText, st)
	}
	if got := parseStatus(" R new\x00old\x00 M x\x00"); len(got) != 2 || got[0].orig != "old" || got[1].name != "x" {
		t.Errorf("parseStatus = %+v", got)
	}
}

// Re-review 5, finding 3: the private folder must be a real 0700 folder.
func TestR5ScratchLink(t *testing.T) {
	c, a, path := removalCase(t, "delegate/aid_r5_k")
	elsewhere := filepath.Join(c.D, "elsewhere")
	if err := os.MkdirAll(elsewhere, 0o700); err != nil {
		t.Fatal(err)
	}
	_ = os.RemoveAll(c.env.Scratch)
	if err := os.Symlink(elsewhere, c.env.Scratch); err != nil {
		t.Fatal(err)
	}
	if _, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch); refusalCode(err) != CodeGitConfig {
		t.Errorf("plan: %v", err)
	}
	if _, err := SafeDiffDetail(c.ctx, path, c.sha, nil); refusalCode(err) != CodeGitConfig {
		t.Errorf("diff: %v", err)
	}
	_ = os.Remove(c.env.Scratch)
	if err := os.Mkdir(c.env.Scratch, 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := SafeDiffDetail(c.ctx, path, c.sha, nil); refusalCode(err) != CodeGitConfig {
		t.Errorf("diff with a 0755 folder: %v", err)
	}
	if ents, _ := os.ReadDir(elsewhere); len(ents) != 0 {
		t.Errorf("wrote through the link: %v", ents)
	}
}
