//go:build darwin

package jsonrpc

import (
	"errors"

	"golang.org/x/sys/unix"
)

// waitExited blocks until child pid has exited, without reaping it, and
// reports whether it could. A kqueue NOTE_EXIT wakes it; a zombie check
// every 200 ms covers a child that exited before the filter was added. When
// kqueue fails it returns false, and KillGroupOnExit then does nothing for
// this child, as on systems without such a wait (exitwait_unix_other.go).
func waitExited(pid int) bool {
	kq, err := unix.Kqueue()
	if err != nil {
		return false
	}
	defer unix.Close(kq)
	var ev unix.Kevent_t
	unix.SetKevent(&ev, pid, unix.EVFILT_PROC, unix.EV_ADD|unix.EV_ONESHOT)
	ev.Fflags = unix.NOTE_EXIT
	changes := []unix.Kevent_t{ev}
	out := make([]unix.Kevent_t, 1)
	tick := unix.NsecToTimespec(200e6)
	for {
		n, err := unix.Kevent(kq, changes, out, &tick)
		changes = nil
		switch {
		case errors.Is(err, unix.EINTR):
			continue
		case errors.Is(err, unix.ESRCH):
			return true // exited before the filter was added: a zombie until reaped
		case err != nil:
			return false
		case n == 1 && out[0].Flags&unix.EV_ERROR != 0:
			return out[0].Data == int64(unix.ESRCH)
		case n == 1:
			return true
		}
		if zombie(pid) {
			return true
		}
	}
}

// zombie reports whether pid has exited and waits to be reaped (SZOMB).
func zombie(pid int) bool {
	k, err := unix.SysctlKinfoProc("kern.proc.pid", pid)
	return err == nil && k.Proc.P_stat == 5 // SZOMB
}
