package app

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/config"
	"github.com/ryanhelms/agentflow/internal/delegate"
	"github.com/ryanhelms/agentflow/internal/gitx"
)

// TestDelegateSessionAlwaysAsks: delegate --harness gates delegate.session
// with Plan.Force, so it asks at autonomy auto; the dry run and the
// question write nothing; the confirmed call creates the worktree, starts
// the session once with the delegation and records it started.
func TestDelegateSessionAlwaysAsks(t *testing.T) {
	git, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git not found: the ACP delegation is not proven")
	}
	a, _ := issueApp(t)
	a.Gate.Autonomy.Local = config.Auto
	base, _ := filepath.EvalSymlinks(t.TempDir())
	acct, afHome, target := filepath.Join(base, "acct"), filepath.Join(base, "acct", ".agentflow"), filepath.Join(base, "target")
	hooks, scratch := filepath.Join(afHome, "ai", "git", "empty-hooks"), filepath.Join(afHome, "ai", "git", "scratch")
	for _, d := range []string{hooks, scratch} {
		if err := os.MkdirAll(d, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	mustGit(t, &gitx.Repo{Dir: base}, "init", "-q", "-b", "main", target)
	mustGit(t, &gitx.Repo{Dir: target}, "commit", "-q", "--allow-empty", "-m", "chore: init")
	user := &config.User{}
	user.Worktree.Root = filepath.Join(base, "worktrees")
	user.Worktree.Checkouts = map[string]string{"target": target}
	var starts []aisession.StartRequest
	old := DelegateSession
	t.Cleanup(func() { DelegateSession = old })
	DelegateSession = func(ctx context.Context, _ *App) (context.Context, delegate.SessionDeps, error) {
		env := gitx.SafeEnv{Git: git, Home: acct, PATH: []string{filepath.Dir(git), "/usr/bin", "/bin"}, HooksDir: hooks, Scratch: scratch, NoSystemConfig: true}
		ctx = gitx.WithSafeEnv(aisession.WithRequester(ctx, aisession.Requester{Kind: aisession.RequesterPerson, Surface: aisession.SurfaceTerminal}), env)
		return ctx, delegate.SessionDeps{Home: afHome, User: user, AccountHome: acct,
			Prepare: func(_ context.Context, sr aisession.StartRequest) (aisession.Plan, error) {
				return aisession.Plan{Harness: sr.Harness, Prompt: sr.Prompt}, nil
			},
			Start: func(_ context.Context, sr aisession.StartRequest) (aisession.Session, error) {
				starts = append(starts, sr)
				return aisession.Session{ID: "ais_0123456789abcdef0123456789abcdef"}, nil
			}}, nil
	}
	req := delegate.Request{Repo: "target", Task: "fix the flaky test", Harness: "fake"}
	dry := req
	dry.DryRun = true
	v, err := a.Delegate(t.Context(), dry, "")
	if err != nil {
		t.Fatal(err)
	}
	p, ok := v.(*delegate.Plan)
	if !ok || p.Status != delegate.StatusSession || p.ACP == nil {
		t.Fatalf("dry run: %#v", v)
	}
	wt := filepath.Join(user.Worktree.Root, "target", "delegate", p.ACP.Delegation)
	v, err = a.Delegate(t.Context(), req, "")
	if err != nil {
		t.Fatal(err)
	}
	tok := confirmation(t, v)
	if _, err := os.Stat(wt); !os.IsNotExist(err) || len(starts) != 0 {
		t.Fatalf("wrote before the confirmation: %v %d", err, len(starts))
	}
	if _, err := aisession.ReadDelegation(afHome, p.ACP.Delegation); err == nil {
		t.Fatal("a record before the confirmation")
	}
	v, err = a.Delegate(t.Context(), req, tok)
	if err != nil {
		t.Fatal(err)
	}
	p = v.(*delegate.Plan)
	if p.Status != delegate.StatusSessionStarted || len(starts) != 1 || starts[0].Delegate == nil || !starts[0].Detach {
		t.Fatalf("started %+v %+v", p, starts)
	}
	if fi, err := os.Stat(filepath.Join(wt, ".git")); err != nil || fi.IsDir() {
		t.Fatalf("no linked worktree at %s: %v", wt, err)
	}
	rec, err := aisession.ReadDelegation(afHome, p.ACP.Delegation)
	if err != nil || rec.State != aisession.DelegationStarted || rec.Session == "" {
		t.Fatalf("record %+v %v", rec, err)
	}
}

// TestDelegateSessionWithoutManager: a build without AI sessions refuses
// --harness and leaves the tmux path alone.
func TestDelegateSessionWithoutManager(t *testing.T) {
	a, _ := issueApp(t)
	old := DelegateSession
	t.Cleanup(func() { DelegateSession = old })
	DelegateSession = nil
	if _, err := a.Delegate(t.Context(), delegate.Request{Repo: "x", Task: "y", Harness: "fake"}, ""); !errors.Is(err, ErrNoAISessions) {
		t.Fatalf("got %v", err)
	}
}
