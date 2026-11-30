//go:build linux

package jsonrpc

import (
	"errors"

	"golang.org/x/sys/unix"
)

// waitExited blocks until child pid has exited, without reaping it
// (WNOWAIT), and reports whether it could.
func waitExited(pid int) bool {
	for {
		var info unix.Siginfo
		err := unix.Waitid(unix.P_PID, pid, &info, unix.WEXITED|unix.WNOWAIT, nil)
		if errors.Is(err, unix.EINTR) {
			continue
		}
		return err == nil
	}
}
