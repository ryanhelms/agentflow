package gitx

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

// Until lane 9.1 implements them, the safe commands refuse and run
// nothing: no worktree, branch or file appears.
func TestSafeCommandsRefuseUntilImplemented(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not found")
	}
	ctx := context.Background()
	repo := filepath.Join(t.TempDir(), "repo")
	for _, args := range [][]string{
		{"init", "-q", "-b", "main", repo},
		{"-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "chore: init"},
	} {
		if out, err := exec.Command("git", args...).CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v: %s", args, err, out)
		}
	}
	out, err := exec.Command("git", "-C", repo, "rev-parse", "HEAD").Output()
	if err != nil {
		t.Fatal(err)
	}
	sha := string(out[:len(out)-1])
	path := filepath.Join(t.TempDir(), "wt")
	a := SafeAdd{Checkout: repo, Path: path, Branch: "delegate/aid_0123456789abcdef", Start: sha}

	if _, err := PlanSafeAdd(ctx, a); !errors.Is(err, ErrSafeNotImplemented) {
		t.Errorf("PlanSafeAdd: %v", err)
	}
	if err := ApplySafeAdd(ctx, a, SafePlan{}); !errors.Is(err, ErrSafeNotImplemented) {
		t.Errorf("ApplySafeAdd: %v", err)
	}
	if _, _, err := PlanSafeRemove(ctx, repo, path, a.Branch); !errors.Is(err, ErrSafeNotImplemented) {
		t.Errorf("PlanSafeRemove: %v", err)
	}
	if err := ApplySafeRemove(ctx, repo, path, a.Branch, SafePlan{}); !errors.Is(err, ErrSafeNotImplemented) {
		t.Errorf("ApplySafeRemove: %v", err)
	}
	if out, err := SafeGit(ctx, repo, "status", "--porcelain=v1", "-z"); out != "" || !errors.Is(err, ErrSafeNotImplemented) {
		t.Errorf("SafeGit: %q %v", out, err)
	}
	if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the worktree path exists: %v", err)
	}
	if out, err := exec.Command("git", "-C", repo, "branch", "--list", "delegate/*").Output(); err != nil || len(out) != 0 {
		t.Errorf("branches %q (%v)", out, err)
	}
}

func TestSafeRefusalError(t *testing.T) {
	var err error = &SafeRefusal{Code: CodeGitInclude, Message: "The repository includes another configuration file."}
	var r *SafeRefusal
	if !errors.As(err, &r) || r.Code != "git_include" || err.Error() != r.Message {
		t.Errorf("%v", err)
	}
}
