//go:build !unix && !windows

package aicompare

// processAlive cannot tell here, so a process counts as alive until the
// tests' time limit passes.
func processAlive(int) bool { return true }
