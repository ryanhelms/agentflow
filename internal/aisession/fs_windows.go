//go:build windows

package aisession

// openNoBlock is 0 on Windows, which has no FIFOs in the file system: an
// open there does not wait for a writer.
const openNoBlock = 0
