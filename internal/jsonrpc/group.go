package jsonrpc

import "sync"

// group guards the signals sent to a child's process group (#119.3). The
// group's ID is the child's PID, which the system may give to an unrelated
// process once the child is reaped and its group is empty. So the group is
// signalled only before the child is reaped: while the child is alive, or
// exited but not yet waited for (waitExited), when its PID and so the group
// ID cannot be reused.
type group struct {
	mu     sync.Mutex
	reaped bool
}

// signal sends SIGKILL to group pid unless the child was reaped.
func (g *group) signal(pid int) error {
	if g == nil || pid <= 1 {
		return nil
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.reaped {
		return nil
	}
	return signalGroup(pid)
}

// reap waits for the child to exit without reaping it, kills what is left
// of its group when killRest is true and waiting without reaping is
// possible here, then marks the child reaped: wait (exec.Cmd.Wait) must
// follow at once.
func (g *group) reap(pid int, killRest bool) {
	if waitExited(pid) && killRest {
		_ = g.signal(pid)
	}
	g.mu.Lock()
	g.reaped = true
	g.mu.Unlock()
}
