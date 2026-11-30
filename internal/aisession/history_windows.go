//go:build windows

package aisession

import (
	"errors"
	"os"
)

// openHistoryFile opens a transcript for ai history. Go has no O_NOFOLLOW
// on Windows, so, as readRegular does, a link is refused before the open and
// the open file must be the one Lstat saw. There are no FIFOs in the file
// system.
func openHistoryFile(path string) (*os.File, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("aisession: the transcript is not a regular file")
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	if got, err := f.Stat(); err != nil || !os.SameFile(info, got) {
		_ = f.Close()
		return nil, errors.New("aisession: the transcript was replaced")
	}
	return f, nil
}

// openTranscriptAppend opens a transcript for appending, refusing a link
// and any file that is not regular, as openHistoryFile does.
func openTranscriptAppend(path string) (*os.File, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errNotRegularTranscript
	}
	f, err := os.OpenFile(path, os.O_APPEND|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	if got, err := f.Stat(); err != nil || !os.SameFile(info, got) {
		_ = f.Close()
		return nil, errors.New("aisession: the transcript was replaced")
	}
	return f, nil
}

// extraLinks: Windows hard links are not checked.
func extraLinks(os.FileInfo) bool { return false }
