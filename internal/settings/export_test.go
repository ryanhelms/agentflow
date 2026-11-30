package settings

import "os"

// FailJournalWrites makes journal writes fail until the returned function
// runs.
func FailJournalWrites(err error) func() {
	old := writeJournalFile
	writeJournalFile = func(string, string, os.FileInfo) error { return err }
	return func() { writeJournalFile = old }
}

// FailPersonalWrites makes personal layer writes fail until the returned
// function runs.
func FailPersonalWrites(err error) func() {
	old := writePersonalFile
	writePersonalFile = func(string, string, os.FileInfo) error { return err }
	return func() { writePersonalFile = old }
}

// BeforeWrite runs f between a save's last check and each of its writes,
// until the returned function runs.
func BeforeWrite(f func(path string)) func() {
	old := beforeWrite
	beforeWrite = f
	return func() { beforeWrite = old }
}

// OverrideTempRoots replaces the fixed temporary folders of the person-only
// override rule (R34) until the returned function runs.
func OverrideTempRoots(roots ...string) func() {
	old := tempRoots
	tempRoots = func(string) []string { return roots }
	return func() { tempRoots = old }
}

// TempRoots are the fixed temporary folders for the account folder account.
func TempRoots(account string) []string { return tempRoots(account) }
