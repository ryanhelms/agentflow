//go:build linux || darwin

package ops

import "golang.org/x/sys/unix"

// SameTerminal reports whether in and out are both agentflow's own terminal: a
// terminal tells its foreground process group (TIOCGPGRP) only to processes it
// controls. So an answer typed at in is typed where what is printed to out is
// read. A variable so tests can stand in for a terminal.
var SameTerminal = func(in, out uintptr) bool {
	return ownTerminal(in) && ownTerminal(out)
}

func ownTerminal(fd uintptr) bool {
	_, err := unix.IoctlGetInt(int(fd), unix.TIOCGPGRP)
	return err == nil
}
