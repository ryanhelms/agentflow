//go:build !windows

package aisession

import (
	"os"
	"syscall"
)

// openHistoryFile opens a transcript for ai history: it returns at once on a
// FIFO and refuses a link.
func openHistoryFile(path string) (*os.File, error) {
	return os.OpenFile(path, os.O_RDONLY|openNoBlock|syscall.O_NOFOLLOW, 0)
}

// openTranscriptAppend opens a transcript for appending: it returns at once
// on a FIFO with no reader, refuses a link, and refuses any file that is
// not regular.
func openTranscriptAppend(path string) (*os.File, error) {
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY|openNoBlock|syscall.O_NOFOLLOW, 0o600)
	if err != nil {
		return nil, err
	}
	if info, err := f.Stat(); err != nil || !info.Mode().IsRegular() {
		_ = f.Close()
		return nil, errNotRegularTranscript
	}
	return f, nil
}
