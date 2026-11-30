package app

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// developAhead makes origin/develop one commit (msg) ahead of origin/main,
// the remote's default branch, and switches to a new branch "topic" from
// develop with one commit (topicMsg).
func developAhead(t *testing.T, a *App, msg, topicMsg string) {
	t.Helper()
	mustGit(t, a.Repo, "update-ref", "refs/remotes/origin/main", "main")
	mustGit(t, a.Repo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main")
	mustGit(t, a.Repo, "switch", "-q", "-c", "develop", "main")
	mustGit(t, a.Repo, "commit", "-q", "--allow-empty", "-m", msg)
	mustGit(t, a.Repo, "update-ref", "refs/remotes/origin/develop", "develop")
	mustGit(t, a.Repo, "switch", "-q", "-c", "topic", "develop")
	mustGit(t, a.Repo, "commit", "-q", "--allow-empty", "-m", topicMsg)
}

// #252: pr --check (LintBranch) lints only the branch's own commits since
// worktree.base when it is set, and since the default branch when it is not.
func TestLintBranchUsesWorktreeBase(t *testing.T) {
	a, _, _ := goldenJiraApp(t, "autonomy: {remote: confirm, local: auto}\n")
	ctx := t.Context()
	developAhead(t, a, "develop only, not the convention", "feat(PLAT-1): topic work")
	bad, err := a.LintBranch(ctx)
	if err != nil || len(bad) != 1 {
		t.Fatalf("without worktree.base: %v %v, want develop's commit", bad, err)
	}
	a.Cfg.Worktree.Base = "develop"
	bad, err = a.LintBranch(ctx)
	if err != nil || len(bad) != 0 {
		t.Fatalf("with worktree.base: %v %v, want none", bad, err)
	}
}

// #252: a branch's task comes from its own commits since worktree.base,
// not from commits on develop that are not yet on the default branch.
func TestBranchTaskUsesWorktreeBase(t *testing.T) {
	a := fileTaskApp(t, "  provider: asana\n  settings:\n    project: \"10\"\n")
	ctx := t.Context()
	mustGit(t, a.Repo, "add", ".")
	mustGit(t, a.Repo, "commit", "-q", "--allow-empty", "-m", "chore: configure providers")
	developAhead(t, a, "fix: develop only\n\nTask-Ref: asana/10/7", "feat: topic work\n\nTask-Ref: asana/10/101")
	if _, err := a.branchTask(ctx); err == nil || !strings.Contains(err.Error(), "multiple issues") {
		t.Fatalf("without worktree.base: %v, want both develop's and the topic's task", err)
	}
	a.Cfg.Worktree.Base = "develop"
	ref, err := a.branchTask(ctx)
	if err != nil || ref.String() != "asana/10/101" {
		t.Fatalf("with worktree.base: %+v %v, want asana/10/101", ref, err)
	}
}

// #252: collisions compares the files this branch changed since
// worktree.base, so a file changed only on develop is not this branch's.
func TestCollisionsUseWorktreeBase(t *testing.T) {
	a := devOpsApp(t, "commit: {require_key: false}\n")
	mustGit(t, a.Repo, "remote", "add", "origin", "https://github.com/example/source.git")
	mustGit(t, a.Repo, "add", ".")
	mustGit(t, a.Repo, "commit", "-q", "-m", "chore: configure")
	write := func(name string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(a.Repo.Dir, name), []byte(name+"\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		mustGit(t, a.Repo, "add", name)
		mustGit(t, a.Repo, "commit", "-q", "-m", "feat: add "+name)
	}
	mustGit(t, a.Repo, "update-ref", "refs/remotes/origin/main", "main")
	mustGit(t, a.Repo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main")
	mustGit(t, a.Repo, "switch", "-q", "-c", "develop", "main")
	write("develop.txt")
	mustGit(t, a.Repo, "update-ref", "refs/remotes/origin/develop", "develop")
	mustGit(t, a.Repo, "switch", "-q", "-c", "topic", "develop")
	write("topic.txt")
	mockDevOpsAPI(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "GET /user":
			fmt.Fprint(w, `{"login":"me"}`)
		case "GET /repos/example/source/pulls":
			fmt.Fprint(w, `[{"number":7,"head":{"ref":"other"},"user":{"login":"other"}}]`)
		case "GET /repos/example/source/pulls/7/files":
			fmt.Fprint(w, `[{"filename":"develop.txt"}]`)
		default:
			t.Errorf("unexpected request %s %s", r.Method, r.URL)
			http.NotFound(w, r)
		}
	})
	col, err := a.Collisions(t.Context(), "")
	if err != nil || len(col.FileOverlaps) != 1 {
		t.Fatalf("without worktree.base: %+v %v, want develop.txt as an overlap", col, err)
	}
	a.Cfg.Worktree.Base = "develop"
	col, err = a.Collisions(t.Context(), "")
	if err != nil || len(col.FileOverlaps) != 0 {
		t.Fatalf("with worktree.base: %+v %v, want no overlap", col, err)
	}
}
