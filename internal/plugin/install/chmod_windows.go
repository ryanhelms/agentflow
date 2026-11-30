package install

import "os"

// chmodDir clears the read-only attribute of folder p. Go has no
// O_NOFOLLOW on Windows: a link is skipped by its Lstat.
func chmodDir(p string) {
	if info, err := os.Lstat(p); err == nil && info.IsDir() && info.Mode()&os.ModeSymlink == 0 {
		_ = os.Chmod(p, 0o700) //nolint:gosec // a directory needs its search bit, and this makes a read-only copy deletable
	}
}
