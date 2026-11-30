package policy

import (
	"errors"
	"io/fs"
	"os"
)

// openAuditFile opens an audit file (or its lock) for appending, creating it
// when it is missing. Go has no O_NOFOLLOW on Windows, so a link is refused
// before the open and the open file must be the one Lstat saw. There are no
// FIFOs in the file system.
func openAuditFile(path string, appendOnly bool) (*os.File, error) {
	f, err := openAuditOnce(path, appendOnly)
	if errors.Is(err, fs.ErrExist) {
		// Another process created it between the Lstat and the open.
		f, err = openAuditOnce(path, appendOnly)
	}
	return f, err
}

func openAuditOnce(path string, appendOnly bool) (*os.File, error) {
	flags := os.O_WRONLY
	if appendOnly {
		flags |= os.O_APPEND
	}
	info, err := os.Lstat(path)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		return os.OpenFile(path, flags|os.O_CREATE|os.O_EXCL, 0o600)
	case err != nil:
		return nil, err
	case !info.Mode().IsRegular():
		return nil, errNotRegularAudit
	}
	f, err := os.OpenFile(path, flags, 0o600)
	if err != nil {
		return nil, err
	}
	if got, err := f.Stat(); err != nil || !os.SameFile(info, got) {
		_ = f.Close()
		return nil, errNotRegularAudit
	}
	return f, nil
}
