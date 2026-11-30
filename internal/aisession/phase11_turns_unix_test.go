//go:build !windows

package aisession

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

// A.2 and the phase 11 security checklist: a reader that ends a lost
// session writes its dropped turns only into a regular transcript. A FIFO
// at the name is not waited on, and a link is not written through.
func TestPhase11LostSessionTranscriptNotRegular(t *testing.T) {
	for _, c := range []struct {
		name string
		make func(t *testing.T, path string) string // returns a file that must stay unchanged, or ""
	}{
		{"fifo", func(t *testing.T, path string) string {
			if err := syscall.Mkfifo(path, 0o600); err != nil {
				t.Skipf("mkfifo: %v", err)
			}
			return ""
		}},
		{"link", func(t *testing.T, path string) string {
			target := filepath.Join(t.TempDir(), "elsewhere.jsonl")
			if err := os.WriteFile(target, []byte("{}\n"), 0o600); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(target, path); err != nil {
				t.Fatal(err)
			}
			return target
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			st, id := queueRig(t)
			queueOne(t, st, id, "second")
			path := st.path(id, transcriptFile)
			if err := os.Remove(path); err != nil {
				t.Fatal(err)
			}
			target := c.make(t, path)
			fresh, err := openStore(filepath.Dir(st.dir), func() time.Time { return time.Now().Add(time.Hour) })
			if err != nil {
				t.Fatal(err)
			}
			done := make(chan error, 1)
			go func() { _, err := fresh.List(); done <- err }()
			select {
			case err := <-done:
				if err != nil {
					t.Fatal(err)
				}
			case <-time.After(2 * time.Second):
				t.Fatal("List waited on the transcript")
			}
			if s, err := fresh.Get(id); err != nil || s.Code != CodeHostLost {
				t.Fatalf("session %+v, %v", s, err)
			}
			if target != "" {
				if b, _ := os.ReadFile(target); string(b) != "{}\n" {
					t.Fatalf("written through the link: %q", b)
				}
			}
		})
	}
}

// #241 review F3: a hard link at transcript.jsonl is refused, so nothing
// is appended to the file it shares.
func TestPhase11HardLinkedTranscript(t *testing.T) {
	st, id := queueRig(t)
	other := filepath.Join(t.TempDir(), "other.jsonl")
	if err := os.WriteFile(other, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	path := st.path(id, transcriptFile)
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := os.Link(other, path); err != nil {
		t.Skipf("link: %v", err)
	}
	if _, err := st.Append(id, Item{Kind: ItemMessage, Text: "x"}); err == nil {
		t.Fatal("appended through a hard link")
	}
	if b, _ := os.ReadFile(other); len(b) != 0 {
		t.Fatalf("written: %q", b)
	}
}
