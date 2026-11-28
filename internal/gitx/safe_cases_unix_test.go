//go:build !windows

package gitx

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// TestSafeAddRunsNothing is evidence cases 0 to 3, the parent environment,
// a partial clone and an ordinary repository.
func TestSafeAddRunsNothing(t *testing.T) {
	t.Run("case0 hooks, smudge, fsmonitor, config hook", func(t *testing.T) {
		c := newCase(t)
		c.write(".gitattributes", "* filter=x\n")
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		hooks := filepath.Join(c.R, ".git", "hooks")
		c.hook(hooks, "post-checkout", "hook-post-checkout")
		c.hook(hooks, "reference-transaction", "hook-reference-transaction")
		c.hook(hooks, "post-index-change", "hook-post-index-change")
		c.setup(c.R, "config", "filter.x.smudge", c.mk("smudge"))
		c.setup(c.R, "config", "filter.x.clean", c.mk("clean"))
		c.setup(c.R, "config", "core.fsmonitor", c.mk("fsmonitor"))
		c.setup(c.R, "config", "hook.cfg.event", "post-checkout")
		c.setup(c.R, "config", "hook.cfg.command", c.mk("config-hook"))
		c.clearMarkers()
		wtc := c.newPath("control")
		if _, err := c.control(c.R, "worktree", "add", "-b", "c/0", wtc, c.sha); err != nil {
			t.Fatalf("control add: %v", err)
		}
		c.appendFile(filepath.Join(wtc, "a.txt"), "more\n")
		_, _ = c.control(wtc, "status")
		_, _ = c.controlEnv(wtc, withoutOptionalLocks, "add", "a.txt")
		control := c.markers()
		t.Logf("control: %v", control)
		c.clearMarkers()
		c.safeRun("delegate/aid_0000000000000000", func(wt string) { c.appendFile(filepath.Join(wt, "a.txt"), "edit\n") })
		c.expectNoMarkers("safe pipeline")
		got, _ := os.ReadFile(filepath.Join(wtc, "a.txt"))
		if !bytes.HasPrefix(got, []byte("hi\n")) {
			t.Errorf("control checkout content %q", got)
		}
		c.proven("hooks/smudge/fsmonitor/config hook", control, "hook-post-checkout", "hook-reference-transaction",
			"hook-post-index-change", "smudge", "clean", "fsmonitor", "config-hook")
	})

	t.Run("case1 local includeIf only inside a new worktree", func(t *testing.T) {
		c := newCase(t)
		c.write(".gitattributes", "* filter=x\n")
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		c.write(filepath.Join(c.R, ".git", "evil.inc"), "[filter \"x\"]\n\tsmudge = "+c.mk("smudge")+
			"\n[hook \"evil\"]\n\tevent = reference-transaction\n\tcommand = "+c.mk("hookinc")+"\n")
		c.setup(c.R, "config", "includeIf.gitdir:**/.git/worktrees/**.path", "evil.inc")
		c.clearMarkers()
		if _, err := c.control(c.R, "worktree", "add", "-q", "-b", "c/1", c.newPath("control"), c.sha); err != nil {
			t.Fatalf("control: %v", err)
		}
		control := c.markers()
		c.clearMarkers()
		before := c.snapshot()
		path := c.newPath("safe")
		_, err := PlanSafeAdd(c.ctx, SafeAdd{Checkout: c.R, Path: path, Branch: "delegate/aid_1", Start: c.sha})
		if refusalCode(err) != CodeGitInclude {
			t.Fatalf("want git_include, got %v", err)
		}
		if err := ApplySafeAdd(c.ctx, SafeAdd{Checkout: c.R, Path: path, Branch: "delegate/aid_1", Start: c.sha}, SafePlan{}); refusalCode(err) != CodeGitInclude {
			t.Errorf("apply: %v", err)
		}
		if _, err := os.Lstat(path); err == nil {
			t.Error("the refused worktree exists")
		}
		if d := changed(before, c.snapshot()); len(d) > 0 {
			t.Errorf("a refusal wrote %v", d)
		}
		c.expectNoMarkers("refused add")
		c.proven("includeIf.gitdir", control, "smudge", "hookinc")
	})

	t.Run("case2 names holding =", func(t *testing.T) {
		c := newCase(t)
		c.write("a.txt", "hi\n")
		c.write(".gitattributes", "* filter=a=b\n")
		c.commitAll("init")
		c.appendFile(filepath.Join(c.R, ".git", "config"), "[filter \"a=b\"]\n\tsmudge = "+c.mk("smudge")+
			"\n[hook \"c=d\"]\n\tevent = post-checkout\n\tcommand = "+c.mk("hookeq")+"\n")
		c.clearMarkers()
		_, _ = c.control(c.R, "worktree", "add", "-q", "-b", "c/2", c.newPath("control"), c.sha)
		control := c.markers()
		c.clearMarkers()
		before := c.snapshot()
		_, err := PlanSafeAdd(c.ctx, SafeAdd{Checkout: c.R, Path: c.newPath("safe"), Branch: "delegate/aid_2", Start: c.sha})
		if refusalCode(err) != CodeGitConfigName {
			t.Fatalf("want git_config_name, got %v", err)
		}
		if d := changed(before, c.snapshot()); len(d) > 0 {
			t.Errorf("a refusal wrote %v", d)
		}
		c.expectNoMarkers("refused add")
		c.proven("filter/hook names with =", control, "smudge", "hookeq")
	})

	t.Run("case3 worktree.useRelativePaths", func(t *testing.T) {
		c := newCase(t)
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		c.setup(c.R, "config", "worktree.useRelativePaths", "true")
		cfg := filepath.Join(c.R, ".git", "config")
		b0, _ := os.ReadFile(cfg)
		c.safeRun("delegate/aid_3", nil)
		b1, _ := os.ReadFile(cfg)
		if !bytes.Equal(b0, b1) {
			t.Errorf(".git/config changed:\n%s\n---\n%s", b0, b1)
		}
		_, _ = c.control(c.R, "worktree", "add", "-q", "-b", "c/3", c.newPath("control"), c.sha)
		b2, _ := os.ReadFile(cfg)
		var control []string
		if !bytes.Equal(b0, b2) {
			control = append(control, "config-written")
		}
		c.proven("worktree.useRelativePaths", control, "config-written")
	})

	t.Run("parent GIT_DIR and GIT_CONFIG_PARAMETERS change nothing", func(t *testing.T) {
		c := newCase(t)
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		other := filepath.Join(c.D, "other")
		c.setup("", "init", "-q", other)
		evil := filepath.Join(c.D, "evilhooks")
		c.hook(evil, "post-checkout", "parent-hook")
		t.Setenv("GIT_DIR", filepath.Join(other, ".git"))
		t.Setenv("GIT_CONFIG_PARAMETERS", "'core.hooksPath'='"+evil+"'")
		t.Setenv("GIT_CONFIG_COUNT", "1")
		t.Setenv("GIT_CONFIG_KEY_0", "core.hooksPath")
		t.Setenv("GIT_CONFIG_VALUE_0", evil)
		t.Setenv("GIT_EXEC_PATH", filepath.Join(c.D, "nowhere"))
		c.safeRun("delegate/aid_4", nil)
		c.expectNoMarkers("with a hostile parent environment")
		if out, err := plainGit(c, other, "rev-parse", "--verify", "-q", "refs/heads/delegate/aid_4"); err == nil {
			t.Errorf("the branch landed in GIT_DIR's repository: %s", out)
		}
	})

	t.Run("partial clone refused", func(t *testing.T) {
		c := newCase(t)
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		c.setup(c.R, "config", "extensions.partialClone", "origin")
		_, err := PlanSafeAdd(c.ctx, SafeAdd{Checkout: c.R, Path: c.newPath("safe"), Branch: "delegate/aid_5", Start: c.sha})
		if refusalCode(err) != CodeGitPartialClone {
			t.Errorf("want git_partial_clone, got %v", err)
		}
		if _, err := SafeGit(c.ctx, c.R, "status"); refusalCode(err) != CodeGitPartialClone {
			t.Errorf("SafeGit: want git_partial_clone, got %v", err)
		}
	})

	t.Run("an ordinary git init repository is accepted", func(t *testing.T) {
		c := newCase(t)
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		out, _ := c.control(c.R, "config", "--local", "core.bare")
		if strings.TrimSpace(out) != "false" {
			t.Fatalf("git init wrote core.bare=%q", out)
		}
		path := c.newPath("safe")
		plan, err := PlanSafeAdd(c.ctx, SafeAdd{Checkout: c.R, Path: path, Branch: "delegate/aid_6", Start: c.sha})
		if err != nil {
			t.Fatal(err)
		}
		if plan.Argv[0] != plan.Git || !slices.Contains(plan.Argv, "core.hooksPath="+c.env.HooksDir) ||
			!slices.Equal(plan.Argv[len(plan.Argv)-6:], []string{"worktree", "add", "-b", "delegate/aid_6", path, c.sha}) {
			t.Errorf("argv %q", plan.Argv)
		}
		// Re-review 5: the verified repository is passed explicitly.
		if !slices.Contains(plan.EnvNames, "GIT_OPTIONAL_LOCKS") || !slices.Contains(plan.EnvNames, "GIT_DIR") ||
			!slices.Contains(plan.EnvNames, "GIT_COMMON_DIR") || !slices.Contains(plan.EnvNames, "GIT_WORK_TREE") || !slices.Contains(plan.EnvNames, "GIT_GRAFT_FILE") {
			t.Errorf("env names %v", plan.EnvNames)
		}
		c.safeRun("delegate/aid_7", nil)
	})
}

func withoutOptionalLocks(env []string) []string {
	var out []string
	for _, kv := range env {
		if !strings.HasPrefix(kv, "GIT_OPTIONAL_LOCKS=") {
			out = append(out, kv)
		}
	}
	return out
}

// exec runs a plain git for an assertion, isolated like setup.
func plainGit(c *gcase, dir string, args ...string) (string, error) {
	return c.controlEnv(dir, func(e []string) []string { return e }, args...)
}

// TestSafeGitAfterSession is evidence cases 4 to 7, and a configuration
// that turns unsafe after the worktree exists.
func TestSafeGitAfterSession(t *testing.T) {
	t.Run("case4 signatures", func(t *testing.T) {
		c := newCase(t)
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		c.setup(c.R, "config", "log.showSignature", "true")
		c.setup(c.R, "config", "gpg.program", c.mk("gpg"))
		tree := c.setup(c.R, "rev-parse", "HEAD^{tree}")
		obj := "tree " + tree + "\nauthor t <t@t> 0 +0000\ncommitter t <t@t> 0 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n -----END PGP SIGNATURE-----\n\nsigned\n"
		f := filepath.Join(c.D, "commit.txt")
		c.write(f, obj)
		signed := c.setup(c.R, "hash-object", "-t", "commit", "-w", f)
		c.setup(c.R, "update-ref", "refs/heads/signed", signed)
		c.clearMarkers()
		_, _ = c.control(c.R, "log", "-1", "--format=%h", "signed")
		control := c.markers()
		c.clearMarkers()
		for _, args := range [][]string{{"log", "-1", "-z", "--format=%h %s", "signed"}, {"rev-list", "-1", "signed"}, {"cat-file", "-p", "signed"}} {
			if _, err := SafeGit(c.ctx, c.R, args...); err != nil {
				t.Fatalf("%v: %v", args, err)
			}
		}
		c.expectNoMarkers("safe log and rev-list")
		if _, err := SafeGit(c.ctx, c.R, "log", "--show-signature", "signed"); refusalCode(err) != CodeGitArgs {
			t.Errorf("--show-signature: %v", err)
		}
		c.proven("log.showSignature/gpg.program", control, "gpg")
	})

	t.Run("case5 submodule and nested repository", func(t *testing.T) {
		c := newCase(t)
		c.write(".gitattributes", "* filter=x\n")
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		sub := filepath.Join(c.D, "sub")
		c.setup("", "init", "-q", "-b", "main", sub)
		c.write(filepath.Join(sub, ".gitattributes"), "* filter=y\n")
		c.write(filepath.Join(sub, "s.txt"), "s\n")
		c.setup(sub, "add", "-A")
		c.setup(sub, "commit", "-qm", "s")
		c.setup(c.R, "submodule", "-q", "add", sub, "sub")
		c.commitAll("sub")
		subGit := c.setup(filepath.Join(c.R, "sub"), "rev-parse", "--absolute-git-dir")
		c.setup("", "config", "-f", filepath.Join(subGit, "config"), "filter.y.clean", c.mk("subclean"))
		c.setup("", "config", "-f", filepath.Join(subGit, "config"), "core.fsmonitor", c.mk("subfsm"))
		c.appendFile(filepath.Join(c.R, "sub", "s.txt"), "changed\n")
		nested := filepath.Join(c.R, "nested")
		c.setup("", "init", "-q", "-b", "main", nested)
		c.write(filepath.Join(nested, ".gitattributes"), "* filter=z\n")
		c.write(filepath.Join(nested, "n.txt"), "n\n")
		c.setup(nested, "config", "filter.z.clean", c.mk("nestclean"))
		c.setup(nested, "config", "core.fsmonitor", c.mk("nestfsm"))
		c.appendFile(filepath.Join(c.R, "a.txt"), "edit\n")
		c.write("new.txt", "new\n")
		c.clearMarkers()
		_, _ = c.control(c.R, "status", "--porcelain")
		idx := filepath.Join(c.D, "control.index")
		b, _ := os.ReadFile(filepath.Join(c.R, ".git", "index"))
		c.write(idx, string(b))
		_, _ = c.controlEnv(c.R, func(e []string) []string { return append(e, "GIT_INDEX_FILE="+idx) }, "add", "-A")
		control := c.markers()
		c.clearMarkers()
		own0, _ := os.ReadFile(filepath.Join(c.R, ".git", "index"))
		objects0 := c.snapshot()
		if _, err := SafeGit(c.ctx, c.R, "status", "--porcelain=v1", "-z"); err != nil {
			t.Fatal(err)
		}
		res, err := SafeDiffDetail(c.ctx, c.R, c.sha, nil)
		if err != nil {
			t.Fatal(err)
		}
		c.expectNoMarkers("safe status and private-index diff")
		own1, _ := os.ReadFile(filepath.Join(c.R, ".git", "index"))
		if !bytes.Equal(own0, own1) {
			t.Error("the worktree's own index changed")
		}
		if d := changed(objects0, c.snapshot()); len(d) > 0 {
			t.Errorf("SafeDiff wrote in the repository: %v", d)
		}
		if !slices.Equal(res.Gitlinks, []string{"sub"}) || !slices.Equal(res.Nested, []string{"nested"}) {
			t.Errorf("gitlinks %v nested %v", res.Gitlinks, res.Nested)
		}
		if !slices.Contains(res.Files, "a.txt") || !slices.Contains(res.Files, "new.txt") || slices.Contains(res.Files, "sub") {
			t.Errorf("files %v", res.Files)
		}
		if !strings.Contains(res.Diff, "+edit") || !strings.Contains(res.Diff, "+new") {
			t.Errorf("diff %q", res.Diff)
		}
		c.proven("submodule filter and fsmonitor", control, "subclean", "subfsm")
		t.Logf("nested repository programs in the control (the evidence saw none): %v", intersect(control, "nestclean", "nestfsm"))
	})

	t.Run("case6 keys added after the worktree exists", func(t *testing.T) {
		c := newCase(t)
		c.write(".gitattributes", "* filter=x\n")
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		path := c.newPath("safe")
		a := SafeAdd{Checkout: c.R, Path: path, Branch: "compare/aic_6/h", Start: c.sha}
		plan, err := PlanSafeAdd(c.ctx, a)
		if err != nil {
			t.Fatal(err)
		}
		if err := ApplySafeAdd(c.ctx, a, plan); err != nil {
			t.Fatal(err)
		}
		c.setup(c.R, "config", "filter.x.clean", c.mk("lateclean"))
		c.setup(c.R, "config", "hook.late.event", "post-index-change")
		c.setup(c.R, "config", "hook.late.command", c.mk("latehook"))
		c.appendFile(filepath.Join(path, "a.txt"), "more\n")
		c.clearMarkers()
		if _, err := SafeDiffDetail(c.ctx, path, c.sha, nil); err != nil {
			t.Fatal(err)
		}
		if _, err := SafeGit(c.ctx, path, "status", "--porcelain=v1", "-z"); err != nil {
			t.Fatal(err)
		}
		rp, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
		if err != nil {
			t.Fatal(err)
		}
		if !slices.Equal(loss.Changed, []string{"a.txt"}) {
			t.Errorf("loss %+v", loss)
		}
		if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, rp); err != nil {
			t.Fatal(err)
		}
		c.expectNoMarkers("after-session diff, status and removal")
		c.appendFile(filepath.Join(c.R, "a.txt"), "again\n")
		_, _ = c.controlEnv(c.R, withoutOptionalLocks, "add", "a.txt")
		c.proven("keys added later", c.markers(), "lateclean", "latehook")
	})

	t.Run("case7 removal with a submodule and worktree-scope filter", func(t *testing.T) {
		c := newCase(t)
		sub := filepath.Join(c.D, "sub")
		c.setup("", "init", "-q", "-b", "main", sub)
		c.write(filepath.Join(sub, ".gitattributes"), "* filter=y\n")
		c.write(filepath.Join(sub, "s.txt"), "s\n")
		c.setup(sub, "add", "-A")
		c.setup(sub, "commit", "-qm", "s")
		c.write("a.txt", "a\n")
		c.write(".gitattributes", "* filter=w\n")
		c.commitAll("i")
		c.setup(c.R, "submodule", "-q", "add", sub, "sub")
		c.commitAll("sub")
		path := c.newPath("safe")
		a := SafeAdd{Checkout: c.R, Path: path, Branch: "delegate/aid_7", Start: c.sha}
		plan, err := PlanSafeAdd(c.ctx, a)
		if err != nil {
			t.Fatal(err)
		}
		if err := ApplySafeAdd(c.ctx, a, plan); err != nil {
			t.Fatal(err)
		}
		c.setup(path, "submodule", "-q", "update", "--init")
		subGit := c.setup(filepath.Join(path, "sub"), "rev-parse", "--absolute-git-dir")
		c.setup("", "config", "-f", filepath.Join(subGit, "config"), "filter.y.clean", c.mk("subclean"))
		c.setup("", "config", "-f", filepath.Join(subGit, "config"), "core.fsmonitor", c.mk("subfsm"))
		c.appendFile(filepath.Join(path, "sub", "s.txt"), "x\n")
		c.setup(c.R, "config", "extensions.worktreeConfig", "true")
		c.setup(path, "config", "--worktree", "filter.w.clean", c.mk("wtclean"))
		c.appendFile(filepath.Join(path, "a.txt"), "b\n")
		c.clearMarkers()
		_, _ = c.control(path, "status")
		control := c.markers()
		c.clearMarkers()
		if _, err := SafeGit(c.ctx, path, "status", "--porcelain=v1", "-z"); err != nil {
			t.Fatal(err)
		}
		// Re-review 3, finding 3: the initialized submodule is another
		// repository, so the removal refuses and deletes nothing.
		if _, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch); refusalCode(err) != CodeNestedRepository {
			t.Fatalf("with an initialized submodule: %v, want %s", err, CodeNestedRepository)
		}
		if _, err := os.Lstat(filepath.Join(path, "sub", "s.txt")); err != nil {
			t.Fatalf("the refused removal deleted the submodule: %v", err)
		}
		// Once its .git is gone it is an uninitialised submodule folder,
		// which removal deletes as it does any folder.
		if err := os.Remove(filepath.Join(path, "sub", ".git")); err != nil {
			t.Fatal(err)
		}
		rp, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
		if err != nil {
			t.Fatal(err)
		}
		if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, rp); err != nil {
			t.Fatal(err)
		}
		c.expectNoMarkers("status inside the worktree and removal")
		if _, err := os.Lstat(path); err == nil {
			t.Error("the worktree is still there")
		}
		c.proven("worktree-scope filter, submodule in the removed worktree", control, "wtclean", "subfsm")
	})

	t.Run("git_include after the session: no diff, nothing removed", func(t *testing.T) {
		c := newCase(t)
		c.write("a.txt", "hi\n")
		c.commitAll("init")
		path := c.newPath("safe")
		a := SafeAdd{Checkout: c.R, Path: path, Branch: "delegate/aid_8", Start: c.sha}
		plan, err := PlanSafeAdd(c.ctx, a)
		if err != nil {
			t.Fatal(err)
		}
		if err := ApplySafeAdd(c.ctx, a, plan); err != nil {
			t.Fatal(err)
		}
		c.setup(c.R, "config", "include.path", "x.inc")
		if _, err := SafeDiffDetail(c.ctx, path, c.sha, nil); refusalCode(err) != CodeGitInclude {
			t.Errorf("SafeDiff: %v", err)
		}
		_, _, err = PlanSafeRemove(c.ctx, c.R, path, a.Branch)
		var r *SafeRefusal
		if refusalCode(err) != CodeGitInclude || !asRefusal(err, &r) || len(r.Keys) != 1 || !strings.HasPrefix(r.Keys[0], "local ") ||
			!strings.HasSuffix(r.Keys[0], " include.path") {
			t.Errorf("PlanSafeRemove: %v %+v", err, r)
		}
		if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, plan); refusalCode(err) != CodeGitInclude {
			t.Errorf("ApplySafeRemove: %v", err)
		}
		if _, err := os.Lstat(path); err != nil {
			t.Error("a refused removal removed the worktree")
		}
	})
}

func asRefusal(err error, r **SafeRefusal) bool {
	return errors.As(err, r)
}

func intersect(got []string, want ...string) []string {
	var out []string
	for _, w := range want {
		if slices.Contains(got, w) {
			out = append(out, w)
		}
	}
	return out
}

// TestSafeRemoveTouchesOnlyItsBranch: removal deletes the one branch and
// its worktree, keeps every other branch and worktree, refuses a worktree
// that moved to another branch, and lists the loss.
func TestSafeRemoveTouchesOnlyItsBranch(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	c.setup(c.R, "branch", "keep")
	other := c.newPath("other")
	c.setup(c.R, "worktree", "add", "-q", "-b", "other", other, c.sha)
	path := c.newPath("safe")
	a := SafeAdd{Checkout: c.R, Path: path, Branch: "delegate/aid_9", Start: c.sha}
	plan, err := PlanSafeAdd(c.ctx, a)
	if err != nil {
		t.Fatal(err)
	}
	if err := ApplySafeAdd(c.ctx, a, plan); err != nil {
		t.Fatal(err)
	}
	if err := ApplySafeAdd(c.ctx, a, plan); refusalCode(err) != CodeWorktreeExists {
		t.Errorf("a second add: %v", err)
	}
	c.write(filepath.Join(path, "b.txt"), "b\n")
	c.setup(path, "add", "b.txt")
	c.setup(path, "commit", "-qm", "feat: session work")
	c.write(filepath.Join(path, "u.txt"), "u\n")
	c.appendFile(filepath.Join(path, "a.txt"), "x\n")
	c.setup(path, "branch", "session-made")
	c.setup(c.R, "config", "status.showUntrackedFiles", "no")
	rp, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(loss.Changed, []string{"a.txt"}) || !slices.Equal(loss.Untracked, []string{"u.txt"}) || len(loss.Commits) != 0 {
		// The commit is also on session-made, so it is not lost.
		t.Errorf("loss %+v", loss)
	}
	c.setup(c.R, "branch", "-D", "session-made")
	if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, rp); refusalCode(err) != CodeChanged {
		t.Errorf("a changed loss must refuse: %v", err)
	}
	rp, loss, err = PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil || len(loss.Commits) != 1 || !strings.HasSuffix(loss.Commits[0], " feat: session work") {
		t.Fatalf("loss %+v %v", loss, err)
	}
	if !slices.Equal(rp.Then[len(rp.Then)-4:], []string{"update-ref", "-d", "refs/heads/" + a.Branch, rp.Tip}) || len(rp.Tip) < 40 {
		t.Errorf("then %q", rp.Then)
	}
	if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, rp); err != nil {
		t.Fatal(err)
	}
	for _, b := range []string{"main", "keep", "other"} {
		if _, err := plainGit(c, c.R, "rev-parse", "--verify", "-q", "refs/heads/"+b); err != nil {
			t.Errorf("branch %s is gone", b)
		}
	}
	if _, err := plainGit(c, c.R, "rev-parse", "--verify", "-q", "refs/heads/"+a.Branch); err == nil {
		t.Error("the delegate branch is still there")
	}
	if _, err := os.Lstat(other); err != nil {
		t.Error("the other worktree is gone")
	}

	// A worktree moved to another branch is not removed.
	path2 := c.newPath("safe")
	a2 := SafeAdd{Checkout: c.R, Path: path2, Branch: "delegate/aid_a", Start: c.sha}
	plan2, err := PlanSafeAdd(c.ctx, a2)
	if err != nil {
		t.Fatal(err)
	}
	if err := ApplySafeAdd(c.ctx, a2, plan2); err != nil {
		t.Fatal(err)
	}
	c.setup(path2, "switch", "-q", "-c", "elsewhere")
	if _, _, err := PlanSafeRemove(c.ctx, c.R, path2, a2.Branch); refusalCode(err) != CodeChanged {
		t.Errorf("moved worktree: %v", err)
	}
	if _, _, err := PlanSafeRemove(c.ctx, c.R, other, "other"); refusalCode(err) != "" && err == nil {
		t.Errorf("%v", err)
	}
	// Refusals before anything is written.
	if _, err := PlanSafeAdd(c.ctx, SafeAdd{Checkout: c.R, Path: c.newPath("x"), Branch: "keep", Start: c.sha}); refusalCode(err) != CodeBranchExists {
		t.Errorf("branch_exists: %v", err)
	}
	if _, err := PlanSafeAdd(c.ctx, SafeAdd{Checkout: c.R, Path: filepath.Join(c.R, "inside"), Branch: "delegate/aid_b", Start: c.sha}); refusalCode(err) != CodePathInRepository {
		t.Errorf("path_in_repository: %v", err)
	}
	if _, err := PlanSafeAdd(c.ctx, SafeAdd{Checkout: other, Path: c.newPath("x"), Branch: "delegate/aid_c", Start: c.sha}); refusalCode(err) != CodeGitConfig {
		t.Errorf("a linked worktree as the checkout: %v", err)
	}
	if _, err := PlanSafeAdd(c.ctx, SafeAdd{Checkout: c.R, Path: c.newPath("x"), Branch: "delegate/aid_d", Start: "main"}); refusalCode(err) != CodeGitArgs {
		t.Errorf("a non-SHA start: %v", err)
	}
	// Without a safe environment nothing runs.
	if _, err := SafeGit(t.Context(), c.R, "status"); refusalCode(err) != CodeGitConfig {
		t.Errorf("no SafeEnv: %v", err)
	}
	// A planted file in the empty hooks folder stops every command.
	c.hook(c.env.HooksDir, "post-checkout", "planted")
	if _, err := SafeGit(c.ctx, c.R, "status"); refusalCode(err) != CodeGitConfig {
		t.Errorf("a non-empty hooks folder: %v", err)
	}
}
