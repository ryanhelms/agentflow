//go:build linux || darwin

package aisession

import (
	"errors"
	"syscall"
)

// groupInSession reports whether a live process of process group pgid is
// in POSIX session sid.
func groupInSession(pgid, sid int) bool {
	for _, pid := range groupMembers(pgid) {
		if got, ok := processSID(pid); ok && got == sid {
			return true
		}
	}
	return false
}

// processExists reports whether a process with this PID exists. Only
// "no such process" counts as none: a process agentflow may not signal
// still exists.
func processExists(pid int) bool {
	err := syscall.Kill(pid, 0)
	return !errors.Is(err, syscall.ESRCH)
}
