//go:build !linux && !darwin

package aisession

// processStart: no portable start time, so a lost harness is never killed
// by a reader; ai status says so.
func processStart(int) (string, bool) { return "", false }

func killGroup(int) {}

func processSID(int) (int, bool) { return 0, false }

func groupInSession(int, int) bool { return false }

func processExists(int) bool { return true }
