//go:build windows

package settings

import "os"

// narrowFolder does nothing on Windows: Go's mode bits there set only the
// read-only flag, and access is an ACL, private to the user in the home.
func narrowFolder(string, os.FileInfo) error { return nil }
