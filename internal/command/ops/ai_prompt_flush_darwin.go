//go:build darwin

package ops

import (
	"syscall"
	"unsafe"
)

// flushInput discards what was typed at the terminal fd and not read yet
// (TIOCFLUSH with FREAD), so a line partly typed before a prompt never
// answers it (phase 11 P5.16). On anything but a terminal it does nothing.
func flushInput(fd uintptr) {
	which := 1 // FREAD
	_, _, _ = syscall.Syscall(syscall.SYS_IOCTL, fd, uintptr(syscall.TIOCFLUSH), uintptr(unsafe.Pointer(&which)))
}
