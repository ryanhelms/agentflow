//go:build !windows

package policy

import (
	"bytes"
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

// A link or named pipe at audit.log or audit.log.1 is never followed: a
// link's target is unchanged, a pipe does not block, and with one at
// audit.log no line is written.
func TestAuditLogDoesNotFollowLinksOrPipes(t *testing.T) {
	for _, name := range []string{"audit.log", "audit.log.1", auditLockName} {
		t.Run("link at "+name, func(t *testing.T) {
			dir := t.TempDir()
			target := filepath.Join(t.TempDir(), "target")
			if err := os.WriteFile(target, []byte("target\n"), 0o600); err != nil {
				t.Fatal(err)
			}
			if name != "audit.log" {
				fillAudit(t, filepath.Join(dir, "audit.log"), AuditLogLimit, "big")
			}
			if err := os.Symlink(target, filepath.Join(dir, name)); err != nil {
				t.Fatal(err)
			}
			appendAuditLine(dir, []byte("line\n"))
			if got := readAudit(t, target); !bytes.Equal(got, []byte("target\n")) {
				t.Fatalf("the link's target changed: %q", got)
			}
			if info, err := os.Lstat(filepath.Join(dir, name)); err != nil || info.Mode()&os.ModeSymlink == 0 {
				t.Fatalf("the link at %s was replaced", name)
			}
			if name == "audit.log" {
				if _, err := os.Lstat(filepath.Join(dir, "audit.log.1")); err == nil {
					t.Fatal("a link was rotated")
				}
				return
			}
			if got := readAudit(t, filepath.Join(dir, "audit.log")); !bytes.HasSuffix(got, []byte("line\n")) {
				t.Fatal("the line was lost")
			}
		})
		t.Run("pipe at "+name, func(t *testing.T) {
			dir := t.TempDir()
			if name != "audit.log" {
				fillAudit(t, filepath.Join(dir, "audit.log"), AuditLogLimit, "big")
			}
			if err := syscall.Mkfifo(filepath.Join(dir, name), 0o600); err != nil {
				t.Fatal(err)
			}
			done := make(chan struct{})
			go func() {
				appendAuditLine(dir, []byte("line\n"))
				close(done)
			}()
			select {
			case <-done:
			case <-time.After(10 * time.Second):
				t.Fatal("a pipe blocked the append")
			}
			if info, err := os.Lstat(filepath.Join(dir, name)); err != nil || info.Mode()&os.ModeNamedPipe == 0 {
				t.Fatalf("the pipe at %s was replaced", name)
			}
			if name != "audit.log" {
				if got := readAudit(t, filepath.Join(dir, "audit.log")); !bytes.HasSuffix(got, []byte("line\n")) {
					t.Fatal("the line was lost")
				}
			}
		})
	}
}
