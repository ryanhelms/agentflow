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
