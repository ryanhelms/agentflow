//go:build windows

package gitx

import "os/exec"

// setProcessGroup kills only git itself on Windows (phase 5 decision 9).
func setProcessGroup(*exec.Cmd) {}

func isWindows() bool { return true }
