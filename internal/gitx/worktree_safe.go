package gitx

import (
	"context"
	"errors"
)

// Safe worktree creation and removal (ADR "Phase 9 safe worktree
// creation"). Delegations and compares create worktrees only through
// PlanSafeAdd and ApplySafeAdd, remove them only through PlanSafeRemove and
// ApplySafeRemove, and run every other git command through SafeGit. Each
// reads the effective configuration first, refuses what a -c cannot
// override, and runs git with a fixed environment and -c list so that no
// hook, filter or other configured program starts. `agentflow start
// --worktree` does not use them.
//
// Lane 9.1 lands these declarations first. Until it implements them, every
// function returns ErrSafeNotImplemented and runs and writes nothing.

// SafeAdd is one new worktree on one new branch.
type SafeAdd struct {
	Checkout string // the repository's primary checkout, absolute
	Path     string // the new worktree, absolute; must not exist
	Branch   string // a new branch: delegate/aid_... or compare/aic_.../<harness>
	Start    string // a full commit SHA
}

// SafePlan says exactly what runs and what is written. It is part of the
// confirmation, and ApplySafeAdd refuses (changed) when a fresh plan differs.
type SafePlan struct {
	Git      string   `json:"git"`       // the git program, "~/..."
	Argv     []string `json:"argv"`      // the exact command line, every -c included
	EnvNames []string `json:"env_names"` // names only
	Hooks    []string `json:"hooks"`     // hook files and config hooks present that will not run
	Filters  []string `json:"filters"`   // filter drivers configured, all emptied
	Writes   []string `json:"writes"`    // the worktree, .git/worktrees/<name>, refs/heads/<branch> and its reflog
	Notes    []string `json:"notes"`     // e.g. "Git LFS files are checked out as pointers"
}

// Loss is what discarding a worktree and its branch loses.
type Loss struct {
	Changed   []string `json:"changed"`   // tracked paths with changes, at most 50
	Untracked []string `json:"untracked"` // at most 50
	Commits   []string `json:"commits"`   // "<short sha> <subject>" on the branch and on no other branch or remote ref, at most 50
	More      int      `json:"more"`      // entries left out
}

// Refusal codes of the safe commands (SafeRefusal.Code).
const (
	// CodeGitInclude: an include.* or includeIf.* key in local or worktree scope.
	CodeGitInclude = "git_include"
	// CodeGitConfigName: a filter.<d>.* or hook.<name>.* subsection holds
	// "=" or a line break, so -c cannot override it.
	CodeGitConfigName = "git_config_name"
	// CodeGitConfigUnsafe: in local or worktree scope, core.worktree set,
	// or core.bare true.
	CodeGitConfigUnsafe = "git_config_unsafe"
	// CodeGitPartialClone: extensions.partialClone, or a true remote.*.promisor.
	CodeGitPartialClone = "git_partial_clone"
	// CodeGitConfig: the configuration cannot be listed or parsed.
	CodeGitConfig = "git_config"
	// Safe add and remove only.
	CodeBranchExists     = "branch_exists"
	CodeWorktreeExists   = "worktree_exists"
	CodePathInRepository = "path_in_repository" // the path or its nearest existing parent is inside a git working tree
	CodeChanged          = "changed"            // the fresh plan differs from the confirmed one
)

// SafeRefusal is the error a safe command returns for a rule that refuses,
// before anything runs or is written. Keys are the offending configuration
// keys, each as "<scope> <file> <key>", so ai discard can print the manual
// fix.
type SafeRefusal struct {
	Code    string   `json:"code"`
	Message string   `json:"message"`
	Keys    []string `json:"keys,omitempty"`
}

func (r *SafeRefusal) Error() string { return r.Message }

// ErrSafeNotImplemented is what every safe command returns until lane 9.1
// implements it. Nothing runs and nothing is written.
var ErrSafeNotImplemented = errors.New("gitx: safe worktree commands are not implemented in this build")

// PlanSafeAdd works out the command that adds a's worktree and branch, and
// what it writes, without running or writing anything.
func PlanSafeAdd(ctx context.Context, a SafeAdd) (SafePlan, error) {
	return SafePlan{}, ErrSafeNotImplemented
}

// ApplySafeAdd plans a again, refuses changed when the plan differs from p,
// and runs it.
func ApplySafeAdd(ctx context.Context, a SafeAdd, p SafePlan) error {
	return ErrSafeNotImplemented
}

// PlanSafeRemove works out the commands that remove the worktree at path
// and its branch, and what removing them loses.
func PlanSafeRemove(ctx context.Context, checkout, path, branch string) (SafePlan, Loss, error) {
	return SafePlan{}, Loss{}, ErrSafeNotImplemented
}

// ApplySafeRemove plans the removal again, refuses changed when the plan
// differs from p, and runs it.
func ApplySafeRemove(ctx context.Context, checkout, path, branch string, p SafePlan) error {
	return ErrSafeNotImplemented
}

// SafeGit runs one git command of the fixed set in "the commands" below
// (status, private-index add and diff, rev-list, log, cat-file, ls-tree,
// ls-files, rev-parse, for-each-ref) in dir, with the refusals, environment
// and -c list computed again from dir's configuration as it is now.
func SafeGit(ctx context.Context, dir string, args ...string) (string, error) {
	return "", ErrSafeNotImplemented
}
