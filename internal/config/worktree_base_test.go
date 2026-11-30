package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestWorktreeBase(t *testing.T) {
	load := func(t *testing.T, body string) (*Repo, error) {
		t.Helper()
		t.Setenv("AGENTFLOW_HOME", t.TempDir())
		root := t.TempDir()
		if err := os.MkdirAll(filepath.Join(root, ".agentflow"), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(root, ".agentflow", "config.yml"), []byte("agentflow: 1\n"+body), 0o600); err != nil {
			t.Fatal(err)
		}
		c, _, err := LoadRepo(root)
		return c, err
	}
	c, err := load(t, "worktree:\n  base: develop\n")
	if err != nil {
		t.Fatal(err)
	}
	if c.Worktree.Base != "develop" {
		t.Fatalf("worktree.base = %q", c.Worktree.Base)
	}
	if c, err = load(t, ""); err != nil || c.Worktree.Base != "" {
		t.Fatalf("no key: base %q, err %v", c.Worktree.Base, err)
	}
	for _, ok := range []string{"develop", "release/1.2", "team_x/integration-2"} {
		if !ValidWorktreeBase(ok) {
			t.Errorf("refused %q", ok)
		}
	}
	// A repository's config is hostile input: nothing that git could read as an
	// option, a revision expression or a path outside refs/heads.
	for _, bad := range []string{"-f", "--upload-pack=x", ".hidden", "a/../b", "a..b", "main.lock", "main.", "a//b", "/main", "main/", "a b", "main~1", "main^", "a:b", "@{u}", "a\\b", "HEAD@{1}", "HEAD", "refs/heads/main", "refs/remotes/origin/main", strings.Repeat("a", 201)} {
		if ValidWorktreeBase(bad) {
			t.Errorf("accepted %q", bad)
		}
	}
	if _, err := load(t, "worktree:\n  base: --upload-pack=x\n"); err == nil || !strings.Contains(err.Error(), "worktree.base") {
		t.Fatalf("invalid base loaded: %v", err)
	}
}
