package app

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/ryanhelms/agentflow/internal/gitx"
)

// With worktree.base set, start branches from origin/<base> and pr proposes
// <base>. Without it both keep the remote's default branch (the other start
// and pr_prepare golden files).
func TestGoldenStartFromWorktreeBase(t *testing.T) {
	a, _, g := goldenIssueApp(t, "autonomy: {remote: confirm, local: auto}\n")
	ctx := t.Context()
	// origin/develop is one commit ahead of main.
	mustGit(t, a.Repo, "switch", "-q", "-c", "develop", "main")
	mustGit(t, a.Repo, "commit", "-q", "--allow-empty", "-m", "chore: develop only")
	develop := strings.TrimSpace(mustOut(t, a.Repo, "rev-parse", "HEAD"))
	mustGit(t, a.Repo, "update-ref", "refs/remotes/origin/develop", develop)
	mustGit(t, a.Repo, "update-ref", "refs/remotes/origin/main", "main")
	mustGit(t, a.Repo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main")
	mustGit(t, a.Repo, "switch", "-q", "feature")
	setWorktreeBase(t, a, "develop")
	a = reopen(t, a, "autonomy: {remote: confirm, local: auto}\n")

	pending, err := a.Start(ctx, "#42", true, "")
	if err != nil {
		t.Fatal(err)
	}
	g.json("start/worktree_base_needs_confirmation.json", pending)
	done, err := a.Start(ctx, "#42", true, confirmation(t, pending))
	if err != nil {
		t.Fatal(err)
	}
	g.json("start/worktree_base_applied.json", done)
	w := &gitx.Repo{Dir: done.(StartResult).Worktree}
	if got := strings.TrimSpace(mustOut(t, w, "rev-parse", "HEAD")); got != develop {
		t.Fatalf("worktree starts at %s, want origin/develop %s", got, develop)
	}
	if got := a.baseRef(ctx); got != "origin/develop" {
		t.Fatalf("baseRef = %q, want origin/develop", got)
	}
}

func TestGoldenPRPrepareWorktreeBase(t *testing.T) {
	a, _, g := goldenJiraApp(t, "autonomy: {remote: confirm}\n")
	goldenPublication(t, a)
	a.Cfg.Worktree.Base = "develop"
	out, err := a.PRPrepare(t.Context(), PROpenInput{Title: "feat(PLAT-1): bound quota", Body: "Adds the quota check."})
	if err != nil {
		t.Fatal(err)
	}
	g.json("pr_prepare/worktree_base.json", out)
	b, err := json.Marshal(out)
	if err != nil {
		t.Fatal(err)
	}
	if s := string(b); !strings.Contains(s, `"base":"develop"`) {
		t.Fatalf("pr prepare does not propose develop: %s", s)
	}
}

func mustOut(t *testing.T, r *gitx.Repo, args ...string) string {
	t.Helper()
	out, err := r.Git(t.Context(), args...)
	if err != nil {
		t.Fatalf("git %v: %v", args, err)
	}
	return out
}

// setWorktreeBase adds worktree.base to the repository config and commits it.
func setWorktreeBase(t *testing.T, a *App, base string) {
	t.Helper()
	p := filepath.Join(a.Repo.Dir, ".agentflow", "config.yml")
	old, err := os.ReadFile(p)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, append(old, []byte("worktree:\n  base: "+base+"\n")...), 0o600); err != nil {
		t.Fatal(err)
	}
	mustGit(t, a.Repo, "add", ".agentflow/config.yml")
	mustGit(t, a.Repo, "commit", "-q", "-m", "chore(PLAT-1): set worktree.base")
}

// The Jira (legacy) start path also branches from origin/<worktree.base>.
func TestJiraStartFromWorktreeBase(t *testing.T) {
	a, _, _ := goldenJiraApp(t, "autonomy: {remote: auto, local: auto}\n")
	ctx := t.Context()
	mustGit(t, a.Repo, "branch", "develop", "HEAD~1")
	develop := strings.TrimSpace(mustOut(t, a.Repo, "rev-parse", "develop"))
	mustGit(t, a.Repo, "update-ref", "refs/remotes/origin/develop", develop)
	a.Cfg.Worktree.Base = "develop"
	done, err := a.Start(ctx, "PLAT-1", true, "")
	if err != nil {
		t.Fatal(err)
	}
	w := &gitx.Repo{Dir: done.(StartResult).Worktree}
	if got := strings.TrimSpace(mustOut(t, w, "rev-parse", "HEAD")); got != develop {
		t.Fatalf("worktree starts at %s, want origin/develop %s", got, develop)
	}
}
