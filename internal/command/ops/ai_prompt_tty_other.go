//go:build !linux && !darwin

package ops

// SameTerminal cannot be told here, so the terminal a request prints to is
// taken to be the one typed at. A variable so tests can stand in for a
// terminal.
var SameTerminal = func(uintptr, uintptr) bool { return true }
