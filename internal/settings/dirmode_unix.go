//go:build !windows

package settings

import (
	"errors"
	"os"
	"syscall"
)

// narrowFolder takes group and other access off the folder at path, keeping
// the owner's bits. It opens the folder without following a link
// (O_NOFOLLOW, O_DIRECTORY) and changes the open folder, so a folder swapped
// for a link after info was read is refused, not changed.
func narrowFolder(path string, info os.FileInfo) error {
	f, err := os.OpenFile(path, os.O_RDONLY|syscall.O_DIRECTORY|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return err
	}
	defer func() { _ = f.Close() }()
	got, err := f.Stat()
	if err != nil {
		return err
	}
	if !os.SameFile(info, got) {
		return errors.New("the settings journal folder changed while it was checked")
	}
	return f.Chmod(got.Mode().Perm() & 0o700)
}
