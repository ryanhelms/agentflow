//go:build windows

package aicompare

import (
	"errors"
	"math"
	"syscall"
)

const (
	// processQueryLimitedInformation is PROCESS_QUERY_LIMITED_INFORMATION.
	processQueryLimitedInformation = 0x1000
	// errorInvalidParameter is OpenProcess's error for a PID no process has.
	errorInvalidParameter = syscall.Errno(87)
	// stillActive is GetExitCodeProcess's code for a running process.
	stillActive = 259
)

// processAlive reports whether a process with pid is running. A process
// that cannot be opened for another reason than not existing counts as
// alive.
func processAlive(pid int) bool {
	if pid <= 0 || pid > math.MaxUint32 {
		return false
	}
	h, err := syscall.OpenProcess(processQueryLimitedInformation, false, uint32(pid))
	if err != nil {
		return !errors.Is(err, errorInvalidParameter)
	}
	defer func() { _ = syscall.CloseHandle(h) }()
	var code uint32
	if err := syscall.GetExitCodeProcess(h, &code); err != nil {
		return true
	}
	return code == stillActive
}
