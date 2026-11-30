//go:build linux || darwin

package aisession

// groupInSession reports whether a live process of process group pgid is
// in POSIX session sid.
func groupInSession(pgid, sid int) bool {
	for _, pid := range groupMembers(pgid) {
		if got, ok := processSID(pid); ok && got == sid {
			return true
		}
	}
	return false
}
