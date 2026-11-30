//go:build !unix

package jsonrpc

import (
	"os"
	"os/exec"
)

// setProcessGroup does nothing here: without job objects (left out of
// phase 5) only the child itself can be killed.
func setProcessGroup(*exec.Cmd) {}

// killProcess kills the child only.
func killProcess(p *os.Process, _ *group) error { return p.Kill() }

// signalGroup does nothing: there are no process groups to signal.
func signalGroup(int) error { return nil }

// waitExited cannot wait without reaping here.
func waitExited(int) bool { return false }
