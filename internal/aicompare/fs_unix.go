//go:build unix

package aicompare

import "syscall"

// openNoBlock opens a FIFO without waiting for a writer.
const openNoBlock = syscall.O_NONBLOCK
