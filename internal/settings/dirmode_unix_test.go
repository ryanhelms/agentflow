//go:build !windows

package settings

import (
	"os"
	"path/filepath"
	"testing"
)

// #275 review: the journal folder's mode is narrowed on the open folder, so
// a folder swapped for a link after the check is refused and the link's
// target keeps its mode.
func TestNarrowFolderRefusesASwappedFolder(t *testing.T) {
	base := t.TempDir()
	dir := filepath.Join(base, "journal")
	if err := os.Mkdir(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	info, err := os.Lstat(dir)
	if err != nil {
		t.Fatal(err)
	}
	if err := narrowFolder(dir, info); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.Stat(dir); got.Mode().Perm() != 0o700 {
		t.Fatalf("mode %v, want 0700", got.Mode().Perm())
	}

	// The folder is swapped for a link after Lstat.
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	info, _ = os.Lstat(dir)
	other := filepath.Join(base, "other")
	if err := os.Mkdir(other, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(other, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(dir, filepath.Join(base, "moved")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(other, dir); err != nil {
		t.Fatal(err)
	}
	if err := narrowFolder(dir, info); err == nil {
		t.Fatal("a folder swapped for a link was changed")
	}
	if got, _ := os.Stat(other); got.Mode().Perm() != 0o755 {
		t.Errorf("link target mode %v, want 0755", got.Mode().Perm())
	}

	// Another real folder in its place is refused too.
	if err := os.Remove(dir); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := narrowFolder(dir, info); err == nil {
		t.Error("another folder in its place was changed")
	}
}
