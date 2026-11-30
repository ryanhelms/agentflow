//go:build !windows

package policy

import (
	"os"
	"syscall"
)

// openAuditFile opens an audit file (or its lock) for appending, creating it
// 0600 when it is missing and narrowing a wider one to 0600. It refuses a link (O_NOFOLLOW), returns at once
// on a FIFO with no reader (O_NONBLOCK) and refuses anything that is not a
// regular file once open. appendOnly is false for the lock and the size check.
func openAuditFile(path string, appendOnly bool) (*os.File, error) {
	flags := os.O_CREATE | os.O_WRONLY | syscall.O_NOFOLLOW | syscall.O_NONBLOCK
	if appendOnly {
		flags |= os.O_APPEND
	}
	f, err := os.OpenFile(path, flags, 0o600)
	if err != nil {
		return nil, err
	}
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		_ = f.Close()
		return nil, errNotRegularAudit
	}
	// A file from before rotation may be wider. A hard-linked one is left
	// as it is: narrowing it would change the other name's file too.
	if st, ok := info.Sys().(*syscall.Stat_t); info.Mode().Perm()&0o077 != 0 && ok && st.Nlink <= 1 {
		_ = f.Chmod(0o600)
	}
	return f, nil
}
