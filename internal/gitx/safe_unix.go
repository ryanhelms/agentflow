//go:build !windows

package gitx

import (
	"os/exec"
	"syscall"
)

// setProcessGroup starts git in its own process group and makes a cancel
// kill the whole group, so nothing git started outlives the command.
func setProcessGroup(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error {
		if cmd.Process == nil {
			return nil
		}
		return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
	}
}

func isWindows() bool { return false }

// openNoBlock opens a FIFO without waiting for a writer, so a pipe planted
// where git keeps a file is refused instead of blocking.
const openNoBlock = syscall.O_NONBLOCK
