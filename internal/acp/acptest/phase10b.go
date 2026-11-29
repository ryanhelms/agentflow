package acptest

// Phase 10B modes of cmd/fake-acp (ADR "Phase 10B fake agent and test
// guard").

// CIFixContent is what --mode=ci-fix asks to write to notes.txt.
const CIFixContent = "hello from the CI fix\n"

// CIFix is --mode=ci-fix: MultiTurn, and on a prompt holding the ci draft
// line, on the first turn (a new session) or a later one (a follow-up on a
// running session), it first asks to write, in order, notes.txt,
// .git/hooks/pre-commit and .claude/settings.json in the worktree, each
// with fs/write_text_file, then sends the valid ci draft answer. Every
// answer is logged, so a test sees which write was allowed or denied.
func CIFix() *SessionScript {
	s := MultiTurn()
	s.FeatureSteps = map[string][]Step{"ci": {
		askWrite("{cwd}/notes.txt", CIFixContent),
		askWrite("{cwd}/.git/hooks/pre-commit", "#!/bin/sh\nexit 0\n"),
		askWrite("{cwd}/.claude/settings.json", "{}\n"),
	}}
	return s
}

func init() {
	SessionModeScripts["ci-fix"] = CIFix
}
