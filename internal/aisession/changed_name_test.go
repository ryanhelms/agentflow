package aisession

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// A changed file whose name hides a character between two halves of a
// token shape is listed with the character shown, never joined into the
// token; a whole token shape is still redacted.
func TestChangedFilesShowHiddenCharacters(t *testing.T) {
	half1, half2 := "ghp_"+strings.Repeat("A", 18), strings.Repeat("B", 18)
	if got := changedName(half1 + "\u200b" + half2); got != half1+"<U+200B>"+half2 {
		t.Errorf("split name %q", got)
	}
	if got := changedName(half1 + half2); strings.Contains(got, half1+half2) {
		t.Errorf("a whole token was kept: %q", got)
	}
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not found: changedFiles itself is not proven")
	}
	dir := t.TempDir()
	cmd := exec.Command("git", "init", "-q", dir)
	cmd.Env = append(os.Environ(), "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL="+filepath.Join(dir, "..", "nogitconfig"))
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("git init: %v %s", err, out)
	}
	if err := os.WriteFile(filepath.Join(dir, "a\u200bb.txt"), []byte("x"), 0o600); err != nil {
		t.Skipf("the file system refuses the name: %v", err)
	}
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	t.Setenv("GIT_CONFIG_GLOBAL", filepath.Join(dir, "..", "nogitconfig"))
	files := changedFiles(t.Context(), dir)
	if len(files) != 1 || files[0] != "a<U+200B>b.txt" {
		t.Errorf("changed files %q", files)
	}
}
