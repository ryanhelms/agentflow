//go:build !windows

package install

import (
	"os"
	"path/filepath"
	"testing"
)

// B.7 (plugin removal): a folder swapped for a link between removeTree's
// check and its steps is never followed: the link's target keeps its files
// and its mode.
func TestRemoveTreeDoesNotFollowASwappedFolder(t *testing.T) {
	for _, at := range []string{"root", "sub"} {
		t.Run(at, func(t *testing.T) {
			base := t.TempDir()
			dir := filepath.Join(base, "plugin")
			sub := filepath.Join(dir, "sub")
			if err := os.MkdirAll(sub, 0o700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(sub, "f"), []byte("x"), 0o600); err != nil {
				t.Fatal(err)
			}
			if err := os.Chmod(sub, 0o500); err != nil {
				t.Fatal(err)
			}
			outside := t.TempDir()
			keep := filepath.Join(outside, "keep.txt")
			if err := os.WriteFile(keep, []byte("keep"), 0o600); err != nil {
				t.Fatal(err)
			}
			if err := os.Chmod(outside, 0o500); err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = os.Chmod(outside, 0o700) })
			swap := func(p string) {
				_ = os.Chmod(filepath.Dir(p), 0o700)
				_ = os.Chmod(p, 0o700)
				if err := os.Rename(p, p+".moved"); err != nil {
					t.Fatal(err)
				}
				if err := os.Symlink(outside, p); err != nil {
					t.Fatal(err)
				}
				t.Cleanup(func() {
					_ = filepath.WalkDir(p+".moved", func(q string, d os.DirEntry, err error) error {
						if err == nil && d.IsDir() {
							_ = os.Chmod(q, 0o700)
						}
						return nil
					})
				})
			}
			swapped := false
			testHookRemove = func(p string) {
				if swapped {
					return
				}
				switch {
				case at == "root" && p == dir:
					swap(dir)
					swapped = true
				case at == "sub" && filepath.Base(p) == "sub":
					swap(p)
					swapped = true
				}
			}
			t.Cleanup(func() { testHookRemove = nil })
			_ = removeTree(dir)
			if !swapped {
				t.Fatal("the hook never swapped the folder")
			}
			if b, err := os.ReadFile(keep); err != nil || string(b) != "keep" {
				t.Fatalf("the link's target lost a file: %v", err)
			}
			if info, err := os.Stat(outside); err != nil || info.Mode().Perm() != 0o500 {
				t.Fatalf("the link's target changed mode: %v %v", info.Mode(), err)
			}
		})
	}
}
