//go:build !windows

package aisession

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

// A transcript that is not a plain file is never read: a FIFO does not hang
// the search, and a link is not followed.
func TestHistoryUnsafeTranscript(t *testing.T) {
	line, err := json.Marshal(Item{Seq: 1, Kind: ItemPrompt, Text: "needle elsewhere"})
	if err != nil {
		t.Fatal(err)
	}
	elsewhere := filepath.Join(t.TempDir(), "elsewhere.jsonl")
	if err := os.WriteFile(elsewhere, append(line, '\n'), 0o600); err != nil {
		t.Fatal(err)
	}
	for name, plant := range map[string]func(string) error{
		"a FIFO": func(path string) error { return syscall.Mkfifo(path, 0o600) },
		"a link": func(path string) error { return os.Symlink(elsewhere, path) },
	} {
		t.Run(name, func(t *testing.T) {
			r := newHistoryRig(t)
			id := r.add(r.here, Session{}, "needle")
			path := r.st.path(id, transcriptFile)
			if err := os.Remove(path); err != nil {
				t.Fatal(err)
			}
			if err := plant(path); err != nil {
				t.Fatal(err)
			}
			done := make(chan struct{})
			go func() {
				defer close(done)
				entries, matches, err := History(r.st, r.here, Query{Text: "needle"})
				if !errors.Is(err, ErrHistoryTruncated) || len(matches) != 0 || len(entries) != 0 {
					t.Errorf("search: entries %+v, matches %+v, %v", entries, matches, err)
				}
				entries, _, err = History(r.st, r.here, Query{})
				if err != nil || len(entries) != 1 || entries[0].Transcript || entries[0].Prompt != "" {
					t.Errorf("listing: %+v, %v", entries, err)
				}
				// The prompt's own read, were the file swapped after the
				// listing looked at it.
				if got := firstPrompt(path); got != "" {
					t.Errorf("first prompt %q", got)
				}
			}()
			select {
			case <-done:
			case <-time.After(10 * time.Second):
				t.Fatal("reading the transcript did not return")
			}
		})
	}
}
