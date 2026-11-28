//go:build unix

package aicompare

import (
	"os/exec"
	"syscall"
)

// processGroup runs cmd in its own process group and makes cancelling it
// kill the whole group, so a test's children end with it.
func processGroup(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error {
		if cmd.Process == nil {
			return nil
		}
		return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
	}
}
