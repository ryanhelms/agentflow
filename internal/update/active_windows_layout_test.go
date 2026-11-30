package update

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// activeWindows reads current.txt as agentflow.ps1's Get-AgentflowActive does
// (#141.6). The layout is checked on every platform; the account's own
// folder is never consulted because the cache is outside every repository.
func TestActiveWindowsLayout(t *testing.T) {
	f := newCacheFixture(t)
	install := func(t *testing.T, root, version string) string {
		t.Helper()
		dir := filepath.Join(root, version)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		exe := filepath.Join(dir, "agentflow.exe")
		if err := os.WriteFile(exe, []byte("exe"), 0o644); err != nil {
			t.Fatal(err)
		}
		return exe
	}
	point := func(t *testing.T, root, target string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(root, "current.txt"), []byte(target+"\r\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	t.Run("a version folder of the cache runs", func(t *testing.T) {
		root := filepath.Join(realTempDir(t), "agentflow")
		exe := install(t, root, "1.2.3")
		point(t, root, filepath.Dir(exe))
		if bin, why := activeWindows(root); bin != exe {
			t.Fatalf("activeWindows = %q (%s), want %s", bin, why, exe)
		}
	})
	t.Run("no current.txt", func(t *testing.T) {
		if bin, why := activeWindows(realTempDir(t)); bin != "" || why != "" {
			t.Fatalf("activeWindows = %q (%s)", bin, why)
		}
	})
	t.Run("current.txt names a folder outside the cache", func(t *testing.T) {
		root := filepath.Join(realTempDir(t), "agentflow")
		if err := os.MkdirAll(root, 0o755); err != nil {
			t.Fatal(err)
		}
		exe := install(t, f.outside, "1.2.3")
		point(t, root, filepath.Dir(exe))
		if bin, why := activeWindows(root); bin != "" || !strings.Contains(why, "does not name a version folder") {
			t.Fatalf("activeWindows = %q (%s)", bin, why)
		}
	})
	t.Run("not a version folder name", func(t *testing.T) {
		root := filepath.Join(realTempDir(t), "agentflow")
		exe := install(t, root, "latest")
		point(t, root, filepath.Dir(exe))
		if bin, _ := activeWindows(root); bin != "" {
			t.Fatalf("activeWindows ran %s", bin)
		}
	})
	t.Run("a cache inside a repository", func(t *testing.T) {
		root := filepath.Join(f.repo, "cache", "agentflow")
		exe := install(t, root, "1.2.3")
		point(t, root, filepath.Dir(exe))
		if bin, why := activeWindows(root); bin != "" || why == "" {
			t.Fatalf("activeWindows = %q (%s)", bin, why)
		}
	})
	t.Run("a version folder that holds a .git", func(t *testing.T) {
		root := filepath.Join(realTempDir(t), "agentflow")
		exe := install(t, root, "1.2.3")
		if err := os.Mkdir(filepath.Join(filepath.Dir(exe), ".git"), 0o755); err != nil {
			t.Fatal(err)
		}
		point(t, root, filepath.Dir(exe))
		if bin, why := activeWindows(root); bin != "" || !strings.Contains(why, ".git") {
			t.Fatalf("activeWindows = %q (%s)", bin, why)
		}
	})
	t.Run("a version folder that is a link", func(t *testing.T) {
		root := filepath.Join(realTempDir(t), "agentflow")
		exe := install(t, f.outside, "1.2.3")
		if err := os.MkdirAll(root, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(filepath.Dir(exe), filepath.Join(root, "1.2.3")); err != nil {
			t.Skip("cannot create links here:", err)
		}
		point(t, root, filepath.Join(root, "1.2.3"))
		if bin, why := activeWindows(root); bin != "" || !strings.Contains(why, "link") {
			t.Fatalf("activeWindows = %q (%s)", bin, why)
		}
	})
}
