//go:build !unix

package aicompare

import "os/exec"

// processGroup kills the test process when it is cancelled. Windows has no
// process groups to signal; the process is killed on its own.
func processGroup(cmd *exec.Cmd) {
	cmd.Cancel = func() error {
		if cmd.Process == nil {
			return nil
		}
		return cmd.Process.Kill()
	}
}
