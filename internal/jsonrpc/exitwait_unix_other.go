//go:build unix && !linux && !darwin

package jsonrpc

// waitExited cannot wait without reaping here, so KillGroupOnExit does
// nothing: what a child that exits by itself left in its group keeps
// running. A kill on timeout or cancel (killProcess) still signals the group
// while the child is not yet reaped.
func waitExited(int) bool { return false }
