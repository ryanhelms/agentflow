//go:build unix && !linux && !darwin

package jsonrpc

// waitExited cannot wait without reaping here: a group is then signalled
// only while the child runs.
func waitExited(int) bool { return false }
