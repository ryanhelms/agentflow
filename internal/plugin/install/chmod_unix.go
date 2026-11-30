//go:build !windows

package install

import (
	"os"
	"syscall"
)

// chmodDir makes folder p writable (0700) through a handle opened with
// O_NOFOLLOW, so a folder swapped for a link is skipped, never followed.
func chmodDir(p string) {
	f, err := os.OpenFile(p, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_DIRECTORY, 0)
	if err != nil {
		return
	}
	defer f.Close()
	if info, err := f.Stat(); err == nil && info.IsDir() {
		_ = f.Chmod(0o700)
	}
}
