//go:build !windows

package aisession

import "syscall"

// openNoBlock makes an open return at once on a FIFO or device (F1).
const openNoBlock = syscall.O_NONBLOCK
