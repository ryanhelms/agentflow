//go:build !unix

package aicompare

// openNoBlock is 0 where the file system has no FIFOs (Windows).
const openNoBlock = 0
