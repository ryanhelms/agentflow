package aicompare

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/ryanhelms/agentflow/internal/aisession"
)

// The production Git: gitx's safe commands with aisession.SafeGitEnv, from
// plan to finish, in temporary repositories. A test binary's session PATH
// holds only temporary entries, so git is linked into one.
func TestCompareThroughSafeGit(t *testing.T) {
	f := newFixture(t)
	fakeProgram(t, f, "unused", "exit 0")
	d := f.deps()
	d.Git = nil
	c, err := Start(f.ctx(aisession.RequesterPerson), d, f.request("editor", "editor2"))
	if err != nil {
		t.Fatal(err)
	}
	if c.State != StateRunning {
		t.Fatalf("%+v", c)
	}
	r := c.Runs[0]
	if err := os.WriteFile(filepath.Join(r.Worktree, "notes.txt"), []byte("hello\nsafe\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	Finish(context.Background(), d, f.mgr.end(r.Session, aisession.CodeEndTurn))
	got, err := Load(f.home, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	if run := got.Runs[0]; run.DiffCode != "" || !slices.Equal(run.Files, []string{"notes.txt"}) {
		t.Fatalf("run %+v", run)
	}
	if diff := readRunFile(f.home, c.ID, "editor", "diff", MaxDiffStored, false); !strings.Contains(diff, "+safe") {
		t.Errorf("diff %q", diff)
	}
	if out := git(t, r.Worktree, "status", "--porcelain"); out != "M notes.txt" {
		t.Errorf("the worktree's own index changed: %q", out)
	}
}
