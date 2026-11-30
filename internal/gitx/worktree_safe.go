package gitx

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// Safe worktree creation and removal (ADR "Phase 9 safe worktree
// creation"). Delegations and compares create worktrees only through
// PlanSafeAdd and ApplySafeAdd, remove them only through PlanSafeRemove and
// ApplySafeRemove, and run every other git command through SafeGit and
// SafeDiff. Each reads the effective configuration first, refuses what a -c
// cannot override, and runs git with a fixed environment and -c list so
// that no hook, filter or other configured program starts. `agentflow
// start --worktree` does not use them.
//
// The runtime (the git program, the account HOME, the session PATH and the
// empty hooks folder) comes from the caller through WithSafeEnv: gitx sits
// below config and harness, which hold the phase 7 PATH and home rules.
// Without a SafeEnv every safe command refuses (git_config) and runs nothing.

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
	// Then is the second command line of a removal (update-ref -d of the
	// branch at the tip shown), run with the -c list computed again
	// (integration amendment).
	Then []string `json:"then,omitempty"`
	// Tip is a removal's branch tip, a full SHA; Loss what removing loses.
	// Both are bound into the plan: ApplySafeRemove refuses changed when
	// either differs, and the branch is deleted only at Tip (review 1).
	Tip  string `json:"tip,omitempty"`
	Loss *Loss  `json:"loss,omitempty"`
	// LossSHA256 is the SHA-256 of every changed, untracked and ignored
	// path and every lost commit, uncapped, so an entry beyond the cap
	// cannot change unseen (re-review 2).
	LossSHA256 string `json:"loss_sha256,omitempty"`
}

// Loss is what discarding a worktree and its branch loses.
type Loss struct {
	Changed   []string `json:"changed"`   // tracked paths with changes, at most 50; an edit git status hides (assume-unchanged, skip-worktree or an index entry that says unchanged) ends in " (hidden from git status: <why>)"
	Untracked []string `json:"untracked"` // at most 50
	Ignored   []string `json:"ignored"`   // ignored files (by .gitignore, info/exclude or core.excludesFile), at most 50
	Commits   []string `json:"commits"`   // "<short sha> <subject>" on the branch, the worktree's HEAD, its own refs (refs/worktree, refs/bisect, refs/rewritten), its reflogs, pseudorefs (ORIG_HEAD, MERGE_HEAD, ...) and rebase or sequencer state, or the branch's reflog, and on no other branch or remote ref, at most 50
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
	// or core.bare true; or a reference store other than files.
	CodeGitConfigUnsafe = "git_config_unsafe"
	// CodeGitPartialClone: extensions.partialClone, or a true remote.*.promisor.
	CodeGitPartialClone = "git_partial_clone"
	// CodeGitConfig: the configuration cannot be listed or parsed, or the
	// safe environment is missing or not empty.
	CodeGitConfig = "git_config"
	// Safe add and remove only.
	CodeBranchExists     = "branch_exists"
	CodeWorktreeExists   = "worktree_exists"
	CodePathInRepository = "path_in_repository" // the path or its nearest existing parent is inside a git working tree
	CodeChanged          = "changed"            // the fresh plan differs from the confirmed one
	// CodeNestedRepository: something below the worktree root is named
	// .git (a nested repository, or a submodule or gitlink folder that holds
	// one), whose commits and files removal would delete unlisted.
	CodeNestedRepository = "nested_repository"
	// CodeShallowHistory: a shallow file names a commit removal would
	// lose, so the commits below it cannot be listed.
	CodeShallowHistory = "shallow_history"
	// CodeGitArgs: a command, flag, branch or start outside what the safe
	// commands run.
	CodeGitArgs = "git_args"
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

// SafeEnv is the runtime of the safe commands. aisession.SafeGitEnv builds
// it from the phase 7 rules; gitx's own tests build their own.
type SafeEnv struct {
	// Git is the git program, absolute, found on the session PATH rules.
	Git string
	// Home is the account HOME; XDGConfigHome is passed only when set.
	Home          string
	XDGConfigHome string
	// PATH is the session PATH (entries inside any repository dropped).
	PATH []string
	// Locale holds LANG, LC_* and TZ as NAME=value; other names are dropped.
	Locale []string
	// HooksDir is an empty 0700 folder in the agentflow home, passed as
	// core.hooksPath. Every command checks that it is still empty.
	HooksDir string
	// Scratch is a private 0700 folder in the agentflow home for SafeDiff's
	// index and objects.
	Scratch string
	// NoSystemConfig sets GIT_CONFIG_NOSYSTEM=1. Tests only, so a runner's
	// /etc/gitconfig cannot change what they prove; it shows in env_names.
	NoSystemConfig bool
	// Timeout bounds each git command; 0 means DefaultSafeTimeout.
	Timeout time.Duration
}

// DefaultSafeTimeout bounds one safe git command.
const DefaultSafeTimeout = 2 * time.Minute

type safeEnvKey struct{}

// WithSafeEnv carries e to the safe commands.
func WithSafeEnv(ctx context.Context, e SafeEnv) context.Context {
	return context.WithValue(ctx, safeEnvKey{}, e)
}

type safeCommonKey struct{}

// WithSafeCommon binds the safe commands in ctx to one repository: a
// linked worktree whose verified common git directory is not common is
// refused git_config. PlanSafeRemove binds the checkout's own; a compare
// binds its record's.
func WithSafeCommon(ctx context.Context, common string) context.Context {
	return context.WithValue(ctx, safeCommonKey{}, common)
}

// SafeEnvFrom returns the SafeEnv in ctx.
func SafeEnvFrom(ctx context.Context) (SafeEnv, bool) {
	e, ok := ctx.Value(safeEnvKey{}).(SafeEnv)
	return e, ok
}

func safeEnv(ctx context.Context) (SafeEnv, error) {
	e, ok := SafeEnvFrom(ctx)
	if !ok || e.Git == "" || !filepath.IsAbs(e.Git) || e.Home == "" || !filepath.IsAbs(e.Home) ||
		e.HooksDir == "" || !filepath.IsAbs(e.HooksDir) {
		return SafeEnv{}, &SafeRefusal{Code: CodeGitConfig, Message: "agentflow has no safe git environment for this command, so it runs nothing."}
	}
	if err := emptyPrivateDir(e.HooksDir); err != nil {
		return SafeEnv{}, &SafeRefusal{Code: CodeGitConfig, Message: "agentflow's empty hooks folder " + e.HooksDir + " " + err.Error() + ", so it runs nothing."}
	}
	return e, nil
}

// emptyPrivateDir reports an error unless dir is a real folder, not a
// symlink, with no entries and no permission for group or others.
func emptyPrivateDir(dir string) error {
	if err := privateDir(dir); err != nil {
		return err
	}
	ents, err := os.ReadDir(dir)
	if err != nil {
		return errors.New("cannot be read")
	}
	if len(ents) != 0 {
		return errors.New("is not empty")
	}
	return nil
}

// privateDir reports an error unless dir is a real folder, not a symlink,
// with no permission for group or others.
func privateDir(dir string) error {
	fi, err := os.Lstat(dir)
	if err != nil {
		return errors.New("cannot be read")
	}
	if !fi.IsDir() {
		return errors.New("is not a folder")
	}
	if !isWindows() && fi.Mode().Perm()&0o077 != 0 {
		return errors.New("can be used by other accounts")
	}
	return nil
}

// scratchDir makes a private temporary folder in SafeEnv.Scratch, which
// must be a real 0700 folder, not a link (re-review 5, finding 3).
func scratchDir(env SafeEnv, prefix string) (string, error) {
	if env.Scratch == "" || !filepath.IsAbs(env.Scratch) {
		return "", &SafeRefusal{Code: CodeGitConfig, Message: "agentflow has no private folder for its index."}
	}
	if _, err := os.Lstat(env.Scratch); errors.Is(err, os.ErrNotExist) {
		if err := os.MkdirAll(env.Scratch, 0o700); err != nil {
			return "", err
		}
	}
	if err := privateDir(env.Scratch); err != nil {
		return "", &SafeRefusal{Code: CodeGitConfig, Message: "agentflow's private folder " + Visible(env.Scratch) + " " + err.Error() + ", so it runs nothing."}
	}
	return os.MkdirTemp(env.Scratch, prefix)
}

// ---- which repository git reads ----

// repoPin is the repository a safe command runs in, verified from the
// files on disk and passed to git as GIT_DIR, GIT_COMMON_DIR and
// GIT_WORK_TREE, so a file swapped after the check cannot redirect git
// (re-review 5, finding 1).
type repoPin struct {
	gitDir, common, work string
}

// adminPath is a path read from a file in a worktree's admin folder:
// relative paths (worktree.useRelativePaths) are relative to that folder.
func adminPath(admin string, b []byte) string {
	p := strings.TrimSpace(string(b))
	if p != "" && !filepath.IsAbs(p) {
		p = filepath.Join(admin, p)
	}
	return p
}

func (r repoPin) env() []string {
	if r.gitDir == "" {
		return nil
	}
	return []string{"GIT_DIR=" + r.gitDir, "GIT_COMMON_DIR=" + r.common, "GIT_WORK_TREE=" + r.work}
}

// PinnedDirs is the git directory and common git directory of the working
// tree that holds dir, as the files on disk say and verified as every safe
// command verifies them (pinRepo): equal for a primary checkout; for a
// linked worktree, an admin folder <common>/worktrees/<name> whose
// commondir and gitdir point back. A .git that is a link, a forged .git
// file or a moved worktree is an error. It runs no git.
func PinnedDirs(dir string) (gitDir, common string, err error) {
	pin, err := pinRepo(context.Background(), dir)
	return pin.gitDir, pin.common, err
}

// pinRepo finds the working tree that holds dir, as git would (the
// nearest folder with a .git entry), and verifies it. A primary checkout's
// .git is a folder, which is both git directories. A linked worktree's
// .git is a file "gitdir: <admin>" where <admin> is <common>/worktrees/<name>,
// <admin>/commondir names <common> and <admin>/gitdir names this .git
// back; when ctx binds a common directory (WithSafeCommon), <common> is
// it. Anything else refuses git_config. A dir in no working tree is a
// plain error.
func pinRepo(ctx context.Context, dir string) (repoPin, error) {
	refuse := func(msg string) (repoPin, error) {
		return repoPin{}, &SafeRefusal{Code: CodeGitConfig, Message: msg}
	}
	top := filepath.Clean(dir)
	var fi os.FileInfo
	for {
		var err error
		if fi, err = os.Lstat(filepath.Join(top, ".git")); err == nil {
			break
		}
		parent := filepath.Dir(top)
		if parent == top {
			return repoPin{}, fmt.Errorf("%s is not in a git working tree", Visible(dir))
		}
		top = parent
	}
	dotGit := filepath.Join(top, ".git")
	var pin repoPin
	switch {
	case fi.Mode()&os.ModeSymlink != 0:
		return refuse("The working tree's .git (" + Visible(dotGit) + ") is a link, so agentflow cannot tell which repository git would read.")
	case fi.IsDir():
		pin = repoPin{gitDir: resolve(dotGit), common: resolve(dotGit), work: resolve(top)}
	case fi.Mode().IsRegular():
		b, err := os.ReadFile(dotGit)
		gd, ok := strings.CutPrefix(strings.TrimSpace(string(b)), "gitdir: ")
		if err != nil || !ok || gd == "" || strings.ContainsAny(gd, "\n\r") {
			return refuse("The worktree's .git file (" + Visible(dotGit) + ") does not name a git directory.")
		}
		if !filepath.IsAbs(gd) {
			gd = filepath.Join(top, gd)
		}
		admin := resolve(gd)
		if filepath.Base(filepath.Dir(admin)) != "worktrees" {
			return refuse("The .git file " + Visible(dotGit) + " names " + Visible(admin) + ", which is not a linked worktree's folder (a submodule or a --separate-git-dir clone has such a file). agentflow supports only a checkout whose .git is a folder, or a linked worktree of one: run it from such a checkout.")
		}
		common := filepath.Dir(filepath.Dir(admin))
		cd, err := os.ReadFile(filepath.Join(admin, "commondir"))
		c := strings.TrimSpace(string(cd))
		if err != nil || c == "" {
			return refuse("The worktree's folder " + Visible(admin) + " has no commondir, so agentflow cannot tell which repository git would read.")
		}
		if !filepath.IsAbs(c) {
			c = filepath.Join(admin, c)
		}
		if resolve(c) != common {
			return refuse("The worktree's commondir (" + Visible(filepath.Join(admin, "commondir")) + ") names " + Visible(resolve(c)) + ", not the repository that holds the worktree (" + Visible(common) + "). Nothing was run.")
		}
		back, err := os.ReadFile(filepath.Join(admin, "gitdir"))
		if err != nil || resolve(adminPath(admin, back)) != resolve(dotGit) {
			return refuse("The repository's record of the worktree (" + Visible(filepath.Join(admin, "gitdir")) + ") does not name " + Visible(dotGit) + ".")
		}
		pin = repoPin{gitDir: admin, common: common, work: resolve(top)}
	default:
		return refuse("The working tree's .git (" + Visible(dotGit) + ") is neither a folder nor a file.")
	}
	if want, ok := ctx.Value(safeCommonKey{}).(string); ok && want != "" && resolve(want) != pin.common {
		return refuse("The worktree belongs to the repository at " + Visible(pin.common) + ", not " + Visible(resolve(want)) + ". Nothing was run.")
	}
	return pin, nil
}

// ---- the configuration listing ----

// cfgEntry is one record of git config --list --show-scope --show-origin -z.
type cfgEntry struct {
	Scope, Origin, Key string // Key as git prints it: section and variable lowercased, subsection as written
	Value              string
	HasValue           bool // false: "key" with no "=", which git reads as boolean true
}

func (c cfgEntry) String() string {
	return c.Scope + " " + strings.TrimPrefix(c.Origin, "file:") + " " + c.Key
}

// split returns the section, subsection and variable of a key. The
// subsection is the text between the first and the last dot; hasSub is
// false for a two-part key such as hook.jobs.
func (c cfgEntry) split() (sec, sub, name string, hasSub bool) {
	first := strings.IndexByte(c.Key, '.')
	last := strings.LastIndexByte(c.Key, '.')
	if first < 0 {
		return c.Key, "", "", false
	}
	if first == last {
		return c.Key[:first], "", c.Key[last+1:], false
	}
	return c.Key[:first], c.Key[first+1 : last], c.Key[last+1:], true
}

// parseListing parses a listing. installFile is the git program's own
// installation configuration file (Apple's git reports it with scope
// "unknown"); an "unknown" entry is accepted only from that file, and is
// then read like a system entry: never local, its filters and hooks
// switched off like any other. Any other unknown scope or origin refuses.
func parseListing(out []byte, installFile ...string) ([]cfgEntry, error) {
	if len(out) == 0 {
		return nil, nil
	}
	if out[len(out)-1] != 0 {
		return nil, errors.New("the listing does not end with NUL")
	}
	parts := strings.Split(string(out[:len(out)-1]), "\x00")
	if len(parts)%3 != 0 {
		return nil, errors.New("the listing does not split into scope, origin and key")
	}
	var es []cfgEntry
	for i := 0; i < len(parts); i += 3 {
		e := cfgEntry{Scope: parts[i], Origin: parts[i+1]}
		switch e.Scope {
		case "system", "global", "local", "worktree", "command":
		case "unknown":
			if !slices.ContainsFunc(installFile, func(f string) bool { return f != "" && e.Origin == "file:"+f }) {
				return nil, fmt.Errorf("unknown scope %q from %s", e.Scope, e.Origin)
			}
		default:
			return nil, fmt.Errorf("unknown scope %q", e.Scope)
		}
		k, v, ok := strings.Cut(parts[i+2], "\n")
		if k == "" || strings.ContainsRune(k, '\r') || !strings.Contains(k, ".") {
			return nil, errors.New("an empty or broken key")
		}
		e.Key, e.Value, e.HasValue = k, v, ok
		es = append(es, e)
	}
	return es, nil
}

// gitBool is git's boolean rule: known says git reads the value as a
// boolean, and v is that boolean.
func gitBool(e cfgEntry) (v, known bool) {
	if !e.HasValue {
		return true, true
	}
	s := strings.ToLower(strings.TrimSpace(e.Value))
	switch s {
	case "true", "yes", "on":
		return true, true
	case "false", "no", "off", "":
		return false, true
	}
	if n, err := strconv.ParseInt(s, 0, 64); err == nil {
		return n != 0, true
	}
	return false, false
}

// definitelyFalse: anything git might read as true, or cannot read, is not.
func definitelyFalse(e cfgEntry) bool {
	v, known := gitBool(e)
	return known && !v
}

// noProgram is the signing program agentflow sets: an absolute path that
// exits non-zero, so PATH lookup never picks another "false".
const noProgram = "/usr/bin/false"

// fixedOverrides is the part of the -c list that does not depend on the
// listing.
func fixedOverrides(hooksDir string) []string {
	cs := []string{
		"core.hooksPath=" + hooksDir,
		"core.fsmonitor=false", "core.untrackedCache=false", "core.splitIndex=false",
		"submodule.recurse=false", "submodule.propagateBranches=false", "status.submoduleSummary=false", "diff.ignoreSubmodules=all",
		"worktree.useRelativePaths=false", "worktree.guessRemote=false", "branch.autoSetupMerge=false", "branch.autoSetupRebase=never",
		"log.showSignature=false", "diff.external=",
		"protocol.allow=never", "gc.auto=0", "maintenance.auto=false",
		// protocol.<name>.allow wins over protocol.allow, so each is set too
		// (lane 9.1 sweep: a local protocol.ext.allow=always ran ext::).
		"protocol.file.allow=never", "protocol.git.allow=never", "protocol.ssh.allow=never",
		"protocol.http.allow=never", "protocol.https.allow=never", "protocol.ext.allow=never",
		// Added by the lane 9.1 sweep (integration amendment).
		"diff.autoRefreshIndex=false", "core.protectHFS=true", "core.protectNTFS=true",
		// Re-review 1: no signing or verifying program, whatever reads one.
		// Re-review 3, finding 1: by absolute path, so no "false" earlier on
		// PATH runs; and log's default format is git's own, never the
		// repository's format.pretty (checkArgs also requires --format).
		"gpg.program=" + noProgram, "gpg.openpgp.program=" + noProgram, "gpg.x509.program=" + noProgram, "gpg.ssh.program=" + noProgram,
		"format.pretty=medium",
		// Re-review 3, finding 2: a local core.checkStat=minimal or
		// core.trustctime=false hid a same-size, same-mtime edit from status;
		// core.ignoreStat=true marks the paths git updates assume-unchanged.
		"core.checkStat=default", "core.trustctime=true", "core.ignoreStat=false",
		// Re-review 5: a commit-graph file is trusted for parents, so a
		// forged one could hide commits from the loss.
		"core.commitGraph=false",
	}
	return cs
}

// analysis is what one listing gives: the -c list and what it stops.
type analysis struct {
	overrides []string
	hooks     []string // configured hook names
	filters   []string
	entries   []cfgEntry
}

func analyze(es []cfgEntry, hooksDir string) (analysis, error) {
	a := analysis{entries: es}
	refuse := func(code, msg string, bad []cfgEntry) error {
		r := &SafeRefusal{Code: code, Message: msg}
		for _, b := range bad {
			r.Keys = append(r.Keys, b.String())
		}
		return r
	}
	var leaked, inc, names, unsafe, partial []cfgEntry
	hooks, filters, protocols, diffs := map[string]bool{}, map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, e := range es {
		sec, sub, name, hasSub := e.split()
		localish := e.Scope == "local" || e.Scope == "worktree"
		switch {
		case e.Scope == "command":
			leaked = append(leaked, e)
		case (sec == "include" || sec == "includeif") && localish:
			inc = append(inc, e)
		case localish && e.Key == "core.worktree":
			unsafe = append(unsafe, e)
		case localish && e.Key == "core.bare" && !definitelyFalse(e):
			unsafe = append(unsafe, e)
		case e.Key == "extensions.refstorage" && strings.ToLower(strings.TrimSpace(e.Value)) != "files":
			unsafe = append(unsafe, e)
		case e.Key == "extensions.partialclone":
			partial = append(partial, e)
		case sec == "remote" && hasSub && name == "promisor" && !definitelyFalse(e):
			partial = append(partial, e)
		}
		if sec == "diff" && hasSub {
			if sub == "" || badName(sub) {
				names = append(names, e)
				continue
			}
			diffs[sub] = true
		}
		if sec == "protocol" && hasSub && name == "allow" {
			if sub == "" || badName(sub) {
				names = append(names, e)
				continue
			}
			protocols[sub] = true
		}
		if (sec == "filter" || sec == "hook") && hasSub {
			if sub == "" || badName(sub) {
				names = append(names, e)
				continue
			}
			if sec == "filter" {
				filters[sub] = true
			} else {
				hooks[sub] = true
			}
		}
	}
	switch {
	case len(leaked) > 0:
		return a, refuse(CodeGitConfig, "git reports command-line configuration that agentflow did not set.", leaked)
	case len(inc) > 0:
		return a, refuse(CodeGitInclude, "The repository's own git configuration includes other files, which can add settings agentflow cannot see in advance.", inc)
	case len(names) > 0:
		return a, refuse(CodeGitConfigName, "The git configuration has a filter, hook or protocol whose name is empty or holds \"=\", a line break or a hidden character, which agentflow cannot switch off or show.", names)
	case len(unsafe) > 0:
		return a, refuse(CodeGitConfigUnsafe, "The repository's git configuration changes which working tree or reference store git uses.", unsafe)
	case len(partial) > 0:
		return a, refuse(CodeGitPartialClone, "The repository is a partial clone, so reading a missing object would fetch over the network.", partial)
	}
	a.overrides = fixedOverrides(hooksDir)
	for _, h := range sortedKeys(hooks) {
		a.hooks = append(a.hooks, h)
		a.overrides = append(a.overrides, "hook."+h+".enabled=false")
	}
	for _, pr := range sortedKeys(protocols) {
		a.overrides = append(a.overrides, "protocol."+pr+".allow=never")
	}
	// Review 7: every diff driver's programs emptied, whatever the flags.
	for _, d := range sortedKeys(diffs) {
		a.overrides = append(a.overrides, "diff."+d+".textconv=", "diff."+d+".command=")
	}
	for _, f := range sortedKeys(filters) {
		a.filters = append(a.filters, f)
		a.overrides = append(a.overrides, "filter."+f+".smudge=", "filter."+f+".clean=", "filter."+f+".process=", "filter."+f+".required=false")
	}
	return a, nil
}

// badName reports a subsection name -c cannot carry, or that would show
// hidden: "=", a line break, or any control or hidden character.
func badName(s string) bool {
	if strings.ContainsAny(s, "=\n\r") || !utf8.ValidString(s) {
		return true
	}
	for _, r := range s {
		if hiddenRune(r) {
			return true
		}
	}
	return false
}

// hiddenRune is a character a person cannot see or that changes what they
// read: control, format, surrogate, private use, line and paragraph
// separators and non-ASCII spaces.
func hiddenRune(r rune) bool {
	return unicode.IsControl(r) || unicode.Is(unicode.Cf, r) || unicode.Is(unicode.Cs, r) || unicode.Is(unicode.Co, r) ||
		unicode.Is(unicode.Zl, r) || unicode.Is(unicode.Zp, r) || (unicode.Is(unicode.Zs, r) && r != ' ')
}

// Visible shows a path, file name or commit subject as it is: every
// hidden character is written as <U+XXXX> and every invalid byte as
// <0xNN>, never deleted, so a person sees exactly what is there (review 3).
func Visible(s string) string {
	var b strings.Builder
	for i := 0; i < len(s); {
		r, n := utf8.DecodeRuneInString(s[i:])
		switch {
		case r == utf8.RuneError && n <= 1:
			fmt.Fprintf(&b, "<0x%02X>", s[i])
		case hiddenRune(r):
			fmt.Fprintf(&b, "<U+%04X>", r)
		default:
			b.WriteRune(r)
		}
		i += max(n, 1)
	}
	return b.String()
}

func visibleAll(list []string) []string {
	out := make([]string, len(list))
	for i, s := range list {
		out[i] = Visible(s)
	}
	return out
}

func sortedKeys(m map[string]bool) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

// ---- running git ----

// runner runs git for one safe command.
type runner struct {
	env   SafeEnv
	extra []string // agentflow's own GIT_INDEX_FILE and object directories
}

func (r runner) environ() []string {
	env := []string{
		"PATH=" + strings.Join(r.env.PATH, string(filepath.ListSeparator)),
		"HOME=" + r.env.Home,
		"GIT_TERMINAL_PROMPT=0", "GIT_NO_LAZY_FETCH=1", "GIT_OPTIONAL_LOCKS=0",
	}
	if r.env.XDGConfigHome != "" {
		env = append(env, "XDG_CONFIG_HOME="+r.env.XDGConfigHome)
	}
	for _, kv := range r.env.Locale {
		k, _, _ := strings.Cut(kv, "=")
		if k == "LANG" || k == "TZ" || strings.HasPrefix(k, "LC_") {
			env = append(env, kv)
		}
	}
	if r.env.NoSystemConfig {
		env = append(env, "GIT_CONFIG_NOSYSTEM=1")
	}
	env = append(env, r.extra...)
	if isWindows() {
		// git for Windows needs SystemRoot to start.
		if v := os.Getenv("SystemRoot"); v != "" {
			env = append(env, "SystemRoot="+v)
		}
	}
	sort.Strings(env)
	return env
}

func (r runner) envNames() []string {
	var names []string
	for _, kv := range r.environ() {
		k, _, _ := strings.Cut(kv, "=")
		names = append(names, k)
	}
	return names
}

// exec runs git with argv (the program excluded) in dir.
func (r runner) exec(ctx context.Context, dir string, argv []string) (string, error) {
	return r.execInput(ctx, dir, argv, "")
}

// execInput is exec with input on git's standard input ("" is the null
// device).
func (r runner) execInput(ctx context.Context, dir string, argv []string, input string) (string, error) {
	timeout := r.env.Timeout
	if timeout <= 0 {
		timeout = DefaultSafeTimeout
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, r.env.Git, argv...)
	cmd.Dir = dir
	cmd.Env = r.environ() // never nil: nothing of the parent passes
	cmd.Stdin = nil       // the null device
	if input != "" {
		cmd.Stdin = strings.NewReader(input)
	}
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	setProcessGroup(cmd)
	cmd.WaitDelay = 2 * time.Second
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return stdout.String(), fmt.Errorf("git %s: %w", firstWord(argv), ctx.Err())
		}
		msg := strings.TrimSpace(stderr.String())
		if len(msg) > 2000 {
			msg = msg[:2000]
		}
		return stdout.String(), fmt.Errorf("git %s: %w: %s", firstWord(argv), err, msg)
	}
	return stdout.String(), nil
}

func firstWord(argv []string) string {
	for i := 0; i < len(argv); i++ {
		if argv[i] == "-c" {
			i++
			continue
		}
		if !strings.HasPrefix(argv[i], "-") {
			return argv[i]
		}
	}
	return ""
}

// listing reads dir's effective configuration with the fixed environment.
func (r runner) listing(ctx context.Context, dir string) ([]cfgEntry, error) {
	out, err := r.exec(ctx, dir, []string{"--no-pager", "--no-replace-objects", "config", "--list", "--show-scope", "--show-origin", "-z"})
	if err != nil {
		return nil, &SafeRefusal{Code: CodeGitConfig, Message: "agentflow cannot list the repository's git configuration: " + err.Error()}
	}
	var install []string
	if bytes.HasPrefix([]byte(out), []byte("unknown\x00")) || strings.Contains(out, "\x00unknown\x00") {
		install = r.installFiles(ctx, dir)
	}
	es, perr := parseListing([]byte(out), install...)
	if perr != nil {
		return nil, &SafeRefusal{Code: CodeGitConfig, Message: "agentflow cannot read the repository's git configuration: " + perr.Error()}
	}
	return es, nil
}

// installFiles are the git program's own installation configuration
// file, from the same git: <prefix>/share/git-core/gitconfig, where
// --exec-path is <prefix>/libexec/git-core. Apple's git lists it with
// scope "unknown". Both the path as given and resolved are returned.
func (r runner) installFiles(ctx context.Context, dir string) []string {
	out, err := r.exec(ctx, dir, []string{"--exec-path"})
	execPath := strings.TrimSpace(out)
	if err != nil || !filepath.IsAbs(execPath) || filepath.Base(execPath) != "git-core" || filepath.Base(filepath.Dir(execPath)) != "libexec" {
		return nil
	}
	f := filepath.Join(filepath.Dir(filepath.Dir(execPath)), "share", "git-core", "gitconfig")
	return []string{f, resolve(f)}
}

// prepared is one directory's refusals checked and -c list computed.
type prepared struct {
	runner
	pin  repoPin
	a    analysis
	head []string // --no-pager --no-replace-objects and every -c
}

func prepare(ctx context.Context, dir string, extra ...string) (prepared, error) {
	return prepareWith(ctx, dir, false, extra...)
}

// prepareAdd is prepare for git worktree add, which checks out the new
// worktree with that worktree's own configuration: every global and
// system includeIf file counts as included (phase 11 P9.15).
func prepareAdd(ctx context.Context, dir string) (prepared, error) {
	return prepareWith(ctx, dir, true)
}

func prepareWith(ctx context.Context, dir string, conditional bool, extra ...string) (prepared, error) {
	env, err := safeEnv(ctx)
	if err != nil {
		return prepared{}, err
	}
	pin, err := pinRepo(ctx, dir)
	if err != nil {
		return prepared{}, err
	}
	// No grafts: an info/grafts file could give a commit other parents and
	// hide history from the loss (re-review 5).
	r := runner{env: env, extra: append(append(slices.Clone(extra), pin.env()...), "GIT_GRAFT_FILE="+os.DevNull)}
	es, err := r.listing(ctx, dir)
	if err != nil {
		return prepared{}, err
	}
	if conditional {
		more, err := r.conditionalIncludes(ctx, dir, es)
		if err != nil {
			return prepared{}, err
		}
		es = append(es, more...)
	}
	a, err := analyze(es, env.HooksDir)
	if err != nil {
		return prepared{}, err
	}
	head := []string{"--no-pager", "--no-replace-objects"}
	for _, c := range a.overrides {
		head = append(head, "-c", c)
	}
	return prepared{runner: r, pin: pin, a: a, head: head}, nil
}

func (p prepared) run(ctx context.Context, dir string, args ...string) (string, error) {
	return p.exec(ctx, dir, append(slices.Clone(p.head), args...))
}

// ---- SafeGit ----

// safeCommands are SafeGit's fixed set, each with the flags it always
// gets, placed right after the command.
var safeCommands = map[string][]string{
	"status":       {"--ignore-submodules=all"},
	"diff":         {"--no-ext-diff", "--no-textconv", "--ignore-submodules=all"},
	"rev-list":     nil,
	"log":          {"--no-show-signature", "--no-ext-diff", "--no-textconv"},
	"cat-file":     nil,
	"ls-tree":      nil,
	"ls-files":     nil,
	"rev-parse":    nil,
	"for-each-ref": nil,
}

// allowedFlags are the only flags SafeGit passes, per command, exactly as
// written: git accepts abbreviated long options, so a denylist can be
// passed (review 7: cat-file --textc ran a textconv). A flag ending in "="
// takes any value after it. Arguments that do not start with "-" are
// revisions and paths; everything after "--" is a path.
var allowedFlags = map[string][]string{
	"status":       {"--porcelain=v1", "-z", "--untracked-files=all", "--untracked-files=normal", "--untracked-files=no", "--ignore-submodules=all", "--ignored=traditional"},
	"diff":         {"--stat", "--name-only", "--name-status", "--numstat", "-z", "--cached", "--no-color", "--no-renames", "--ignore-submodules=all"},
	"rev-list":     {"--count", "-1", "--not", "--exclude=", "--branches", "--remotes", "--stdin"},
	"log":          {"-z", "-1", "-p", "--not", "--exclude=", "--branches", "--remotes", "--stdin"},
	"cat-file":     {"-t", "-e", "-p", "--batch-check"},
	"ls-tree":      {"-r", "-z", "--name-only"},
	"ls-files":     {"-s", "-v", "-z"},
	"rev-parse":    {"--path-format=absolute", "--git-common-dir", "--git-dir", "--show-toplevel", "--verify", "--quiet", "--abbrev-ref"},
	"for-each-ref": nil,
}

// allowedFormats are the only --format values SafeGit passes, matched
// exactly: agentflow's own. No other format can name a signature, a
// trailer or anything else that runs a program (re-review 1:
// %(*signature) ran gpg.program).
var allowedFormats = map[string][]string{
	"log":          {"%h %s", "%h", "%cI", "%B"},
	"for-each-ref": {"%(refname)", "%(refname) %(subject)", "%(objectname) %(refname)"},
}

func checkArgs(args []string) error {
	bad := func(why string) error {
		return &SafeRefusal{Code: CodeGitArgs, Message: "agentflow does not run that git command: " + why + "."}
	}
	if len(args) == 0 {
		return bad("no command")
	}
	allowed, ok := allowedFlags[args[0]]
	if !ok {
		return bad("git " + args[0] + " is not in the fixed set")
	}
	formats := 0
	for _, a := range args[1:] {
		if a == "--" {
			break
		}
		if !strings.HasPrefix(a, "-") {
			continue // a revision, a path or cat-file's type
		}
		if v, ok := strings.CutPrefix(a, "--format="); ok {
			if !slices.Contains(allowedFormats[args[0]], v) {
				return bad("the format " + Visible(v))
			}
			formats++
			continue
		}
		okFlag := false
		for _, f := range allowed {
			if a == f || strings.HasSuffix(f, "=") && strings.HasPrefix(a, f) {
				okFlag = true
				break
			}
		}
		if !okFlag {
			return bad("the flag " + Visible(a))
		}
	}
	// Without its own --format, log uses the repository's format.pretty,
	// whose %G? runs the signature program (re-review 3, finding 1).
	if args[0] == "log" && formats != 1 {
		return bad("git log needs exactly one of agentflow's formats")
	}
	return nil
}

// SafeGit runs one git command of the fixed set in "the commands" below
// (status, diff, rev-list, log, cat-file, ls-tree, ls-files, rev-parse,
// for-each-ref) in dir, with the refusals, environment and -c list
// computed again from dir's configuration as it is now. The private-index
// add and diff of a compare is SafeDiff.
func SafeGit(ctx context.Context, dir string, args ...string) (string, error) {
	return safeGitInput(ctx, dir, "", args...)
}

// safeGitInput is SafeGit with input on git's standard input: the
// revisions of log or rev-list --stdin, the names of cat-file
// --batch-check. A list of any length fits, where a command line does not
// (Windows allows 32,767 characters).
func safeGitInput(ctx context.Context, dir, input string, args ...string) (string, error) {
	if err := checkArgs(args); err != nil {
		return "", err
	}
	p, err := prepare(ctx, dir)
	if err != nil {
		return "", err
	}
	full := append([]string{args[0]}, safeCommands[args[0]]...)
	full = append(full, args[1:]...)
	return p.execInput(ctx, dir, append(slices.Clone(p.head), full...), input)
}

// ---- SafeDiff ----

// SafeDiffResult is a worktree's changes against a base.
type SafeDiffResult struct {
	Diff     string   `json:"diff"`     // diff --cached --no-ext-diff --no-textconv against the base
	Files    []string `json:"files"`    // changed paths
	Gitlinks []string `json:"gitlinks"` // submodule paths left out
	Nested   []string `json:"nested"`   // untracked folders holding .git: "nested repository, not diffed"
}

// SafeDiff is the compare diff as lane 9.3 uses it (integration
// amendment): SafeDiffDetail's patch and changed paths.
func SafeDiff(ctx context.Context, dir, base string, exclude []string) (patch string, names []string, err error) {
	res, err := SafeDiffDetail(ctx, dir, base, exclude)
	return res.Diff, res.Files, err
}

// SafeDiffDetail reads dir's changes against base, untracked files included, on
// a private index with private objects in SafeEnv.Scratch: the worktree's
// own index and the repository's object store are not written. Every
// gitlink, every untracked nested repository and every path in exclude is
// left out of the add, so
// no submodule's filter runs (evidence case 5). Each step lists the
// configuration again.
func SafeDiffDetail(ctx context.Context, dir, base string, exclude []string) (SafeDiffResult, error) {
	var res SafeDiffResult
	env, err := safeEnv(ctx)
	if err != nil {
		return res, err
	}
	if !shaRe.MatchString(base) {
		return res, &SafeRefusal{Code: CodeGitArgs, Message: "agentflow needs a full commit SHA as the base of a diff."}
	}
	tmp, err := scratchDir(env, "diff-")
	if err != nil {
		return res, err
	}
	defer func() { _ = os.RemoveAll(tmp) }()
	pin, err := pinRepo(ctx, dir)
	if err != nil {
		return res, err
	}
	common := pin.common
	priv := filepath.Join(tmp, "objects")
	if err := os.MkdirAll(priv, 0o700); err != nil {
		return res, err
	}
	extra := []string{
		"GIT_INDEX_FILE=" + filepath.Join(tmp, "index"),
		"GIT_OBJECT_DIRECTORY=" + priv,
		"GIT_ALTERNATE_OBJECT_DIRECTORIES=" + filepath.Join(common, "objects"),
	}
	step := func(args ...string) (string, error) {
		p, err := prepare(ctx, dir, extra...)
		if err != nil {
			return "", err
		}
		return p.run(ctx, dir, args...)
	}
	links := map[string]bool{}
	out, err := SafeGit(ctx, dir, "ls-files", "-s", "-z")
	if err != nil {
		return res, err
	}
	addLinks(links, out)
	if out, err = SafeGit(ctx, dir, "ls-tree", "-r", "-z", base); err != nil {
		return res, err
	}
	addLinks(links, out)
	if out, err = SafeGit(ctx, dir, "status", "--porcelain=v1", "-z", "--untracked-files=normal"); err != nil {
		return res, err
	}
	nested := map[string]bool{}
	for _, e := range parseStatus(out) {
		if e.xy == "??" && strings.HasSuffix(e.name, "/") {
			p := strings.TrimSuffix(e.name, "/")
			if _, err := os.Lstat(filepath.Join(dir, filepath.FromSlash(p), ".git")); err == nil {
				nested[p] = true
			}
		}
	}
	res.Gitlinks, res.Nested = sortedKeys(links), sortedKeys(nested)
	if _, err := step("read-tree", base); err != nil {
		return res, err
	}
	add := []string{"add", "-A", "--", "."}
	for _, l := range append(append(slices.Clone(res.Gitlinks), res.Nested...), exclude...) {
		add = append(add, ":(exclude,literal)"+l)
	}
	if _, err := step(add...); err != nil {
		return res, err
	}
	diff := []string{"diff", "--cached", "--no-ext-diff", "--no-textconv", "--ignore-submodules=all", "--no-color", "--no-renames"}
	if res.Diff, err = step(append(slices.Clone(diff), base)...); err != nil {
		return res, err
	}
	names, err := step(append(slices.Clone(diff), "--name-only", "-z", base)...)
	if err != nil {
		return res, err
	}
	res.Files = []string{}
	for _, n := range strings.Split(names, "\x00") {
		if n != "" {
			res.Files = append(res.Files, n)
		}
	}
	return res, nil
}

// addLinks adds the 160000 entries of ls-files -s -z or ls-tree -r -z.
func addLinks(m map[string]bool, out string) {
	for _, rec := range strings.Split(out, "\x00") {
		meta, path, ok := strings.Cut(rec, "\t")
		if ok && strings.HasPrefix(meta, "160000 ") {
			m[path] = true
		}
	}
}

// ---- add ----

var (
	shaRe    = regexp.MustCompile(`^(?:[0-9a-f]{40}|[0-9a-f]{64})$`)
	branchRe = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9_.-]*(?:/[A-Za-z0-9_][A-Za-z0-9_.-]*)*$`)
)

func validBranch(b string) bool {
	return branchRe.MatchString(b) && !strings.Contains(b, "..") && !strings.HasSuffix(b, ".lock") &&
		!strings.HasSuffix(b, ".") && !strings.Contains(b, "/.")
}

// primary checks that checkout is a primary checkout: its .git is a folder
// that is the common git directory, and its top level is checkout. It
// returns the resolved checkout and common directory.
func primary(ctx context.Context, p prepared, checkout string) (string, string, error) {
	refuse := func(msg string) error { return &SafeRefusal{Code: CodeGitConfig, Message: msg} }
	if !filepath.IsAbs(checkout) {
		return "", "", refuse("The checkout path is not absolute.")
	}
	fi, err := os.Lstat(filepath.Join(checkout, ".git"))
	if err != nil || !fi.IsDir() {
		return "", "", refuse("The checkout " + checkout + " is not a primary checkout: its .git is not a folder.")
	}
	out, err := p.run(ctx, checkout, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-dir", "--git-common-dir")
	if err != nil {
		return "", "", refuse("git cannot read the checkout " + checkout + ".")
	}
	lines := strings.Split(strings.TrimSpace(out), "\n")
	if len(lines) != 3 {
		return "", "", refuse("git gave an unexpected answer for the checkout " + checkout + ".")
	}
	top, gitDir, common := resolve(lines[0]), resolve(lines[1]), resolve(lines[2])
	if top != resolve(checkout) || gitDir != common || common != resolve(filepath.Join(checkout, ".git")) {
		return "", "", refuse("The checkout " + checkout + " is not a primary checkout.")
	}
	return top, common, nil
}

func resolve(p string) string {
	if r, err := filepath.EvalSymlinks(p); err == nil {
		return r
	}
	return filepath.Clean(p)
}

// insideRepository reports whether path or its nearest existing parent is
// inside a git working tree or a git directory.
func insideRepository(path string) bool {
	d := filepath.Clean(path)
	for {
		if _, err := os.Lstat(d); err == nil {
			break
		}
		parent := filepath.Dir(d)
		if parent == d {
			return false
		}
		d = parent
	}
	d = resolve(d)
	for {
		if filepath.Base(d) == ".git" || isGitDir(d) {
			return true
		}
		if _, err := os.Lstat(filepath.Join(d, ".git")); err == nil {
			return true
		}
		parent := filepath.Dir(d)
		if parent == d {
			return false
		}
		d = parent
	}
}

// isGitDir reports whether d holds a git directory's files: HEAD with
// objects and refs (a repository's own), or HEAD with commondir (a linked
// worktree's admin folder, which git reads as a git directory too).
func isGitDir(d string) bool {
	has := func(n string) bool {
		_, err := os.Lstat(filepath.Join(d, n))
		return err == nil
	}
	return has("HEAD") && (has("objects") && has("refs") || has("commondir"))
}

// tilde shortens p under home to "~/...".
func tilde(p, home string) string {
	for _, h := range []string{home, resolve(home)} {
		if h == "" {
			continue
		}
		if rel, err := filepath.Rel(h, p); err == nil && rel != "." && !strings.HasPrefix(rel, "..") && !filepath.IsAbs(rel) {
			return "~/" + filepath.ToSlash(rel)
		}
	}
	return p
}

// hookFiles lists the hook programs present that will not run: the files
// in <common>/hooks that are not samples, and every configured hook name.
// A configured core.hooksPath is shown as its path only, never its
// contents: it may name any folder (review 8). Names are shown Visible.
func hookFiles(a analysis, common, home string) []string {
	out := []string{}
	for _, e := range a.entries {
		if e.Key == "core.hookspath" && e.HasValue && e.Value != "" {
			out = append(out, "core.hooksPath "+Visible(tilde(e.Value, home))+" (its hooks do not run; not listed)")
		}
	}
	dir := filepath.Join(common, "hooks")
	ents, _ := os.ReadDir(dir)
	for _, e := range ents {
		if e.IsDir() || strings.HasSuffix(e.Name(), ".sample") {
			continue
		}
		out = append(out, "file "+Visible(tilde(filepath.Join(dir, e.Name()), home)))
	}
	for _, h := range a.hooks {
		out = append(out, "config "+Visible(h))
	}
	return out
}

// noLinks refuses when any folder git writes for a worktree or branch,
// from the common directory down, is a symbolic link: worktrees, refs,
// refs/heads and the branch's parent folders, logs, logs/refs,
// logs/refs/heads and theirs, and packed-refs (review 4). A component
// that does not exist yet is created by git as a folder.
func noLinks(common, branch string) error {
	parts := strings.Split(branch, "/")
	var check []string
	check = append(check, "worktrees", "packed-refs")
	for _, base := range [][]string{{"refs", "heads"}, {"logs", "refs", "heads"}} {
		for i := 1; i <= len(base); i++ {
			check = append(check, filepath.Join(base[:i]...))
		}
		for i := 1; i < len(parts); i++ {
			check = append(check, filepath.Join(append(slices.Clone(base), parts[:i]...)...))
		}
		check = append(check, filepath.Join(append(slices.Clone(base), parts...)...))
	}
	for _, rel := range check {
		fi, err := os.Lstat(filepath.Join(common, rel))
		if err == nil && fi.Mode()&os.ModeSymlink != 0 {
			return &SafeRefusal{Code: CodeGitConfigUnsafe, Message: "The repository's " + filepath.ToSlash(rel) + " is a symbolic link, so git would write outside the repository."}
		}
	}
	return nil
}

// realPathNote shows where a new path really lands when one of its
// existing parents is a symbolic link (review 5).
func realPathNote(path, home string) string {
	d := path
	for {
		if _, err := os.Lstat(d); err == nil {
			break
		}
		parent := filepath.Dir(d)
		if parent == d {
			return ""
		}
		d = parent
	}
	real := resolve(d)
	if real == d {
		return ""
	}
	rel, _ := filepath.Rel(d, path)
	return "The worktree really lands at " + Visible(tilde(filepath.Join(real, rel), home)) + ": a parent folder is a link."
}

func filterNotes(a analysis) []string {
	notes := []string{}
	if slices.Contains(a.filters, "lfs") {
		notes = append(notes, "Git LFS files are checked out as pointers.")
	}
	if len(a.filters) > 0 {
		notes = append(notes, "Files with a filter attribute are checked out as stored, without the filter.")
	}
	return notes
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

// PlanSafeAdd works out the command that adds a's worktree and branch, and
// what it writes, without running or writing anything.
func PlanSafeAdd(ctx context.Context, a SafeAdd) (SafePlan, error) {
	if !filepath.IsAbs(a.Path) || filepath.Clean(a.Path) != a.Path {
		return SafePlan{}, &SafeRefusal{Code: CodePathInRepository, Message: "The new worktree's path is not a clean absolute path."}
	}
	if !validBranch(a.Branch) {
		return SafePlan{}, &SafeRefusal{Code: CodeGitArgs, Message: "The new branch name " + a.Branch + " is not one agentflow creates."}
	}
	if !shaRe.MatchString(a.Start) {
		return SafePlan{}, &SafeRefusal{Code: CodeGitArgs, Message: "The start must be a full commit SHA."}
	}
	p, err := prepareAdd(ctx, a.Checkout)
	if err != nil {
		return SafePlan{}, err
	}
	top, common, err := primary(ctx, p, a.Checkout)
	if err != nil {
		return SafePlan{}, err
	}
	if _, err := os.Lstat(a.Path); err == nil {
		return SafePlan{}, &SafeRefusal{Code: CodeWorktreeExists, Message: "The path " + a.Path + " already exists."}
	}
	if insideRepository(a.Path) {
		return SafePlan{}, &SafeRefusal{Code: CodePathInRepository, Message: "The path " + a.Path + " is inside a git working tree or git directory."}
	}
	admin := filepath.Join(common, "worktrees", filepath.Base(a.Path))
	if _, err := os.Lstat(admin); err == nil {
		return SafePlan{}, &SafeRefusal{Code: CodeWorktreeExists, Message: "The repository already has a worktree named " + filepath.Base(a.Path) + "."}
	}
	if _, err := p.run(ctx, top, "rev-parse", "--verify", "--quiet", "refs/heads/"+a.Branch); err == nil {
		return SafePlan{}, &SafeRefusal{Code: CodeBranchExists, Message: "The branch " + a.Branch + " already exists."}
	}
	if typ, err := p.run(ctx, top, "cat-file", "-t", a.Start); err != nil || strings.TrimSpace(typ) != "commit" {
		return SafePlan{}, &SafeRefusal{Code: CodeGitArgs, Message: "The start " + a.Start + " is not a commit of the repository."}
	}
	if err := noLinks(common, a.Branch); err != nil {
		return SafePlan{}, err
	}
	home := p.env.Home
	exe := tilde(p.env.Git, home)
	notes := filterNotes(p.a)
	if n := realPathNote(a.Path, home); n != "" {
		notes = append(notes, n)
	}
	return SafePlan{
		Git:      exe,
		Argv:     append(append([]string{exe}, p.head...), "worktree", "add", "-b", a.Branch, a.Path, a.Start),
		EnvNames: p.envNames(),
		Hooks:    hookFiles(p.a, common, home),
		Filters:  visibleAll(nonNil(p.a.filters)),
		Writes: visibleAll([]string{
			tilde(a.Path, home) + " (the new worktree; missing parent folders are created 0700)",
			tilde(admin, home) + "/ (the worktree's admin folder)",
			tilde(filepath.Join(common, "refs", "heads", filepath.FromSlash(a.Branch)), home) + " (the new branch)",
			tilde(filepath.Join(common, "logs", "refs", "heads", filepath.FromSlash(a.Branch)), home) + " (its reflog)",
		}),
		Notes: notes,
	}, nil
}

// ApplySafeAdd plans a again, refuses changed when the plan differs from p,
// and runs it.
func ApplySafeAdd(ctx context.Context, a SafeAdd, p SafePlan) error {
	fresh, err := PlanSafeAdd(ctx, a)
	if err != nil {
		return err
	}
	if !samePlan(fresh, p) {
		return &SafeRefusal{Code: CodeChanged, Message: "What creating the worktree would run or write changed since it was confirmed."}
	}
	if err := os.MkdirAll(filepath.Dir(a.Path), 0o700); err != nil {
		return fmt.Errorf("create the worktree's parent folder: %w", err)
	}
	pr, err := prepareAdd(ctx, a.Checkout)
	if err != nil {
		return err
	}
	argv := append(slices.Clone(pr.head), "worktree", "add", "-b", a.Branch, a.Path, a.Start)
	if !slices.Equal(argv, p.Argv[1:]) {
		return &SafeRefusal{Code: CodeChanged, Message: "The git command line changed since it was confirmed."}
	}
	_, err = pr.exec(ctx, a.Checkout, argv)
	return err
}

func samePlan(a, b SafePlan) bool {
	return a.Git == b.Git && slices.Equal(a.Argv, b.Argv) && slices.Equal(a.EnvNames, b.EnvNames) &&
		slices.Equal(a.Hooks, b.Hooks) && slices.Equal(a.Filters, b.Filters) && slices.Equal(a.Writes, b.Writes) &&
		slices.Equal(a.Notes, b.Notes) && slices.Equal(a.Then, b.Then) && a.Tip == b.Tip && reflect.DeepEqual(a.Loss, b.Loss) && a.LossSHA256 == b.LossSHA256
}

// ---- remove ----

// MaxLossEntries caps each list of a Loss.
const MaxLossEntries = 50

// linkedWorktree checks, from its files alone, that path is a linked
// worktree of common on branch, and returns its admin folder.
func linkedWorktree(path, common, branch string) (string, error) {
	changed := func(why string) error {
		return &SafeRefusal{Code: CodeChanged, Message: "The path " + path + " is no longer the worktree agentflow created: " + why + "."}
	}
	fi, err := os.Lstat(path)
	if err != nil || !fi.IsDir() {
		return "", changed("it is missing or not a folder")
	}
	b, err := os.ReadFile(filepath.Join(path, ".git"))
	if err != nil {
		return "", changed("its .git file cannot be read")
	}
	gd, ok := strings.CutPrefix(strings.TrimSpace(string(b)), "gitdir: ")
	if !ok {
		return "", changed("its .git is not a link to the repository")
	}
	if !filepath.IsAbs(gd) {
		gd = filepath.Join(path, gd)
	}
	admin := resolve(gd)
	if filepath.Dir(admin) != filepath.Join(common, "worktrees") {
		return "", changed("it belongs to another repository")
	}
	back, err := os.ReadFile(filepath.Join(admin, "gitdir"))
	if err != nil || resolve(adminPath(admin, back)) != resolve(filepath.Join(path, ".git")) {
		return "", changed("the repository does not list it")
	}
	head, err := os.ReadFile(filepath.Join(admin, "HEAD"))
	if err != nil || strings.TrimSpace(string(head)) != "ref: refs/heads/"+branch {
		return "", changed("it is not on the branch " + branch)
	}
	return admin, nil
}

// PlanSafeRemove works out the commands that remove the worktree at path
// and its branch, and what removing them loses.
func PlanSafeRemove(ctx context.Context, checkout, path, branch string) (SafePlan, Loss, error) {
	loss := Loss{Changed: []string{}, Untracked: []string{}, Ignored: []string{}, Commits: []string{}}
	if !validBranch(branch) || !filepath.IsAbs(path) {
		return SafePlan{}, loss, &SafeRefusal{Code: CodeGitArgs, Message: "The worktree path or branch is not one agentflow removes."}
	}
	p, err := prepare(ctx, checkout)
	if err != nil {
		return SafePlan{}, loss, err
	}
	top, common, err := primary(ctx, p, checkout)
	if err != nil {
		return SafePlan{}, loss, err
	}
	admin, err := linkedWorktree(path, common, branch)
	if err != nil {
		return SafePlan{}, loss, err
	}
	if err := noLinks(common, branch); err != nil {
		return SafePlan{}, loss, err
	}
	// Every command in the worktree reads this repository and this admin
	// folder, whatever its .git, gitdir or commondir say (re-review 5,
	// finding 1: a commondir naming another repository hid a commit).
	ctx = WithSafeCommon(ctx, common)
	pin, err := pinRepo(ctx, path)
	if err != nil {
		return SafePlan{}, loss, err
	}
	if pin.gitDir != resolve(admin) {
		return SafePlan{}, loss, &SafeRefusal{Code: CodeChanged, Message: "The worktree's .git names " + Visible(pin.gitDir) + ", not its folder " + Visible(admin) + "."}
	}
	// A repository inside the worktree loses its commits and files with
	// it, and git status shows it at most as one folder (re-review 3,
	// finding 3).
	if err := noNestedRepository(path); err != nil {
		return SafePlan{}, loss, err
	}
	tip, err := p.run(ctx, top, "rev-parse", "--verify", "--quiet", "refs/heads/"+branch+"^{commit}")
	if tip = strings.TrimSpace(tip); err != nil || !shaRe.MatchString(tip) {
		return SafePlan{}, loss, &SafeRefusal{Code: CodeChanged, Message: "The branch " + branch + " does not point at a commit."}
	}
	// The worktree's own view, its worktree-scope configuration included;
	// ignored files too, since removing the worktree deletes them (review 2).
	st, err := SafeGit(ctx, path, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored=traditional")
	if err != nil {
		return SafePlan{}, loss, err
	}
	for _, e := range parseStatus(st) {
		switch e.xy {
		case "??":
			loss.Untracked = capAppend(loss.Untracked, Visible(e.name), &loss.More)
		case "!!":
			loss.Ignored = capAppend(loss.Ignored, Visible(e.name), &loss.More)
		default:
			loss.Changed = capAppend(loss.Changed, Visible(e.name), &loss.More)
			if e.orig != "" {
				loss.Changed = capAppend(loss.Changed, Visible(e.orig), &loss.More)
			}
		}
	}
	// Edits status never shows: assume-unchanged and skip-worktree paths,
	// and an index whose stat data or object name says an edited file is
	// clean (re-review 3, finding 2; re-review 4).
	fresh, hidden, err := hiddenEdits(ctx, path, tip, st)
	if err != nil {
		return SafePlan{}, loss, err
	}
	for _, h := range hidden {
		loss.Changed = capAppend(loss.Changed, Visible(h.name)+" (hidden from git status: "+h.kind+")", &loss.More)
	}
	// Commits only the worktree's HEAD or its own refs hold go with its
	// admin folder (re-review 3, finding 4). Their commits are read in the
	// worktree, where HEAD and refs/worktree/* are its own; the log runs in
	// the primary checkout, where the real branch is (re-review 5).
	refs, err := SafeGit(ctx, path, "for-each-ref", "--format=%(objectname) %(refname)", "refs/worktree/", "refs/bisect/", "refs/rewritten/")
	if err != nil {
		return SafePlan{}, loss, err
	}
	head, err := SafeGit(ctx, path, "rev-parse", "--verify", "--quiet", "HEAD^{commit}")
	if head = strings.TrimSpace(head); err != nil || !shaRe.MatchString(head) {
		return SafePlan{}, loss, &SafeRefusal{Code: CodeChanged, Message: "The worktree's HEAD does not point at a commit."}
	}
	refs = "HEAD " + head + "\n" + refs
	pos := []string{"refs/heads/" + branch, head}
	for _, r := range strings.Split(refs, "\n") {
		if r = strings.TrimSpace(r); r == "" || strings.HasPrefix(r, "HEAD ") {
			continue
		}
		sha, name, _ := strings.Cut(r, " ")
		if !shaRe.MatchString(sha) || !strings.HasPrefix(name, "refs/") {
			return SafePlan{}, loss, &SafeRefusal{Code: CodeGitArgs, Message: "The worktree has a reference agentflow cannot read: " + Visible(r) + "."}
		}
		pos = append(pos, sha)
	}
	// Commits only the worktree's reflogs and pseudorefs, or the branch's
	// reflog, still name go with them too (phase 11 P9.16, decision D14).
	history, err := worktreeHistory(pin.gitDir, common, branch)
	if err != nil {
		return SafePlan{}, loss, err
	}
	// A reflog or pseudoref may name an object the repository no longer
	// has, which git log refuses: nothing is lost with it. One cat-file
	// keeps the commits and tags; a tree or blob (AUTO_MERGE) holds no
	// commit.
	if history, err = commitsOf(ctx, top, history); err != nil {
		return SafePlan{}, loss, err
	}
	pos = append(pos, history...)
	// The revisions go on standard input, before --not, so any number fits.
	neg := []string{"--not", "--exclude=" + branch, "--branches", "--remotes", "--"}
	log, err := safeGitInput(ctx, top, strings.Join(pos, "\n")+"\n", append([]string{"log", "-z", "--format=%h %s", "--stdin"}, neg...)...)
	if err != nil {
		return SafePlan{}, loss, err
	}
	// A shallow file stops the walk at the commits it lists, so one that
	// names a commit only this worktree holds would hide the ones below it.
	if err := noShallowLoss(ctx, top, pin, pos, neg); err != nil {
		return SafePlan{}, loss, err
	}
	for _, c := range strings.Split(log, "\x00") {
		if c = strings.TrimSpace(c); c != "" {
			loss.Commits = capAppend(loss.Commits, Visible(c), &loss.More)
		}
	}
	home := p.env.Home
	exe := tilde(p.env.Git, home)
	plan := SafePlan{
		Git:      exe,
		Argv:     append(append([]string{exe}, p.head...), "worktree", "remove", "--force", path),
		Then:     append(append([]string{exe}, p.head...), "update-ref", "-d", "refs/heads/"+branch, tip),
		EnvNames: p.envNames(),
		Hooks:    hookFiles(p.a, common, home),
		Filters:  visibleAll(nonNil(p.a.filters)),
		Tip:      tip,
		Writes: []string{
			tilde(path, home) + " (removed, with every change and untracked file in it)",
			tilde(admin, home) + "/ (removed)",
			tilde(filepath.Join(common, "refs", "heads", filepath.FromSlash(branch)), home) + " (deleted)",
			tilde(filepath.Join(common, "logs", "refs", "heads", filepath.FromSlash(branch)), home) + " (deleted)",
		},
		Notes: []string{fmt.Sprintf("loses %d changed, %d untracked and %d ignored paths and %d commits, and %d more; the branch is deleted only at %s",
			len(loss.Changed), len(loss.Untracked), len(loss.Ignored), len(loss.Commits), loss.More, tip)},
	}
	if packed, err := os.ReadFile(filepath.Join(common, "packed-refs")); err == nil && bytes.Contains(packed, []byte(" refs/heads/"+branch+"\n")) {
		plan.Writes = append(plan.Writes, tilde(filepath.Join(common, "packed-refs"), home)+" (rewritten without the branch)")
	}
	plan.Writes = visibleAll(plan.Writes)
	// Every entry, past the cap too: the raw status and log outputs.
	h := sha256.New()
	hist := strings.Join(history, "\n")
	fmt.Fprintf(h, "status %d\x00%s\x00fresh %d\x00%s\x00refs %d\x00%s\x00history %d\x00%s\x00log %d\x00%s",
		len(st), st, len(fresh), fresh, len(refs), refs, len(hist), hist, len(log), log)
	plan.LossSHA256 = hex.EncodeToString(h.Sum(nil))
	shown := loss
	plan.Loss = &shown
	return plan, loss, nil
}

// noNestedRepository refuses when anything below root, other than the
// worktree's own root .git file, is named .git: compared as git does on
// case-insensitive, HFS+ and NTFS file systems, and without following links.
// A folder that is itself a git directory (isGitDir: a bare repository, or
// a worktree's admin folder) refuses too (phase 11 P9.18).
func noNestedRepository(root string) error {
	own := filepath.Join(root, ".git")
	found, bare := "", false
	err := filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if p == own && d.IsDir() {
			return filepath.SkipDir
		}
		if p == root || p == own {
			return nil
		}
		if isDotGit(d.Name()) {
			found = p
			return filepath.SkipAll
		}
		if d.IsDir() && isGitDir(p) {
			found, bare = p, true
			return filepath.SkipAll
		}
		return nil
	})
	if err != nil {
		return &SafeRefusal{Code: CodeNestedRepository, Message: "agentflow could not check the worktree for a repository inside it: " + Visible(err.Error()) + "."}
	}
	if found == "" {
		return nil
	}
	const fix = ", whose commits and files removing the worktree would delete without listing them. Move it out of the worktree, or remove the worktree yourself."
	if bare {
		rel, _ := filepath.Rel(root, found)
		return &SafeRefusal{Code: CodeNestedRepository, Message: "The worktree holds another git repository at " + Visible(filepath.ToSlash(rel)) + " (a git directory)" + fix}
	}
	rel, _ := filepath.Rel(root, filepath.Dir(found))
	return &SafeRefusal{Code: CodeNestedRepository, Message: "The worktree holds another git repository at " + Visible(filepath.ToSlash(rel)) +
		" (" + Visible(filepath.Base(found)) + ")" + fix}
}

// isDotGit is git's own test for a name that means .git: any case, with the
// code points HFS+ ignores, or the NTFS short name git~1.
func isDotGit(name string) bool {
	n := strings.Map(func(r rune) rune {
		switch {
		case r >= 0x200c && r <= 0x200f, r >= 0x202a && r <= 0x202e, r >= 0x206a && r <= 0x206f, r == 0xfeff:
			return -1
		}
		return r
	}, name)
	n = strings.TrimRight(n, ". ")
	return strings.EqualFold(n, ".git") || strings.EqualFold(n, "git~1")
}

type hiddenEdit struct{ name, kind string }

// statusRec is one entry of status --porcelain=v1 -z: orig is the source
// of a rename or copy, in either column (re-review 5, finding 2).
type statusRec struct{ xy, name, orig string }

func parseStatus(out string) []statusRec {
	var es []statusRec
	recs := strings.Split(out, "\x00")
	for i := 0; i < len(recs); i++ {
		rec := recs[i]
		if len(rec) < 4 || rec[2] != ' ' {
			continue
		}
		e := statusRec{xy: rec[:2], name: rec[3:]}
		if strings.ContainsAny(e.xy, "RC") && i+1 < len(recs) {
			i++
			e.orig = recs[i]
		}
		es = append(es, e)
	}
	return es
}

// hiddenEdits runs status again on a fresh private index read from tip,
// untracked files included. A fresh index has no stat data and no
// assume-unchanged or skip-worktree bits, so git compares every file's
// content itself, with its own end-of-line handling and no new program
// (filters are off in the -c list, so a filtered file may be listed though
// unchanged). Each path it lists that status (st) did not is a hidden edit;
// deletions are not (an absent sparse-checkout file is no loss). The index
// and objects are private, in SafeEnv.Scratch: the repository is not
// written. It returns the raw fresh status for loss_sha256.
func hiddenEdits(ctx context.Context, wt, tip, st string) (string, []hiddenEdit, error) {
	env, err := safeEnv(ctx)
	if err != nil {
		return "", nil, err
	}
	tmp, err := scratchDir(env, "remove-")
	if err != nil {
		return "", nil, err
	}
	defer func() { _ = os.RemoveAll(tmp) }()
	pin, err := pinRepo(ctx, wt)
	if err != nil {
		return "", nil, err
	}
	priv := filepath.Join(tmp, "objects")
	if err := os.MkdirAll(priv, 0o700); err != nil {
		return "", nil, err
	}
	p, err := prepare(ctx, wt,
		"GIT_INDEX_FILE="+filepath.Join(tmp, "index"),
		"GIT_OBJECT_DIRECTORY="+priv,
		"GIT_ALTERNATE_OBJECT_DIRECTORIES="+filepath.Join(pin.common, "objects"))
	if err != nil {
		return "", nil, err
	}
	if _, err := p.run(ctx, wt, "read-tree", tip); err != nil {
		return "", nil, err
	}
	fresh, err := p.run(ctx, wt, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignore-submodules=all")
	if err != nil {
		return "", nil, err
	}
	shown := map[string]bool{}
	for _, e := range parseStatus(st) {
		shown[e.name] = true
		if e.orig != "" {
			shown[e.orig] = true
		}
	}
	// Why each path is hidden, from the bits of the worktree's own index.
	tags, err := SafeGit(ctx, wt, "ls-files", "-v", "-z")
	if err != nil {
		return "", nil, err
	}
	why := map[string]string{}
	for _, rec := range strings.Split(tags, "\x00") {
		if len(rec) < 3 || rec[1] != ' ' {
			continue
		}
		switch t := rec[0]; {
		case t == 'S':
			why[rec[2:]] = "skip-worktree"
		case t == 's':
			why[rec[2:]] = "assume-unchanged, skip-worktree"
		case t >= 'a' && t <= 'z':
			why[rec[2:]] = "assume-unchanged"
		}
	}
	var es []hiddenEdit
	for _, e := range parseStatus(fresh) {
		xy, name := e.xy, e.name
		if shown[name] || xy[1] == 'D' || xy[1] == ' ' {
			continue
		}
		kind := why[name]
		if kind == "" {
			kind = "the index says it is unchanged"
		}
		es = append(es, hiddenEdit{name: name, kind: kind})
	}
	return fresh, es, nil
}

// noShallowLoss refuses shallow_history when a shallow file (the common
// one or the worktree folder's) lists a commit that the removal would lose:
// git log stops there, so the commits below it would go unlisted. A
// shallow clone's own boundary is reachable from its other branches and
// does not refuse.
func noShallowLoss(ctx context.Context, top string, pin repoPin, pos, neg []string) error {
	shallow := map[string]bool{}
	for _, f := range []string{filepath.Join(pin.common, "shallow"), filepath.Join(pin.gitDir, "shallow")} {
		b, err := os.ReadFile(f)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return &SafeRefusal{Code: CodeShallowHistory, Message: "agentflow cannot read " + Visible(f) + "."}
		}
		for _, l := range strings.Fields(string(b)) {
			shallow[l] = true
		}
	}
	if len(shallow) == 0 {
		return nil
	}
	out, err := safeGitInput(ctx, top, strings.Join(pos, "\n")+"\n", append([]string{"rev-list", "--stdin"}, neg...)...)
	if err != nil {
		return err
	}
	for _, sha := range strings.Fields(out) {
		if shallow[sha] {
			return &SafeRefusal{Code: CodeShallowHistory, Message: "The repository's shallow file cuts the history at " + sha + ", a commit removing the worktree would lose, so agentflow cannot list the commits below it. Remove the worktree yourself if you want it gone."}
		}
	}
	return nil
}

func capAppend(list []string, v string, more *int) []string {
	if len(list) >= MaxLossEntries {
		*more++
		return list
	}
	return append(list, v)
}

// ApplySafeRemove plans the removal again, refuses changed when the plan
// differs from p, and runs it.
func ApplySafeRemove(ctx context.Context, checkout, path, branch string, p SafePlan) error {
	fresh, _, err := PlanSafeRemove(ctx, checkout, path, branch)
	if err != nil {
		return err
	}
	if !samePlan(fresh, p) {
		return &SafeRefusal{Code: CodeChanged, Message: "What removing the worktree would run, write or lose changed since it was confirmed."}
	}
	pr, err := prepare(ctx, checkout)
	if err != nil {
		return err
	}
	argv := append(slices.Clone(pr.head), "worktree", "remove", "--force", path)
	if !slices.Equal(argv, p.Argv[1:]) {
		return &SafeRefusal{Code: CodeChanged, Message: "The git command line changed since it was confirmed."}
	}
	if _, err := pr.exec(ctx, checkout, argv); err != nil {
		return err
	}
	// The configuration is listed again for the second command.
	if pr, err = prepare(ctx, checkout); err != nil {
		return err
	}
	argv = append(slices.Clone(pr.head), "update-ref", "-d", "refs/heads/"+branch, p.Tip)
	if !slices.Equal(argv, p.Then[1:]) {
		return &SafeRefusal{Code: CodeChanged, Message: "The worktree is removed, but the command that deletes its branch changed, so the branch " + branch + " is kept."}
	}
	_, err = pr.exec(ctx, checkout, argv)
	return err
}

// SafeConfig returns the effective value of key (as git lists it:
// section and variable lowercased) in dir, from the same listing and
// refusals as every safe command. Nothing else runs.
func SafeConfig(ctx context.Context, dir, key string) (string, bool, error) {
	p, err := prepare(ctx, dir)
	if err != nil {
		return "", false, err
	}
	val, ok := "", false
	for _, e := range p.a.entries {
		if e.Key == key {
			val, ok = e.Value, true
		}
	}
	return val, ok, nil
}

// SafeIsPrimary reports whether checkout is a primary checkout: its .git
// is a folder that is its common git directory. It returns the resolved
// common directory.
func SafeIsPrimary(ctx context.Context, checkout string) (string, error) {
	p, err := prepare(ctx, checkout)
	if err != nil {
		return "", err
	}
	_, common, err := primary(ctx, p, checkout)
	return common, err
}
