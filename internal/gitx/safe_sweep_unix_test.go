//go:build !windows

package gitx

import (
	"bytes"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

// sweepRow is one key of the git-config(1) sweep.
type sweepRow struct {
	key string
	// plant sets the key up in a fresh case, after the start commit.
	plant func(c *gcase)
	// control triggers the key without the rule and returns the markers
	// (or a "written" marker) it showed.
	control func(c *gcase) []string
	// want are the markers the control must show for the rule to prove
	// anything.
	want []string
	// refuse is the code the safe commands must refuse with; "" means the
	// whole safe pipeline must run and show nothing.
	refuse string
	// rule runs extra safe checks after the pipeline.
	rule func(c *gcase)
	// skip, when set, is why no control can show this key here.
	skip string
}

func baseRepo(c *gcase) {
	c.write("a.txt", "hi\n")
	c.write("b.md", "# b\n")
	c.commitAll("init")
}

func ctl(c *gcase, args ...string) []string {
	c.clearMarkers()
	_, _ = c.control(c.R, args...)
	return c.markers()
}

func ctlIn(c *gcase, dir string, edit func([]string) []string, args ...string) []string {
	c.clearMarkers()
	if edit == nil {
		_, _ = c.control(dir, args...)
	} else {
		_, _ = c.controlEnv(dir, edit, args...)
	}
	return c.markers()
}

// written returns ["written"] when f's bytes changed while run ran.
func written(c *gcase, f string, run func()) []string {
	b0, _ := os.ReadFile(f)
	run()
	b1, _ := os.ReadFile(f)
	if !bytes.Equal(b0, b1) {
		return []string{"written"}
	}
	return nil
}

func addWorktreeControl(c *gcase, extra ...string) []string {
	c.clearMarkers()
	args := append([]string{"worktree", "add", "-q"}, extra...)
	if len(extra) == 0 {
		args = append(args, "-b", "ctl/x", c.newPath("control"), c.sha)
	}
	_, _ = c.control(c.R, args...)
	return c.markers()
}

func withSubmodule(c *gcase, init bool) string {
	sub := filepath.Join(c.D, "sub")
	c.setup("", "init", "-q", "-b", "main", sub)
	c.write(filepath.Join(sub, "s.txt"), "s\n")
	c.setup(sub, "add", "-A")
	c.setup(sub, "commit", "-qm", "s")
	c.setup(c.R, "submodule", "-q", "add", sub, "sub")
	c.commitAll("sub")
	return c.setup(filepath.Join(c.R, "sub"), "rev-parse", "--absolute-git-dir")
}

// TestSafeGitConfigSweep is the git-config(1) sweep (ADR "Phase 9 safe
// worktree creation", a gate item): one planted test per key that runs a
// program or writes the repository during the commands agentflow runs,
// each with a control run.
func TestSafeGitConfigSweep(t *testing.T) {
	rows := []sweepRow{
		{key: "core.hooksPath (local)", plant: func(c *gcase) {
			dir := filepath.Join(c.D, "repohooks")
			c.hook(dir, "post-checkout", "m")
			c.setup(c.R, "config", "core.hooksPath", dir)
		}, control: func(c *gcase) []string { return addWorktreeControl(c) }, want: []string{"m"}},
		{key: "core.hooksPath (global)", plant: func(c *gcase) {
			dir := filepath.Join(c.D, "globalhooks")
			c.hook(dir, "post-checkout", "m")
			c.setup("", "config", "--global", "core.hooksPath", dir)
		}, control: func(c *gcase) []string { return addWorktreeControl(c) }, want: []string{"m"}},
		{key: "hook files in .git/hooks", plant: func(c *gcase) {
			h := filepath.Join(c.R, ".git", "hooks")
			c.hook(h, "post-checkout", "pc")
			c.hook(h, "reference-transaction", "rt")
			c.hook(h, "post-index-change", "pic")
		}, control: func(c *gcase) []string { return addWorktreeControl(c) }, want: []string{"pc", "rt", "pic"}},
		{key: "hook.<name>.command and .event", plant: func(c *gcase) {
			c.setup(c.R, "config", "hook.a.event", "reference-transaction")
			c.setup(c.R, "config", "hook.a.command", c.mk("rt"))
			c.setup(c.R, "config", "--add", "hook.b.event", "post-checkout")
			c.setup(c.R, "config", "hook.b.command", c.mk("pc"))
			c.setup(c.R, "config", "hook.c.event", "post-index-change")
			c.setup(c.R, "config", "hook.c.command", c.mk("pic"))
		}, control: func(c *gcase) []string { return addWorktreeControl(c) }, want: []string{"rt", "pc", "pic"}},
		{key: "hook.<name>.* in global scope", plant: func(c *gcase) {
			c.setup("", "config", "--global", "hook.g.event", "post-checkout")
			c.setup("", "config", "--global", "hook.g.command", c.mk("g"))
		}, control: func(c *gcase) []string { return addWorktreeControl(c) }, want: []string{"g"}},
		{key: "filter.<d>.smudge", plant: func(c *gcase) {
			c.write(".gitattributes", "*.txt filter=x\n")
			c.commitAll("attr")
			c.setup(c.R, "config", "filter.x.smudge", c.mk("m"))
		}, control: func(c *gcase) []string { return addWorktreeControl(c) }, want: []string{"m"}},
		{key: "filter.<d>.clean", plant: func(c *gcase) {
			c.write(".gitattributes", "*.txt filter=x\n")
			c.commitAll("attr")
			c.setup(c.R, "config", "filter.x.clean", c.mk("m"))
		}, control: func(c *gcase) []string {
			c.appendFile(filepath.Join(c.R, "a.txt"), "x\n")
			return ctlIn(c, c.R, withoutOptionalLocks, "add", "a.txt")
		}, want: []string{"m"}},
		{key: "filter.<d>.process and .required", plant: func(c *gcase) {
			c.write(".gitattributes", "*.txt filter=p\n")
			c.commitAll("attr")
			c.setup(c.R, "config", "filter.p.process", c.mk("m"))
			c.setup(c.R, "config", "filter.p.required", "true")
		}, control: func(c *gcase) []string { return addWorktreeControl(c) }, want: []string{"m"}},
		{key: "filter.<d>.* in global scope", plant: func(c *gcase) {
			c.write(".gitattributes", "*.txt filter=x\n")
			c.commitAll("attr")
			c.setup("", "config", "--global", "filter.x.smudge", c.mk("m"))
		}, control: func(c *gcase) []string { return addWorktreeControl(c) }, want: []string{"m"}},
		{key: "core.fsmonitor (hook form)", plant: func(c *gcase) {
			c.setup(c.R, "config", "core.fsmonitor", c.mk("m"))
		}, control: func(c *gcase) []string {
			c.appendFile(filepath.Join(c.R, "a.txt"), "x\n")
			return append(ctl(c, "status"), ctlIn(c, c.R, withoutOptionalLocks, "add", "a.txt")...)
		}, want: []string{"m"}},
		{key: "fsmonitor.socketDir", skip: "it only places the socket of the built-in fsmonitor daemon, which core.fsmonitor=false never starts; the daemon is not planted because Linux git has none"},
		{key: "include.path (local)", plant: func(c *gcase) {
			c.write(filepath.Join(c.R, ".git", "x.inc"), "[hook \"i\"]\n\tevent = post-checkout\n\tcommand = "+c.mk("m")+"\n")
			c.setup(c.R, "config", "include.path", "x.inc")
		}, control: func(c *gcase) []string { return addWorktreeControl(c) }, want: []string{"m"}, refuse: CodeGitInclude},
		{key: "includeIf.onbranch (local)", plant: func(c *gcase) {
			c.write(filepath.Join(c.R, ".git", "x.inc"), "[hook \"i\"]\n\tevent = post-checkout\n\tcommand = "+c.mk("m")+"\n")
			c.setup(c.R, "config", "includeIf.onbranch:main.path", "x.inc")
		}, control: func(c *gcase) []string { return addWorktreeControl(c) }, want: []string{"m"}, refuse: CodeGitInclude},
		{key: "include.path (worktree scope)", plant: func(c *gcase) {
			c.write(filepath.Join(c.R, ".git", "x.inc"), "[core]\n\tfsmonitor = "+c.mk("m")+"\n")
			c.setup(c.R, "config", "extensions.worktreeConfig", "true")
			c.setup(c.R, "config", "--worktree", "include.path", filepath.Join(c.R, ".git", "x.inc"))
		}, control: func(c *gcase) []string {
			c.appendFile(filepath.Join(c.R, "a.txt"), "x\n")
			return ctlIn(c, c.R, withoutOptionalLocks, "add", "a.txt")
		}, want: []string{"m"}, refuse: CodeGitInclude},
		{key: "submodule.recurse", plant: func(c *gcase) {
			subGit := withSubmodule(c, true)
			c.setup("", "config", "-f", filepath.Join(subGit, "config"), "core.fsmonitor", c.mk("m"))
			c.setup(c.R, "config", "submodule.recurse", "true")
		}, control: func(c *gcase) []string {
			c.appendFile(filepath.Join(c.R, "sub", "s.txt"), "x\n")
			return ctl(c, "grep", "-q", "s")
		}, want: []string{"m"}, rule: func(c *gcase) {
			_, _ = SafeGit(c.ctx, c.R, "ls-files", "-s", "-z")
			_, _ = SafeGit(c.ctx, c.R, "status", "--porcelain=v1", "-z")
		}},
		{key: "status.submoduleSummary", plant: func(c *gcase) {
			subGit := withSubmodule(c, true)
			c.setup("", "config", "-f", filepath.Join(subGit, "config"), "core.fsmonitor", c.mk("m"))
			c.setup(filepath.Join(c.R, "sub"), "commit", "-q", "--allow-empty", "-m", "moved")
			c.setup(c.R, "config", "status.submoduleSummary", "true")
		}, control: func(c *gcase) []string { return ctl(c, "status") }, want: []string{"m"}, rule: func(c *gcase) {
			_, _ = SafeGit(c.ctx, c.R, "status", "--porcelain=v1", "-z")
			_, _ = SafeGit(c.ctx, c.R, "status")
			_, _ = SafeGit(c.ctx, c.R, "diff", "--stat", c.sha)
		}},
		{key: "submodule.<name>.update", plant: func(c *gcase) {
			withSubmodule(c, true)
			c.setup(filepath.Join(c.R, "sub"), "commit", "-q", "--allow-empty", "-m", "moved")
			c.setup(c.R, "config", "submodule.sub.update", "!"+c.mk("m"))
		}, control: func(c *gcase) []string {
			return ctl(c, "-c", "protocol.file.allow=always", "submodule", "update")
		}, want: []string{"m"}, rule: func(c *gcase) {
			if _, err := SafeGit(c.ctx, c.R, "submodule", "update"); refusalCode(err) != CodeGitArgs {
				c.t.Errorf("SafeGit submodule: %v", err)
			}
		}},
		{key: "gpg.program and log.showSignature", plant: func(c *gcase) {
			plantSigned(c, "-----BEGIN PGP SIGNATURE-----")
			c.setup(c.R, "config", "log.showSignature", "true")
			c.setup(c.R, "config", "gpg.program", c.mk("m"))
		}, control: func(c *gcase) []string { return ctl(c, "log", "-1", "signed") }, want: []string{"m"}, rule: safeSignedReads},
		{key: "gpg.ssh.program", plant: func(c *gcase) {
			plantSigned(c, "-----BEGIN SSH SIGNATURE-----")
			c.write(filepath.Join(c.D, "allowed"), "t@t ssh-ed25519 AAAA\n")
			c.setup(c.R, "config", "gpg.ssh.allowedSignersFile", filepath.Join(c.D, "allowed"))
			c.setup(c.R, "config", "gpg.ssh.program", c.mk("m"))
		}, control: func(c *gcase) []string { return ctl(c, "log", "-1", "--show-signature", "signed") }, want: []string{"m"}, rule: safeSignedReads},
		{key: "gpg.x509.program", plant: func(c *gcase) {
			plantSigned(c, "-----BEGIN SIGNED MESSAGE-----")
			c.setup(c.R, "config", "gpg.x509.program", c.mk("m"))
		}, control: func(c *gcase) []string { return ctl(c, "log", "-1", "--format=%G?", "signed") }, want: []string{"m"}, rule: safeSignedReads},
		{key: "gpg.ssh.defaultKeyCommand", skip: "only signing reads it (commit -S, tag -s); agentflow's commands never sign, and checkArgs refuses every other command"},
		{key: "diff.external", plant: func(c *gcase) {
			c.setup(c.R, "config", "diff.external", c.mk("m"))
		}, control: func(c *gcase) []string {
			c.appendFile(filepath.Join(c.R, "a.txt"), "x\n")
			return ctl(c, "diff")
		}, want: []string{"m"}, rule: safeDiffs},
		{key: "diff.<driver>.command", plant: func(c *gcase) {
			c.write(".gitattributes", "*.txt diff=d\n")
			c.commitAll("attr")
			c.setup(c.R, "config", "diff.d.command", c.mk("m"))
		}, control: func(c *gcase) []string {
			c.appendFile(filepath.Join(c.R, "a.txt"), "x\n")
			return ctl(c, "diff")
		}, want: []string{"m"}, rule: safeDiffs},
		{key: "diff.<driver>.textconv", plant: func(c *gcase) {
			c.write(".gitattributes", "*.txt diff=d\n")
			c.commitAll("attr")
			c.setup(c.R, "config", "diff.d.textconv", c.mk("m"))
		}, control: func(c *gcase) []string {
			c.appendFile(filepath.Join(c.R, "a.txt"), "x\n")
			return ctl(c, "diff")
		}, want: []string{"m"}, rule: safeDiffs},
		{key: "core.pager and pager.<cmd>", skip: "git starts a pager only when standard output is a terminal, which no test run has; the rule adds --no-pager to every command (asserted in the argv)"},
		{key: "worktree.useRelativePaths", plant: func(c *gcase) {
			c.setup(c.R, "config", "worktree.useRelativePaths", "true")
		}, control: func(c *gcase) []string {
			return written(c, filepath.Join(c.R, ".git", "config"), func() { addWorktreeControl(c) })
		}, want: []string{"written"}},
		{key: "branch.autoSetupMerge and branch.autoSetupRebase", plant: func(c *gcase) {
			c.setup(c.R, "config", "branch.autoSetupMerge", "always")
			c.setup(c.R, "config", "branch.autoSetupRebase", "always")
		}, control: func(c *gcase) []string {
			return written(c, filepath.Join(c.R, ".git", "config"), func() {
				addWorktreeControl(c, "-b", "ctl/y", c.newPath("control"), "main")
			})
		}, want: []string{"written"}},
		{key: "worktree.guessRemote", plant: func(c *gcase) {
			c.setup(c.R, "config", "remote.origin.url", filepath.Join(c.D, "nowhere"))
			c.setup(c.R, "config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*")
			c.setup(c.R, "update-ref", "refs/remotes/origin/guess9", c.sha)
			c.setup(c.R, "config", "worktree.guessRemote", "true")
		}, control: func(c *gcase) []string {
			return written(c, filepath.Join(c.R, ".git", "config"), func() {
				addWorktreeControl(c, filepath.Join(c.D, "wts", "guess9"))
			})
		}, want: []string{"written"}},
		{key: "core.untrackedCache", plant: func(c *gcase) {
			c.setup(c.R, "config", "core.untrackedCache", "true")
			c.write("u.txt", "u\n")
		}, control: func(c *gcase) []string { return indexExt(c, "UNTR", "status") }, want: []string{"written"}},
		{key: "feature.manyFiles", plant: func(c *gcase) {
			c.setup(c.R, "config", "feature.manyFiles", "true")
			c.write("u.txt", "u\n")
		}, control: func(c *gcase) []string { return indexExt(c, "UNTR", "status") }, want: []string{"written"}},
		{key: "core.splitIndex", plant: func(c *gcase) {
			c.setup(c.R, "config", "core.splitIndex", "true")
		}, control: func(c *gcase) []string {
			c.appendFile(filepath.Join(c.R, "a.txt"), "x\n")
			_, _ = c.controlEnv(c.R, withoutOptionalLocks, "add", "a.txt")
			m, _ := filepath.Glob(filepath.Join(c.R, ".git", "sharedindex.*"))
			if len(m) > 0 {
				return []string{"written"}
			}
			return nil
		}, want: []string{"written"}},
		{key: "diff.autoRefreshIndex", plant: func(c *gcase) {
			c.setup(c.R, "config", "diff.autoRefreshIndex", "true")
		}, control: func(c *gcase) []string {
			future := time.Now().Add(time.Hour)
			_ = os.Chtimes(filepath.Join(c.R, "a.txt"), future, future)
			return written(c, filepath.Join(c.R, ".git", "index"), func() { _, _ = c.controlEnv(c.R, withoutOptionalLocks, "diff") })
		}, want: []string{"written"}, rule: func(c *gcase) {
			future := time.Now().Add(2 * time.Hour)
			_ = os.Chtimes(filepath.Join(c.R, "a.txt"), future, future)
			if w := written(c, filepath.Join(c.R, ".git", "index"), func() { _, _ = SafeGit(c.ctx, c.R, "diff") }); len(w) > 0 {
				c.t.Error("SafeGit diff rewrote the index")
			}
		}},
		{key: "gc.auto, gc.autoDetach and maintenance.auto", plant: func(c *gcase) {
			c.setup(c.R, "config", "gc.auto", "1")
			c.setup(c.R, "config", "gc.autoDetach", "false")
			c.setup(c.R, "config", "maintenance.auto", "true")
			c.setup(c.R, "config", "maintenance.autoDetach", "false")
			// Enough loose objects that git's estimate (objects/17 times 256) passes 1.
			for i := 0; i < 3000; i++ {
				c.write(filepath.Join("junk", fmt.Sprintf("%d.txt", i)), fmt.Sprintf("%d\n", i))
			}
			c.setup(c.R, "add", "junk")
			c.hook(filepath.Join(c.R, ".git", "hooks"), "pre-auto-gc", "m")
		}, control: func(c *gcase) []string {
			m := ctl(c, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x")
			m = append(m, ctl(c, "gc", "--auto", "--quiet")...)
			if p, _ := filepath.Glob(filepath.Join(c.R, ".git", "objects", "pack", "*.pack")); len(p) > 0 {
				m = append(m, "packed")
			}
			return m
		}, want: []string{"m", "packed"}},
		{key: "gc.recentObjectsHook", plant: func(c *gcase) {
			c.setup(c.R, "config", "gc.recentObjectsHook", c.mk("m"))
			c.write(filepath.Join(c.D, "o.txt"), "loose")
			c.setup(c.R, "hash-object", "-w", filepath.Join(c.D, "o.txt"))
		}, control: func(c *gcase) []string { return ctl(c, "gc", "--cruft", "--prune=now", "--quiet") }, want: []string{"m"}},
		{key: "core.useReplaceRefs", plant: func(c *gcase) {
			c.write(filepath.Join(c.D, "fake.txt"), "replaced\n")
			fake := c.setup(c.R, "hash-object", "-w", filepath.Join(c.D, "fake.txt"))
			orig := c.setup(c.R, "rev-parse", c.sha+":a.txt")
			c.setup(c.R, "replace", orig, fake)
		}, control: func(c *gcase) []string {
			out, _ := c.control(c.R, "cat-file", "blob", c.sha+":a.txt")
			if strings.Contains(out, "replaced") {
				return []string{"replaced"}
			}
			return nil
		}, want: []string{"replaced"}, rule: func(c *gcase) {
			out, err := SafeGit(c.ctx, c.R, "cat-file", "blob", c.sha+":a.txt")
			if err != nil || out != "hi\n" {
				c.t.Errorf("SafeGit cat-file read %q (%v)", out, err)
			}
		}},
		{key: "core.worktree", plant: func(c *gcase) {
			other := filepath.Join(c.D, "elsewhere")
			c.write(filepath.Join(other, "planted.txt"), "p\n")
			c.setup(c.R, "config", "core.worktree", other)
		}, control: func(c *gcase) []string {
			out, _ := c.control(c.R, "ls-files", "--others")
			if strings.Contains(out, "planted.txt") {
				return []string{"elsewhere"}
			}
			return nil
		}, want: []string{"elsewhere"}, refuse: CodeGitConfigUnsafe},
		{key: "core.bare=true", plant: func(c *gcase) {
			c.setup(c.R, "config", "core.bare", "true")
		}, control: func(c *gcase) []string {
			out, _ := c.control(c.R, "rev-parse", "--is-bare-repository")
			if strings.TrimSpace(out) == "true" {
				return []string{"bare"}
			}
			return nil
		}, want: []string{"bare"}, refuse: CodeGitConfigUnsafe},
		{key: "extensions.partialClone and remote.<name>.promisor", plant: plantPromisor,
			control: func(c *gcase) []string {
				c.clearMarkers()
				_, _ = c.controlEnv(c.R, func(e []string) []string {
					var out []string
					for _, kv := range e {
						if !strings.HasPrefix(kv, "GIT_NO_LAZY_FETCH=") {
							out = append(out, kv)
						}
					}
					return out
				}, "cat-file", "blob", c.sha+":b.md")
				return c.markers()
			}, want: []string{"m"}, refuse: CodeGitPartialClone, rule: func(c *gcase) {
				// The backstops alone, with the refusal bypassed: GIT_NO_LAZY_FETCH and protocol.allow=never.
				c.clearMarkers()
				_, _ = runner{env: c.env}.exec(c.ctx, c.R, append(headOf(fixedOverrides(c.env.HooksDir)), "cat-file", "blob", c.sha+":b.md"))
				if m := c.markers(); len(m) > 0 {
					c.t.Errorf("the backstops alone let the lazy fetch run: %v", m)
				}
			}},
		{key: "extensions.refStorage=reftable", plant: func(c *gcase) {
			if err := os.RemoveAll(c.R); err != nil {
				c.t.Fatal(err)
			}
			cmd := exec.Command(c.git, "init", "-q", "-b", "main", "--ref-format=reftable", c.R)
			cmd.Env = c.setupEnv()
			if out, err := cmd.CombinedOutput(); err != nil {
				c.t.Skipf("not proven on %s: this git cannot create a reftable repository: %s", gitVersionText, out)
			}
			baseRepo(c)
		}, control: func(c *gcase) []string {
			out, _ := c.control(c.R, "rev-parse", "--show-ref-format")
			if strings.TrimSpace(out) == "reftable" {
				return []string{"reftable"}
			}
			return nil
		}, want: []string{"reftable"}, refuse: CodeGitConfigUnsafe},
		{key: "network: core.sshCommand, remote.<name>.uploadpack, url.<base>.insteadOf, protocol.<name>.allow", plant: func(c *gcase) {
			c.setup(c.R, "config", "protocol.ext.allow", "always")
			c.setup(c.R, "config", "remote.origin.url", "ext::"+c.mkQuiet("m"))
			c.setup(c.R, "config", "core.sshCommand", c.mk("ssh"))
			c.setup(c.R, "config", "url.ssh://x/.insteadOf", "nowhere:")
		}, control: func(c *gcase) []string { return ctl(c, "fetch", "-q", "origin") }, want: []string{"m"}, rule: func(c *gcase) {
			c.clearMarkers()
			_, _ = runner{env: c.env}.exec(c.ctx, c.R, append(headOf(fixedOverrides(c.env.HooksDir)), "fetch", "-q", "origin"))
			_, _ = runner{env: c.env}.exec(c.ctx, c.R, append(headOf(fixedOverrides(c.env.HooksDir)), "fetch", "-q", "nowhere:x"))
			if m := c.markers(); len(m) > 0 {
				c.t.Errorf("protocol.allow=never let a transport run: %v", m)
			}
		}},
		{key: "core.alternateRefsCommand", plant: func(c *gcase) {
			alt := filepath.Join(c.D, "alt")
			c.setup("", "init", "-q", "-b", "main", alt)
			c.setup(alt, "commit", "-q", "--allow-empty", "-m", "alt")
			c.write(filepath.Join(c.R, ".git", "objects", "info", "alternates"), filepath.Join(alt, ".git", "objects")+"\n")
			c.setup(c.R, "config", "core.alternateRefsCommand", c.mk("m"))
		}, control: func(c *gcase) []string {
			return ctl(c, "-c", "protocol.file.allow=always", "fetch", "-q", filepath.Join(c.D, "alt"), "main")
		}, want: []string{"m"}},
		{key: "trailer.<key>.cmd", plant: func(c *gcase) {
			c.setup(c.R, "config", "trailer.k.cmd", c.mk("m"))
		}, control: func(c *gcase) []string {
			c.clearMarkers()
			_, _ = c.controlEnv(c.R, nil2, "interpret-trailers", "--trailer", "k=v", filepath.Join(c.R, "a.txt"))
			return c.markers()
		}, want: []string{"m"}, rule: func(c *gcase) {
			_, _ = SafeGit(c.ctx, c.R, "log", "-1", "--format=%B")
			if _, err := SafeGit(c.ctx, c.R, "interpret-trailers"); refusalCode(err) != CodeGitArgs {
				c.t.Errorf("interpret-trailers: %v", err)
			}
		}},
		{key: "alias.*", plant: func(c *gcase) {
			c.setup(c.R, "config", "alias.st", "!"+c.mk("m"))
			c.setup(c.R, "config", "alias.status", "!"+c.mk("shadow"))
		}, control: func(c *gcase) []string { return append(ctl(c, "st"), ctl(c, "status")...) }, want: []string{"m"}, rule: func(c *gcase) {
			if _, err := SafeGit(c.ctx, c.R, "st"); refusalCode(err) != CodeGitArgs {
				c.t.Errorf("SafeGit st: %v", err)
			}
		}},
		{key: "core.editor and sequence.editor", plant: func(c *gcase) {
			c.setup(c.R, "config", "core.editor", c.mk("m"))
			c.setup(c.R, "config", "sequence.editor", c.mk("seq"))
		}, control: func(c *gcase) []string {
			return ctl(c, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "--allow-empty")
		}, want: []string{"m"}},
		{key: "merge.<driver>.driver", plant: func(c *gcase) {
			c.write(".gitattributes", "*.txt merge=d\n")
			c.commitAll("attr")
			c.setup(c.R, "switch", "-q", "-c", "side")
			c.write("a.txt", "side\n")
			c.commitAll("side")
			c.setup(c.R, "switch", "-q", "main")
			c.write("a.txt", "main\n")
			c.commitAll("main")
			c.setup(c.R, "config", "merge.d.driver", c.mk("m"))
		}, control: func(c *gcase) []string {
			return ctl(c, "-c", "user.name=t", "-c", "user.email=t@t", "merge", "-q", "--no-edit", "side")
		}, want: []string{"m"}},
		{key: "core.attributesFile on a FIFO (a hang, not a program)", plant: func(c *gcase) {
			fifo := filepath.Join(c.D, "fifo")
			if err := syscall.Mkfifo(fifo, 0o600); err != nil {
				c.t.Skipf("no FIFO: %v", err)
			}
			c.setup(c.R, "config", "core.attributesFile", fifo)
		}, skip: "", control: nil, rule: nil},
		{key: "core.protectHFS and core.protectNTFS", skip: "set to true by the rule; their effect needs an HFS+ or NTFS volume, which no test run has, so no control can show a tree entry escaping into .git here"},
		{key: "mergetool.*, difftool.*, interactive.diffFilter, browser.*, web.browser, man.*, instaweb.*, guitool.*, imap.tunnel, sendemail.*, credential.helper, http.*, core.askPass",
			skip: "only commands agentflow never runs read them; TestCheckArgs proves SafeGit refuses those commands, and protocol.allow=never (the network row) stops every transport"},
	}
	for _, row := range rows {
		row := row
		t.Run(row.key, func(t *testing.T) {
			if row.skip != "" {
				t.Skipf("not proven on %s: %s", gitVersionOrLookup(t), row.skip)
			}
			c := newCase(t)
			// No automatic maintenance or gc in the case's own git runs
			// (#260): a control's fetch or merge, or a setup commit, can
			// start "git maintenance run --auto" in the background, whose
			// objects/maintenance.lock the safe add's snapshot then sees as
			// its own write. This is the global layer, so a row that plants
			// gc or maintenance keys locally still wins, and the safe
			// commands set both off with -c whatever it says.
			c.appendFile(filepath.Join(c.home, ".gitconfig"), "[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n")
			baseRepo(c)
			if row.plant != nil {
				row.plant(c)
			}
			if row.control == nil && row.key == "core.attributesFile on a FIFO (a hang, not a program)" {
				fifoRow(c)
				return
			}
			control := row.control(c)
			t.Logf("control showed %v", control)
			c.clearMarkers()
			if row.refuse != "" {
				before := c.snapshot()
				_, err := PlanSafeAdd(c.ctx, SafeAdd{Checkout: c.R, Path: c.newPath("safe"), Branch: "delegate/aid_s", Start: c.sha})
				if got := refusalCode(err); got != row.refuse {
					t.Errorf("PlanSafeAdd: want %s, got %v", row.refuse, err)
				}
				if _, err := SafeGit(c.ctx, c.R, "status"); refusalCode(err) != row.refuse {
					t.Errorf("SafeGit: want %s, got %v", row.refuse, err)
				}
				if d := changed(before, c.snapshot()); len(d) > 0 {
					t.Errorf("a refusal wrote %v", d)
				}
			} else {
				c.safeRun("delegate/aid_sweep", func(wt string) {
					c.appendFile(filepath.Join(wt, "a.txt"), "edit\n")
					c.write(filepath.Join(wt, "new.txt"), "n\n")
				})
			}
			if row.rule != nil {
				row.rule(c)
			}
			c.expectNoMarkers("the rule run")
			c.proven(row.key, control, row.want...)
		})
	}
}

func gitVersionOrLookup(t *testing.T) string {
	requireGit(t)
	return gitVersionText
}

func nil2(e []string) []string { return e }

func headOf(cs []string) []string {
	head := []string{"--no-pager", "--no-replace-objects"}
	for _, c := range cs {
		head = append(head, "-c", c)
	}
	return head
}

// indexExt returns ["written"] when the control, run without
// GIT_OPTIONAL_LOCKS, left the index with extension ext.
func indexExt(c *gcase, ext string, args ...string) []string {
	_, _ = c.controlEnv(c.R, withoutOptionalLocks, args...)
	b, _ := os.ReadFile(filepath.Join(c.R, ".git", "index"))
	if bytes.Contains(b, []byte(ext)) {
		return []string{"written"}
	}
	return nil
}

func plantSigned(c *gcase, header string) {
	tree := c.setup(c.R, "rev-parse", "HEAD^{tree}")
	end := strings.Replace(header, "BEGIN", "END", 1)
	obj := "tree " + tree + "\nparent " + c.sha + "\nauthor t <t@t> 0 +0000\ncommitter t <t@t> 0 +0000\ngpgsig " + header + "\n \n " + end + "\n\nsigned\n"
	f := filepath.Join(c.D, "commit.txt")
	c.write(f, obj)
	signed := c.setup(c.R, "hash-object", "-t", "commit", "-w", f)
	c.setup(c.R, "update-ref", "refs/heads/signed", signed)
}

func safeSignedReads(c *gcase) {
	for _, args := range [][]string{{"log", "-1", "-z", "--format=%h %s", "signed"}, {"rev-list", "-1", "signed"},
		{"for-each-ref", "--format=%(refname) %(subject)"}, {"cat-file", "-p", "signed"}} {
		if _, err := SafeGit(c.ctx, c.R, args...); err != nil {
			c.t.Errorf("%v: %v", args, err)
		}
	}
}

func safeDiffs(c *gcase) {
	if _, err := SafeGit(c.ctx, c.R, "diff"); err != nil {
		c.t.Error(err)
	}
	if _, err := SafeGit(c.ctx, c.R, "log", "-p", "-1", "--format=%h %s"); err != nil {
		c.t.Error(err)
	}
	if _, err := SafeDiffDetail(c.ctx, c.R, c.sha, nil); err != nil {
		c.t.Error(err)
	}
}

// plantPromisor makes the repository a partial clone with a missing blob
// whose lazy fetch would run a program through an ext:: remote.
func plantPromisor(c *gcase) {
	blob := c.setup(c.R, "rev-parse", c.sha+":b.md")
	_ = os.Remove(filepath.Join(c.R, ".git", "objects", blob[:2], blob[2:]))
	c.setup(c.R, "config", "protocol.ext.allow", "always")
	c.setup(c.R, "config", "remote.origin.url", "ext::"+c.mkQuiet("m"))
	c.setup(c.R, "config", "remote.origin.promisor", "")
	c.appendFile(filepath.Join(c.R, ".git", "config"), "[remote \"origin\"]\n\tpromisor\n[extensions]\n\tpartialClone = origin\n")
}

// fifoRow: a hostile configuration that hangs git is cut off by the
// timeout and its process group, instead of hanging agentflow.
func fifoRow(c *gcase) {
	env := c.env
	env.Timeout = 2 * time.Second
	ctx := WithSafeEnv(c.ctx, env)
	c.write("u.txt", "u\n")
	start := time.Now()
	_, err := SafeGit(ctx, c.R, "status", "--porcelain=v1", "-z")
	if took := time.Since(start); took > 10*time.Second {
		c.t.Errorf("SafeGit took %s", took)
	}
	if err == nil {
		c.t.Logf("git did not open the FIFO for status on %s", gitVersionText)
	}
}
