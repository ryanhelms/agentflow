//go:build !linux && !darwin

package ops

// flushInput does nothing here: there is no portable way to discard a
// partly typed line. The arm delay still drops input read before a prompt.
func flushInput(uintptr) {}
