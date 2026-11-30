//go:build linux

package ops

import (
	"syscall"
)

// flushInput discards what was typed at the terminal fd and not read yet
// (TCFLSH with TCIFLUSH), so a line partly typed before a prompt never
// answers it (phase 11 P5.16). On anything but a terminal it does nothing.
func flushInput(fd uintptr) {
	const tciflush = 0
	_, _, _ = syscall.Syscall(syscall.SYS_IOCTL, fd, uintptr(syscall.TCFLSH), tciflush)
}
