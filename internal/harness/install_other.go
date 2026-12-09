//go:build !unix

package harness

import "os/exec"

func setInstallGroup(*exec.Cmd) {}

func killInstall(cmd *exec.Cmd) { _ = cmd.Process.Kill() }

func killInstallGroup(*exec.Cmd) {}
