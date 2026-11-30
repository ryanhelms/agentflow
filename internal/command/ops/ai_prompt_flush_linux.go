//go:build linux

package ops

import "golang.org/x/sys/unix"

// flushInput discards what was typed at the terminal fd and not read yet
// (TCFLSH with TCIFLUSH), so a line partly typed before a prompt never
// answers it (phase 11 P5.16). On anything but a terminal it does nothing.
func flushInput(fd uintptr) {
	_ = unix.IoctlSetInt(int(fd), unix.TCFLSH, unix.TCIFLUSH)
}
