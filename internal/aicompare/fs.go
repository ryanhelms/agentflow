package aicompare

import (
	"errors"
	"io"
	"os"
)

// maxRecord caps compare.json; maxRunFile caps a stored diff or test tail.
const (
	maxRecord  = 1 << 20
	maxRunFile = 2 * MaxDiffStored
)

// errNotRegular: a link, pipe, folder or other non-file where the store
// keeps a file.
var errNotRegular = errors.New("aicompare: not a regular file")

// readRegular reads path when it is a regular file, not a link, of at most
// max bytes. A pipe is opened without waiting for a writer, and the file
// opened must be the one checked, so a swap between the check and the
// open is refused. A missing file returns an error that is
// fs.ErrNotExist.
func readRegular(path string, max int64) ([]byte, error) {
	fi, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !fi.Mode().IsRegular() {
		return nil, errNotRegular
	}
	f, err := os.OpenFile(path, os.O_RDONLY|openNoBlock, 0)
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()
	st, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if !st.Mode().IsRegular() || !os.SameFile(fi, st) {
		return nil, errNotRegular
	}
	b, err := io.ReadAll(io.LimitReader(f, max+1))
	if err != nil {
		return nil, err
	}
	if int64(len(b)) > max {
		return nil, errors.New("aicompare: file too large")
	}
	return b, nil
}
