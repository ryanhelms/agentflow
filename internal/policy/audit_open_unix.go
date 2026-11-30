//go:build !windows

package policy

import (
	"os"
	"syscall"
)

// openAuditFile opens an audit file (or its lock) for appending, creating it
// 0600 when it is missing. It refuses a link (O_NOFOLLOW), returns at once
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
	if info, err := f.Stat(); err != nil || !info.Mode().IsRegular() {
		_ = f.Close()
		return nil, errNotRegularAudit
	}
	return f, nil
}
