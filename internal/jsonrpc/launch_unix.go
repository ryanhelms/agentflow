//go:build unix

package jsonrpc

import (
	"errors"
	"os"
	"os/exec"
	"syscall"
)

// setProcessGroup makes the child lead a new process group, so Kill can
// end the child and everything it started.
func setProcessGroup(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
}

// killProcess sends SIGKILL to the child's process group, while g says the
// child is not reaped yet, then to the child itself in case it left the
// group.
func killProcess(p *os.Process, g *group) error {
	groupErr := g.signal(p.Pid)
	err := p.Kill()
	if err == nil || errors.Is(err, os.ErrProcessDone) {
		if groupErr != nil && !errors.Is(groupErr, syscall.ESRCH) {
			return groupErr
		}
		return nil
	}
	return err
}

// signalGroup sends SIGKILL to process group pid.
func signalGroup(pid int) error {
	return syscall.Kill(-pid, syscall.SIGKILL)
}
