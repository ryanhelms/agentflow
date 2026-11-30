//go:build !windows

package aisession

import (
	"os"
	"path/filepath"
	"strconv"
	"syscall"
	"testing"
	"time"
)

// Phase 11 B.4: a FIFO where a session file is expected never hangs its
// reader; each reader returns at once with no data.
func TestPhase11ReadersDoNotWaitOnAFIFO(t *testing.T) {
	st, id := queueRig(t)
	home := filepath.Dir(st.dir)
	common := t.TempDir()
	const did, cid = "aid_0123456789abcdef", "aic_0123456789abcdef"
	for _, c := range []struct {
		name, path string
		read       func() bool // reports whether the reader returned data
	}{
		{"draft (store)", st.path(id, draftFile), func() bool { b, _ := st.readDraft(id); return b != nil }},
		{"draft", st.path(id, draftFile), func() bool { b, _ := ReadDraft(st, id); return b != nil }},
		{"turn draft", filepath.Join(st.Dir(id), turnsDir, strconv.Itoa(1), draftFile), func() bool { b, _ := ReadTurnDraft(st, id, 1); return b != nil }},
		{"claim token", st.path(id, claimTokenFile), func() bool { return st.validClaim(id, "x") }},
		{"repo id", filepath.Join(common, "agentflow", "events", "repo-id"), func() bool { return repoIDOf(common) != "" }},
		{"delegation", delegationPath(home, did), func() bool { _, err := ReadDelegation(home, did); return err == nil }},
		{"compare", CompareRecordPath(home, cid), func() bool { _, err := readCompareRecord(home, cid); return err == nil }},
		{"usage", filepath.Join(t.TempDir(), usageFile), nil},
	} {
		t.Run(c.name, func(t *testing.T) {
			if err := os.MkdirAll(filepath.Dir(c.path), 0o700); err != nil {
				t.Fatal(err)
			}
			_ = os.Remove(c.path)
			if err := syscall.Mkfifo(c.path, 0o600); err != nil {
				t.Skipf("mkfifo: %v", err)
			}
			t.Cleanup(func() { _ = os.Remove(c.path) })
			read := c.read
			if read == nil {
				read = func() bool { r, _ := readUsage(c.path); return r != nil }
			}
			done := make(chan bool, 1)
			go func() { done <- read() }()
			select {
			case got := <-done:
				if got {
					t.Error("a FIFO was read as data")
				}
			case <-time.After(2 * time.Second):
				t.Fatal("the reader waited on the FIFO")
			}
		})
	}
}
