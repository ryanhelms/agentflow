//go:build unix

package harness

import (
	"os/exec"
	"syscall"
)

// setInstallGroup makes the package manager lead a new process group, so a
// cancelled install ends with everything it started.
func setInstallGroup(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
}

// killInstall ends the package manager and its group.
func killInstall(cmd *exec.Cmd) {
	killInstallGroup(cmd)
	_ = cmd.Process.Kill()
}

// killInstallGroup sends SIGKILL to what is left of the group.
func killInstallGroup(cmd *exec.Cmd) {
	if cmd.Process != nil {
		_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
	}
}
