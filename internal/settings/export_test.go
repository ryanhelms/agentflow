package settings

// FailJournalWrites makes journal writes fail until the returned function
// runs.
func FailJournalWrites(err error) func() {
	old := writeJournalFile
	writeJournalFile = func(string, string) error { return err }
	return func() { writeJournalFile = old }
}

// FailPersonalWrites makes personal layer writes fail until the returned
// function runs.
func FailPersonalWrites(err error) func() {
	old := writePersonalFile
	writePersonalFile = func(string, string) error { return err }
	return func() { writePersonalFile = old }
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
