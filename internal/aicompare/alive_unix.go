//go:build unix

package aicompare

import (
	"errors"
	"syscall"
)

// processAlive reports whether a process with pid exists. A process of
// another user (EPERM) counts as alive.
func processAlive(pid int) bool {
	err := syscall.Kill(pid, 0)
	return err == nil || errors.Is(err, syscall.EPERM)
}
