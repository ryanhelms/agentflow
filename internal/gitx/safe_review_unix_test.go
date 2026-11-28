//go:build !windows

package gitx

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func addSafe(t *testing.T, c *gcase, branch string) (SafeAdd, string) {
	t.Helper()
	path := c.newPath("safe")
	a := SafeAdd{Checkout: c.R, Path: path, Branch: branch, Start: c.sha}
	plan, err := PlanSafeAdd(c.ctx, a)
	if err != nil {
		t.Fatalf("plan: %v", err)
	}
	if err := ApplySafeAdd(c.ctx, a, plan); err != nil {
		t.Fatalf("apply: %v", err)
	}
	return a, path
}

// The lane 9.1 security review's cases (review findings 1 to 8): each
// FINDING line is a failure.

// R1: an amended commit between the loss list and the confirmation.
func TestReviewAmendBetweenPlanAndApply(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	a, path := addSafe(t, c, "delegate/aid_1")
	c.write(filepath.Join(path, "b.txt"), "b\n")
	c.setup(path, "add", "b.txt")
	c.setup(path, "commit", "-qm", "shown commit")
	c.write(filepath.Join(path, "u1.txt"), "u\n")
	rp, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("loss the person sees: %+v", loss)
	// Between y/N and apply: replace the commit and the untracked file.
	c.write(filepath.Join(path, "secret.txt"), "important unshown work\n")
	c.setup(path, "add", "secret.txt")
	c.setup(path, "commit", "-q", "--amend", "-m", "UNSHOWN commit")
	_ = os.Remove(filepath.Join(path, "u1.txt"))
	c.write(filepath.Join(path, "UNSHOWN.txt"), "u\n")
	_, fresh, _ := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	t.Logf("loss at apply: %+v", fresh)
	if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, rp); err != nil {
		t.Logf("refused: %v", err)
		return
	}
	t.Errorf("FINDING: removal applied although the lost commit and file differ from what was shown")
}

// R2: ignored files are removed but not listed.
func TestReviewIgnoredNotListed(t *testing.T) {
	c := newCase(t)
	c.write(".gitignore", ".env\nbuild/\n")
	c.commitAll("init")
	a, path := addSafe(t, c, "delegate/aid_2")
	c.write(filepath.Join(path, ".env"), "TOKEN=x\n")
	c.write(filepath.Join(path, "build", "out.bin"), "x\n")
	_, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("loss: %+v", loss)
	if len(loss.Ignored) != 2 {
		t.Errorf("FINDING: ignored files .env and build/out.bin will be deleted but the loss is empty")
	}
}

// R3: terminal control characters in the loss list.
func TestReviewControlCharsInLoss(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	a, path := addSafe(t, c, "delegate/aid_3")
	c.write(filepath.Join(path, "x\x1b[2K\x1b[1Ay.txt"), "x\n")
	c.write(filepath.Join(path, "n.txt"), "n\n")
	c.setup(path, "add", "n.txt")
	c.setup(path, "commit", "-qm", "real\x1b[2K\r    loses nothing")
	_, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range append(append([]string{}, loss.Untracked...), loss.Commits...) {
		if strings.ContainsAny(s, "\x1b\r\n") {
			t.Errorf("FINDING: raw control characters reach the loss list: %q", s)
		}
	}
}

// R4: .git/worktrees as a symlink: the admin folder is written outside .git.
func TestReviewWorktreesSymlink(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	outside := filepath.Join(c.D, "outside")
	if err := os.MkdirAll(outside, 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.RemoveAll(filepath.Join(c.R, ".git", "worktrees"))
	if err := os.Symlink(outside, filepath.Join(c.R, ".git", "worktrees")); err != nil {
		t.Fatal(err)
	}
	path := c.newPath("safe")
	a := SafeAdd{Checkout: c.R, Path: path, Branch: "delegate/aid_4", Start: c.sha}
	plan, err := PlanSafeAdd(c.ctx, a)
	if err != nil {
		t.Logf("refused at plan: %v", err)
		return
	}
	t.Logf("writes shown: %q", plan.Writes)
	if err := ApplySafeAdd(c.ctx, a, plan); err != nil {
		t.Logf("refused at apply: %v", err)
		return
	}
	ents, _ := os.ReadDir(outside)
	for _, e := range ents {
		t.Errorf("FINDING: admin folder written outside .git, at %s", filepath.Join(outside, e.Name()))
	}
}

// R5: refs/heads (or logs) as symlink.
func TestReviewRefsSymlink(t *testing.T) {
	for _, sub := range []string{"logs", "refs/heads"} {
		t.Run(sub, func(t *testing.T) {
			c := newCase(t)
			c.write("a.txt", "hi\n")
			c.commitAll("init")
			c.setup(c.R, "pack-refs", "--all")
			outside := filepath.Join(c.D, "outside")
			src := filepath.Join(c.R, ".git", filepath.FromSlash(sub))
			if err := os.Rename(src, outside); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(outside, src); err != nil {
				t.Fatal(err)
			}
			path := c.newPath("safe")
			a := SafeAdd{Checkout: c.R, Path: path, Branch: "delegate/aid_5", Start: c.sha}
			plan, err := PlanSafeAdd(c.ctx, a)
			if err != nil {
				t.Logf("refused at plan: %v", err)
				return
			}
			if err := ApplySafeAdd(c.ctx, a, plan); err != nil {
				t.Logf("refused at apply: %v", err)
				return
			}
			var found []string
			_ = filepath.Walk(outside, func(p string, info os.FileInfo, err error) error {
				if err == nil && strings.Contains(p, "aid_5") {
					found = append(found, p)
				}
				return nil
			})
			for _, f := range found {
				t.Errorf("FINDING: written through a symlink outside .git: %s", f)
			}
		})
	}
}

// R6: abbreviated long options in SafeGit's own flag check.
func TestReviewAbbrevFlags(t *testing.T) {
	c := newCase(t)
	conv := c.mk("textconv")
	c.write(".gitattributes", "*.txt diff=evil\n")
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	c.setup(c.R, "config", "diff.evil.textconv", conv)
	for _, args := range [][]string{
		{"cat-file", "--textc", c.sha + ":a.txt"},
		{"cat-file", "--filt", c.sha + ":a.txt"},
		{"diff", "--outp=" + filepath.Join(c.M, "diffout"), c.sha + "~0", "--", "."},
		{"log", "--outp=" + filepath.Join(c.M, "logout"), "-1"},
		{"diff", "--ext-dif", "HEAD"},
	} {
		c.clearMarkers()
		_, err := SafeGit(c.ctx, c.R, args...)
		t.Logf("%v: err=%v markers=%v", args, err, c.markers())
		if len(c.markers()) > 0 {
			t.Errorf("FINDING: SafeGit %v ran or wrote %v", args, c.markers())
		}
	}
}

// R7: hook and filter names with spaces, quotes, backslashes, tabs.
func TestReviewOddNames(t *testing.T) {
	for _, name := range []string{"a b", `q"x`, `b\s`, "t\tab", " lead", "trail ", "-dash", "UPPER.dot"} {
		t.Run(name, func(t *testing.T) {
			c := newCase(t)
			hk := c.mk("hook")
			fl := c.mk("filter")
			c.write(".gitattributes", "*.txt filter=f\n")
			c.write("a.txt", "hi\n")
			c.commitAll("init")
			esc := strings.ReplaceAll(strings.ReplaceAll(name, `\`, `\\`), `"`, `\"`)
			c.appendFile(filepath.Join(c.R, ".git", "config"), "[hook \""+esc+"\"]\n\tcommand = "+hk+"\n\tevent = post-checkout\n")
			// filter driver f, but also the odd name for the filter
			c.appendFile(filepath.Join(c.R, ".git", "config"), "[filter \"f\"]\n\tsmudge = "+fl+"\n")
			c.clearMarkers()
			ctl := addWorktreeControl(c)
			t.Logf("control markers %v", ctl)
			c.clearMarkers()
			path := c.newPath("safe")
			a := SafeAdd{Checkout: c.R, Path: path, Branch: "delegate/aid_7", Start: c.sha}
			plan, err := PlanSafeAdd(c.ctx, a)
			if err != nil {
				t.Logf("plan refused: %v", err)
				return
			}
			if err := ApplySafeAdd(c.ctx, a, plan); err != nil {
				t.Logf("apply: %v", err)
			}
			if m := c.markers(); len(m) > 0 {
				t.Errorf("FINDING: %v ran", m)
			}
		})
	}
}

// R1b: tip moved by update-ref, same count.
func TestReviewTipMovedSameCount(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	a, path := addSafe(t, c, "delegate/aid_8")
	c.write(filepath.Join(path, "b.txt"), "b\n")
	c.setup(path, "add", "b.txt")
	c.setup(path, "commit", "-qm", "shown")
	rp, _, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	// another commit made elsewhere (e.g. another worktree), then the branch pointed at it
	other := c.newPath("o")
	c.setup(c.R, "worktree", "add", "-q", "--detach", other, c.sha)
	c.write(filepath.Join(other, "z.txt"), "z\n")
	c.setup(other, "add", "z.txt")
	c.setup(other, "commit", "-qm", "unshown")
	tip := c.setup(other, "rev-parse", "HEAD")
	c.setup(c.R, "update-ref", "refs/heads/"+a.Branch, tip)
	c.setup(other, "checkout", "-q", "--detach", c.sha)
	if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, rp); err != nil {
		t.Logf("refused: %v", err)
		return
	}
	t.Errorf("FINDING: branch deleted at an unshown tip %s", tip)
}

// R2b: info/exclude '*' hides every untracked file from the loss list.
func TestReviewExcludeAll(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	a, path := addSafe(t, c, "delegate/aid_9")
	c.write(filepath.Join(path, "work.go"), "package x\n")
	c.write(filepath.Join(c.R, ".git", "info", "exclude"), "*\n")
	_, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("loss %+v", loss)
	if len(loss.Untracked)+len(loss.Ignored) == 0 {
		rp, _, _ := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
		if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, rp); err == nil {
			if _, err := os.Lstat(filepath.Join(path, "work.go")); err != nil {
				t.Errorf("FINDING: work.go deleted, never listed (info/exclude '*')")
			}
		}
	}
}

// R4b: the symlinked worktrees folder: what is left after the failed apply.
func TestReviewWorktreesSymlinkLeftovers(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	outside := filepath.Join(c.D, "outside")
	_ = os.MkdirAll(outside, 0o755)
	_ = os.RemoveAll(filepath.Join(c.R, ".git", "worktrees"))
	_ = os.Symlink(outside, filepath.Join(c.R, ".git", "worktrees"))
	path := c.newPath("safe")
	a := SafeAdd{Checkout: c.R, Path: path, Branch: "delegate/aid_4", Start: c.sha}
	plan, err := PlanSafeAdd(c.ctx, a)
	if err != nil {
		t.Logf("refused at plan: %v", err)
		if ents, _ := os.ReadDir(outside); len(ents) != 0 {
			t.Errorf("a refused plan wrote outside: %v", ents)
		}
		return
	}
	err = ApplySafeAdd(c.ctx, a, plan)
	t.Logf("apply: %v", err)
	_ = filepath.Walk(outside, func(p string, info os.FileInfo, err error) error {
		if err == nil && p != outside {
			t.Logf("left outside: %s", p)
		}
		return nil
	})
	if _, err := plainGit(c, c.R, "rev-parse", "--verify", "-q", "refs/heads/"+a.Branch); err == nil {
		t.Logf("branch left: yes")
	}
	if _, err := os.Lstat(path); err == nil {
		t.Logf("worktree folder left: yes")
	}
}

// R8: a local core.hooksPath lists any folder's names into the plan.
func TestReviewHooksPathListing(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	priv := filepath.Join(c.D, "private-ssh")
	_ = os.MkdirAll(priv, 0o700)
	c.write(filepath.Join(priv, "id_ed25519_work_client_acme"), "k")
	c.setup(c.R, "config", "core.hooksPath", priv)
	plan, err := PlanSafeAdd(c.ctx, SafeAdd{Checkout: c.R, Path: c.newPath("x"), Branch: "delegate/aid_h", Start: c.sha})
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("hooks in plan: %q", plan.Hooks)
	for _, h := range plan.Hooks {
		if strings.Contains(h, "id_ed25519") {
			t.Errorf("FINDING: a core.hooksPath folder's file names reach the plan: %q", h)
		}
	}
	if len(plan.Hooks) != 1 || !strings.HasPrefix(plan.Hooks[0], "core.hooksPath ") {
		t.Errorf("the configured hooksPath is not shown: %q", plan.Hooks)
	}
}

// R9: ESC in a hook/filter name and a hook file name reaches the plan.
func TestReviewEscInPlan(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	c.hook(filepath.Join(c.R, ".git", "hooks"), "post-checkout\x1b[2K", "x")
	c.appendFile(filepath.Join(c.R, ".git", "config"), "[hook \"n\x1b[1A\"]\n\tevent = post-checkout\n[filter \"f\x1b[2K\"]\n\tclean = cat\n")
	plan, err := PlanSafeAdd(c.ctx, SafeAdd{Checkout: c.R, Path: c.newPath("x"), Branch: "delegate/aid_e", Start: c.sha})
	if err != nil {
		t.Logf("refused: %v", err)
		return
	}
	t.Logf("hooks %q filters %q", plan.Hooks, plan.Filters)
	for _, s := range append(append([]string{}, plan.Hooks...), plan.Argv...) {
		if strings.ContainsRune(s, 0x1b) {
			t.Errorf("FINDING: ESC in plan: %q", s)
			break
		}
	}
}

// R10: -O<file> passes checkArgs.
func TestReviewDashO(t *testing.T) {
	for _, args := range [][]string{{"diff", "-O/etc/passwd"}, {"diff", "--rotate-to=x"}, {"cat-file", "--textc", "x"}, {"log", "--outp=x"}} {
		if err := checkArgs(args); err == nil {
			t.Errorf("FINDING: checkArgs accepts %q", args)
		}
	}
}

// R11: a symlinked parent sends the worktree elsewhere; the plan shows the link path.
func TestReviewSymlinkParent(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	elsewhere := filepath.Join(c.D, "af-home", "ai")
	_ = os.MkdirAll(elsewhere, 0o700)
	root := filepath.Join(c.D, "wtroot")
	_ = os.MkdirAll(root, 0o700)
	_ = os.Symlink(elsewhere, filepath.Join(root, "target"))
	path := filepath.Join(root, "target", "delegate", "aid_s")
	a := SafeAdd{Checkout: c.R, Path: path, Branch: "delegate/aid_s", Start: c.sha}
	plan, err := PlanSafeAdd(c.ctx, a)
	if err != nil {
		t.Logf("refused %v", err)
		return
	}
	if err := ApplySafeAdd(c.ctx, a, plan); err != nil {
		t.Fatal(err)
	}
	t.Logf("writes shown: %q", plan.Writes[0])
	shown := false
	for _, n := range plan.Notes {
		shown = shown || strings.Contains(n, "really lands at") && strings.Contains(n, "af-home")
	}
	if !shown {
		t.Errorf("FINDING: the plan does not show where a linked parent sends the worktree: %q", plan.Notes)
	}
	if _, err := os.Lstat(filepath.Join(elsewhere, "delegate", "aid_s", "a.txt")); err == nil {
		t.Logf("worktree actually at %s", filepath.Join(elsewhere, "delegate", "aid_s"))
	}
}

// Review 7: every diff driver's textconv and command are emptied in the
// -c list, and a driver name with a hidden character is refused.
func TestReviewDiffDriverOverrides(t *testing.T) {
	a, err := analyze([]cfgEntry{{Scope: "local", Key: "diff.evil.textconv", Value: "x", HasValue: true}}, "/h")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"diff.evil.textconv=", "diff.evil.command="} {
		if !slices.Contains(a.overrides, want) {
			t.Errorf("no %s in %q", want, a.overrides)
		}
	}
	if _, err := analyze([]cfgEntry{{Scope: "local", Key: "diff.e\x1bvil.command", Value: "x", HasValue: true}}, "/h"); refusalCode(err) != CodeGitConfigName {
		t.Errorf("a hidden character in a driver name: %v", err)
	}
}

// The re-review's cases: signature formats, the cap swap, an ordinary
// LFS repository. Each FINDING line is a failure.

func TestR2SignatureFormats(t *testing.T) {
	c := newCase(t)
	gpg := c.mk("gpg")
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	// a tag object carrying a fake PGP signature block
	body := "object " + c.sha + "\ntype commit\ntag v1\ntagger t <t@example.com> 0 +0000\n\nmsg\n-----BEGIN PGP SIGNATURE-----\n\nxx\n-----END PGP SIGNATURE-----\n"
	c.write(filepath.Join(c.D, "tagobj"), body)
	cmd := c.setup(c.R, "hash-object", "-t", "tag", "-w", filepath.Join(c.D, "tagobj"))
	c.setup(c.R, "update-ref", "refs/tags/v1", cmd)
	c.setup(c.R, "config", "gpg.program", gpg)
	for _, f := range []string{"%(*signature)", "%(signature)", "%(contents:signature)", "%(*contents:signature)", "%(signature:grade)", "%(describe)"} {
		c.clearMarkers()
		_, _ = c.control(c.R, "for-each-ref", "--format="+f)
		ctl := c.markers()
		c.clearMarkers()
		_, err := SafeGit(c.ctx, c.R, "for-each-ref", "--format="+f)
		t.Logf("%s: control=%v safe err=%v markers=%v", f, ctl, err, c.markers())
		if len(c.markers()) > 0 {
			t.Errorf("FINDING: %s ran gpg", f)
		}
	}
}

func TestR2CapSwap(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	a, path := addSafe(t, c, "delegate/aid_c")
	for i := 0; i < 55; i++ {
		c.write(filepath.Join(path, fmt.Sprintf("f%02d.txt", i)), "x\n")
	}
	rp, loss, err := PlanSafeRemove(c.ctx, c.R, path, a.Branch)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("shown %d untracked, more %d", len(loss.Untracked), loss.More)
	_ = os.Remove(filepath.Join(path, "f54.txt"))
	c.write(filepath.Join(path, "zz-UNSHOWN-work.go"), "x\n")
	if err := ApplySafeRemove(c.ctx, c.R, path, a.Branch, rp); err != nil {
		t.Logf("refused: %v", err)
		return
	}
	t.Errorf("FINDING: a swapped entry beyond the cap was removed unseen")
}

func TestR2DerefSignature(t *testing.T) {
	c := newCase(t)
	gpg := c.mk("gpg")
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	tree := c.setup(c.R, "rev-parse", "HEAD^{tree}")
	body := "tree " + tree + "\nauthor t <t@example.com> 0 +0000\ncommitter t <t@example.com> 0 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n xx\n -----END PGP SIGNATURE-----\n\nsigned\n"
	c.write(filepath.Join(c.D, "cobj"), body)
	sc := c.setup(c.R, "hash-object", "-t", "commit", "-w", filepath.Join(c.D, "cobj"))
	c.setup(c.R, "update-ref", "refs/heads/signed", sc)
	c.setup(c.R, "tag", "-a", "-m", "t", "vt", sc)
	c.setup(c.R, "config", "gpg.program", gpg)
	for _, f := range []string{"%(signature)", "%(*signature)", "%(*signature:grade)"} {
		c.clearMarkers()
		_, _ = c.control(c.R, "for-each-ref", "--format="+f)
		ctl := c.markers()
		c.clearMarkers()
		_, err := SafeGit(c.ctx, c.R, "for-each-ref", "--format="+f)
		t.Logf("%s: control=%v safe err=%v markers=%v", f, ctl, err, c.markers())
		if len(c.markers()) > 0 {
			t.Errorf("FINDING: %s ran gpg through SafeGit", f)
		}
	}
}

func TestR2OrdinaryLFSRepo(t *testing.T) {
	c := newCase(t)
	lfs := c.mk("lfs")
	c.hook(filepath.Join(c.R, ".git", "hooks"), "post-checkout", "hookfile")
	c.hook(filepath.Join(c.R, ".git", "hooks"), "reference-transaction", "reftx")
	c.write(".gitattributes", "*.bin filter=lfs diff=lfs merge=lfs -text\n")
	c.write("big.bin", "version https://git-lfs.github.com/spec/v1\n")
	c.write(".gitignore", "node_modules/\n")
	c.setup(c.R, "add", ".gitattributes", ".gitignore")
	c.setup(c.R, "add", "big.bin")
	c.setup(c.R, "commit", "-qm", "init")
	c.sha = c.setup(c.R, "rev-parse", "HEAD")
	c.appendFile(filepath.Join(c.home, ".gitconfig"), "[filter \"lfs\"]\n\tclean = "+lfs+" clean\n\tsmudge = "+lfs+" smudge\n\tprocess = "+lfs+" process\n\trequired = true\n")
	if m := addWorktreeControl(c); len(m) == 0 {
		t.Fatal("control showed nothing")
	} else {
		t.Logf("control %v", m)
	}
	c.clearMarkers()
	c.safeRun("delegate/aid_l", func(wt string) {
		c.write(filepath.Join(wt, "node_modules", "x.js"), "x\n")
		c.write(filepath.Join(wt, "new.bin"), "y\n")
	})
	c.expectNoMarkers("ordinary LFS repo")
}

// Re-review 1 and 3: the -c list sets every signing program to an
// absolute program that exits non-zero, and log's default format to git's.
func TestR2SigningProgramsOff(t *testing.T) {
	if fi, err := os.Stat(noProgram); err != nil || !fi.Mode().IsRegular() {
		t.Fatalf("%s is not a program here: %v", noProgram, err)
	}
	for _, want := range []string{"gpg.program=/usr/bin/false", "gpg.openpgp.program=/usr/bin/false", "gpg.x509.program=/usr/bin/false", "gpg.ssh.program=/usr/bin/false", "format.pretty=medium"} {
		if !slices.Contains(fixedOverrides("/h"), want) {
			t.Errorf("no %s", want)
		}
	}
	if err := checkArgs([]string{"for-each-ref", "--format=%(refname)"}); err != nil {
		t.Errorf("agentflow's own format: %v", err)
	}
}

// Apple's git lists its installation file with scope "unknown". With the
// system configuration read (no GIT_CONFIG_NOSYSTEM), the safe commands
// still list, plan and refuse nothing for it. Skipped, saying so, on a git
// without such a file.
func TestSafeListingWithInstallFile(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	env := c.env
	env.NoSystemConfig = false
	r := runner{env: env}
	files := r.installFiles(c.ctx, c.R)
	if len(files) == 0 {
		t.Skip("this git has no <prefix>/share/git-core/gitconfig: the unknown-scope rule is not proven on it")
	}
	if _, err := os.Stat(files[0]); err != nil {
		t.Skipf("this git's installation file %s is absent: the unknown-scope rule is not proven on it", files[0])
	}
	ctx := WithSafeEnv(c.ctx, env)
	es, err := r.listing(ctx, c.R)
	if err != nil {
		t.Fatalf("listing with the installation file: %v", err)
	}
	unknown := 0
	for _, e := range es {
		if e.Scope == "unknown" {
			unknown++
		}
	}
	t.Logf("%d entries from %s with scope unknown", unknown, files[0])
	if _, err := PlanSafeAdd(ctx, SafeAdd{Checkout: c.R, Path: c.newPath("inst"), Branch: "delegate/aid_inst", Start: c.sha}); err != nil {
		t.Fatalf("plan with the installation file: %v", err)
	}
}
