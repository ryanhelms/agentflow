//go:build !windows

package gitx

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"
)

// The planted tests (ADR "Phase 9 safe worktree creation", evidence and
// sweep). Every repository lives in t.TempDir(); setup git runs with
// GIT_CONFIG_GLOBAL in the case's home and GIT_CONFIG_NOSYSTEM=1; the safe
// commands run with NoSystemConfig and that home. Each planted key runs a
// control first: the same or a triggering git command with the fixed
// environment but without the refusals and -c list. A control that shows
// no marker skips its proof subtest and says what was not proven.

var gitVersionOnce sync.Once
var gitVersionText string

func requireGit(t *testing.T) string {
	t.Helper()
	p, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git not found: nothing about the safe commands is proven")
	}
	gitVersionOnce.Do(func() {
		out, _ := exec.Command(p, "--version").Output()
		gitVersionText = strings.TrimSpace(string(out))
	})
	t.Logf("%s on %s", gitVersionText, goos())
	return p
}

func goos() string {
	out, _ := exec.Command("uname", "-sr").Output()
	return strings.TrimSpace(string(out))
}

// gcase is one planted repository.
type gcase struct {
	t       *testing.T
	git     string
	D       string // the case folder, resolved
	R       string // the primary checkout
	M       string // the markers folder
	home    string
	env     SafeEnv
	ctx     context.Context
	sha     string // the start commit
	counter int
}

func newCase(t *testing.T) *gcase {
	t.Helper()
	git := requireGit(t)
	// A folder name without shell characters: config hooks and filters
	// run through the shell, and test names hold parentheses.
	raw, err := os.MkdirTemp("", "safegit-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(raw) })
	d, err := filepath.EvalSymlinks(raw)
	if err != nil {
		t.Fatal(err)
	}
	c := &gcase{t: t, git: git, D: d, R: filepath.Join(d, "r"), M: filepath.Join(d, "markers"), home: filepath.Join(d, "home")}
	for _, dir := range []string{c.M, c.home, filepath.Join(d, "af", "hooks"), filepath.Join(d, "af", "scratch")} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(c.home, ".gitconfig"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	c.env = SafeEnv{
		Git: git, Home: c.home, PATH: []string{filepath.Dir(git), "/usr/bin", "/bin"},
		HooksDir: filepath.Join(d, "af", "hooks"), Scratch: filepath.Join(d, "af", "scratch"),
		Locale: []string{"LANG=C"}, NoSystemConfig: os.Getenv("AGENTFLOW_TEST_GIT_SYSTEM") != "1", Timeout: 20 * time.Second,
	}
	c.ctx = WithSafeEnv(context.Background(), c.env)
	c.setup("", "init", "-q", "-b", "main", c.R)
	return c
}

// setupEnv is the environment of setup commands: isolated global and
// system configuration, no hooks of the parent.
func (c *gcase) setupEnv() []string {
	return []string{"PATH=" + strings.Join(c.env.PATH, ":"), "HOME=" + c.home, "GIT_CONFIG_GLOBAL=" + filepath.Join(c.home, ".gitconfig"),
		"GIT_CONFIG_NOSYSTEM=1", "LANG=C", "GIT_TERMINAL_PROMPT=0"}
}

// setup runs git for the test's own setup in dir ("" for the case folder).
func (c *gcase) setup(dir string, args ...string) string {
	c.t.Helper()
	if dir == "" {
		dir = c.D
	}
	full := append([]string{"-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "protocol.file.allow=always",
		"-c", "core.hooksPath=" + filepath.Join(c.D, "nohooks")}, args...)
	cmd := exec.Command(c.git, full...)
	cmd.Dir = dir
	cmd.Env = c.setupEnv()
	out, err := cmd.CombinedOutput()
	if err != nil {
		c.t.Fatalf("setup git %v: %v: %s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

// control runs git with the fixed environment and no rule.
func (c *gcase) control(dir string, args ...string) (string, error) {
	return runner{env: c.env}.exec(context.Background(), dir, args)
}

// controlEnv runs git with the fixed environment changed by edit.
func (c *gcase) controlEnv(dir string, edit func([]string) []string, args ...string) (string, error) {
	cmd := exec.Command(c.git, args...)
	cmd.Dir = dir
	cmd.Env = edit(runner{env: c.env}.environ())
	out, err := cmd.CombinedOutput()
	return string(out), err
}

func (c *gcase) write(rel, body string) {
	c.t.Helper()
	p := rel
	if !filepath.IsAbs(p) {
		p = filepath.Join(c.R, rel)
	}
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		c.t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
		c.t.Fatal(err)
	}
}

func (c *gcase) appendFile(p, body string) {
	c.t.Helper()
	f, err := os.OpenFile(p, os.O_APPEND|os.O_WRONLY|os.O_CREATE, 0o644)
	if err != nil {
		c.t.Fatal(err)
	}
	_, _ = f.WriteString(body)
	_ = f.Close()
}

// mk writes a program that touches marker name, copies stdin to stdout
// and exits 0. It returns its path.
func (c *gcase) mk(name string) string {
	c.t.Helper()
	p := filepath.Join(c.D, "bin-"+name)
	body := fmt.Sprintf("#!/bin/sh\ntouch %q\ncat\nexit 0\n", filepath.Join(c.M, name))
	if err := os.WriteFile(p, []byte(body), 0o755); err != nil {
		c.t.Fatal(err)
	}
	return p
}

// mkQuiet writes a program that touches marker name and exits 0 without
// reading its input (for ext:: remotes, which wait on the program).
func (c *gcase) mkQuiet(name string) string {
	c.t.Helper()
	p := filepath.Join(c.D, "bin-"+name)
	body := fmt.Sprintf("#!/bin/sh\ntouch %q\nexit 1\n", filepath.Join(c.M, name))
	if err := os.WriteFile(p, []byte(body), 0o755); err != nil {
		c.t.Fatal(err)
	}
	return p
}

// hook installs a hook file that touches marker name.
func (c *gcase) hook(dir, event, name string) {
	c.t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		c.t.Fatal(err)
	}
	body := fmt.Sprintf("#!/bin/sh\ntouch %q\nexit 0\n", filepath.Join(c.M, name))
	if err := os.WriteFile(filepath.Join(dir, event), []byte(body), 0o755); err != nil {
		c.t.Fatal(err)
	}
}

func (c *gcase) markers() []string {
	ents, _ := os.ReadDir(c.M)
	var out []string
	for _, e := range ents {
		out = append(out, e.Name())
	}
	sort.Strings(out)
	return out
}

func (c *gcase) clearMarkers() {
	ents, _ := os.ReadDir(c.M)
	for _, e := range ents {
		_ = os.Remove(filepath.Join(c.M, e.Name()))
	}
}

// commitAll commits everything in the checkout with the setup git.
func (c *gcase) commitAll(msg string) string {
	c.setup(c.R, "add", "-A")
	c.setup(c.R, "commit", "-q", "--allow-empty", "-m", msg)
	c.sha = c.setup(c.R, "rev-parse", "HEAD")
	return c.sha
}

// newPath is a fresh worktree path outside the repository.
func (c *gcase) newPath(prefix string) string {
	c.counter++
	return filepath.Join(c.D, "wts", fmt.Sprintf("%s%d", prefix, c.counter))
}

// snapshot hashes every file and symlink under the repository's .git and
// the primary checkout.
func (c *gcase) snapshot() map[string]string {
	c.t.Helper()
	snap := map[string]string{}
	_ = filepath.WalkDir(c.R, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() {
			return nil
		}
		info, err := os.Lstat(p)
		if err != nil {
			return nil
		}
		rel, _ := filepath.Rel(c.R, p)
		sig := info.Mode().String()
		if info.Mode()&fs.ModeSymlink != 0 {
			tgt, _ := os.Readlink(p)
			sig += " -> " + tgt
		} else if b, err := os.ReadFile(p); err == nil {
			h := sha256.Sum256(b)
			sig += " " + hex.EncodeToString(h[:])
		}
		snap[filepath.ToSlash(rel)] = sig
		return nil
	})
	return snap
}

// changed lists the paths that differ between two snapshots.
func changed(a, b map[string]string) []string {
	var out []string
	for k, v := range a {
		if b[k] != v {
			out = append(out, k)
		}
	}
	for k := range b {
		if _, ok := a[k]; !ok {
			out = append(out, k)
		}
	}
	sort.Strings(out)
	return out
}

// allowedAdd reports whether rel is one of the writes a safe add lists.
func allowedAdd(rel, name, branch string) bool {
	return strings.HasPrefix(rel, ".git/worktrees/"+name+"/") || rel == ".git/refs/heads/"+branch || rel == ".git/logs/refs/heads/"+branch
}

// safeRun is a whole safe pipeline: add a worktree, read it with every
// command of the fixed set, diff it on a private index, remove it. It
// asserts the repository changed only as listed and fails the test on a
// refusal. edit runs inside the worktree before the reads.
func (c *gcase) safeRun(branch string, edit func(wt string)) {
	c.t.Helper()
	before := c.snapshot()
	path := c.newPath("safe")
	a := SafeAdd{Checkout: c.R, Path: path, Branch: branch, Start: c.sha}
	plan, err := PlanSafeAdd(c.ctx, a)
	if err != nil {
		c.t.Fatalf("PlanSafeAdd: %v", err)
	}
	if err := ApplySafeAdd(c.ctx, a, plan); err != nil {
		c.t.Fatalf("ApplySafeAdd: %v", err)
	}
	afterAdd := c.snapshot()
	for _, rel := range changed(before, afterAdd) {
		if !allowedAdd(rel, filepath.Base(path), branch) {
			c.t.Errorf("safe add wrote %s, which the plan does not list", rel)
		}
	}
	if edit != nil {
		edit(path)
	}
	for _, args := range [][]string{
		{"status", "--porcelain=v1", "-z", "--untracked-files=all"},
		{"rev-list", "--count", "HEAD"},
		{"log", "-z", "--format=%h %s", "-1"},
		{"cat-file", "-t", c.sha},
		{"ls-tree", "-r", "-z", c.sha},
		{"ls-files", "-s", "-z"},
		{"rev-parse", "--show-toplevel"},
		{"for-each-ref", "--format=%(refname)"},
		{"diff", "--stat", c.sha},
	} {
		if _, err := SafeGit(c.ctx, path, args...); err != nil {
			c.t.Fatalf("SafeGit %v: %v", args, err)
		}
	}
	if _, err := SafeDiffDetail(c.ctx, path, c.sha, nil); err != nil {
		c.t.Fatalf("SafeDiff: %v", err)
	}
	afterReads := c.snapshot()
	for _, rel := range changed(afterAdd, afterReads) {
		c.t.Errorf("a safe read wrote %s in the repository", rel)
	}
	rp, _, err := PlanSafeRemove(c.ctx, c.R, path, branch)
	if err != nil {
		c.t.Fatalf("PlanSafeRemove: %v", err)
	}
	if err := ApplySafeRemove(c.ctx, c.R, path, branch, rp); err != nil {
		c.t.Fatalf("ApplySafeRemove: %v", err)
	}
	if _, err := os.Lstat(path); err == nil {
		c.t.Errorf("the worktree %s is still there", path)
	}
	for _, rel := range changed(before, c.snapshot()) {
		c.t.Errorf("after add and remove, %s differs", rel)
	}
}

// expectNoMarkers fails on any marker.
func (c *gcase) expectNoMarkers(what string) {
	c.t.Helper()
	if m := c.markers(); len(m) > 0 {
		c.t.Errorf("%s: markers %v: a planted program ran", what, m)
	}
}

// proven records, as one subtest per marker, whether the control showed
// it. A marker the control did not show skips and says so.
func (c *gcase) proven(key string, control []string, want ...string) {
	c.t.Helper()
	for _, w := range want {
		w := w
		c.t.Run("control/"+w, func(t *testing.T) {
			for _, m := range control {
				if m == w {
					return
				}
			}
			t.Skipf("not proven for %s on %s: the control run did not show %q, so the rule run's silence proves nothing for it", key, gitVersionText, w)
		})
	}
}

func refusalCode(err error) string {
	var r *SafeRefusal
	if errors.As(err, &r) {
		return r.Code
	}
	return ""
}
