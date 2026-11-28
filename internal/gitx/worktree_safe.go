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
	Commits   []string `json:"commits"`   // "<short sha> <subject>" on the branch, the worktree's HEAD or its own refs (refs/worktree, refs/bisect, refs/rewritten) and on no other branch or remote ref, at most 50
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
	ents, err := os.ReadDir(dir)
	if err != nil {
		return errors.New("cannot be read")
	}
	if len(ents) != 0 {
		return errors.New("is not empty")
	}
	return nil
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
	a    analysis
	head []string // --no-pager --no-replace-objects and every -c
}

func prepare(ctx context.Context, dir string, extra ...string) (prepared, error) {
	env, err := safeEnv(ctx)
	if err != nil {
		return prepared{}, err
	}
	r := runner{env: env, extra: extra}
	es, err := r.listing(ctx, dir)
	if err != nil {
		return prepared{}, err
	}
	a, err := analyze(es, env.HooksDir)
	if err != nil {
		return prepared{}, err
	}
	head := []string{"--no-pager", "--no-replace-objects"}
	for _, c := range a.overrides {
		head = append(head, "-c", c)
	}
	return prepared{runner: r, a: a, head: head}, nil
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
	"rev-list":     {"--count", "-1"},
	"log":          {"-z", "-1", "-p", "--not", "--exclude=", "--branches", "--remotes"},
	"cat-file":     {"-t", "-e", "-p"},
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
	"for-each-ref": {"%(refname)", "%(refname) %(subject)"},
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
	if err := checkArgs(args); err != nil {
		return "", err
	}
	p, err := prepare(ctx, dir)
	if err != nil {
		return "", err
	}
	full := append([]string{args[0]}, safeCommands[args[0]]...)
	full = append(full, args[1:]...)
	return p.run(ctx, dir, full...)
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
	if env.Scratch == "" || !filepath.IsAbs(env.Scratch) {
		return res, &SafeRefusal{Code: CodeGitConfig, Message: "agentflow has no private folder for the diff's index."}
	}
	if err := os.MkdirAll(env.Scratch, 0o700); err != nil {
		return res, err
	}
	tmp, err := os.MkdirTemp(env.Scratch, "diff-")
	if err != nil {
		return res, err
	}
	defer func() { _ = os.RemoveAll(tmp) }()
	common, err := SafeGit(ctx, dir, "rev-parse", "--path-format=absolute", "--git-common-dir")
	if err != nil {
		return res, err
	}
	priv := filepath.Join(tmp, "objects")
	if err := os.MkdirAll(priv, 0o700); err != nil {
		return res, err
	}
	extra := []string{
		"GIT_INDEX_FILE=" + filepath.Join(tmp, "index"),
		"GIT_OBJECT_DIRECTORY=" + priv,
		"GIT_ALTERNATE_OBJECT_DIRECTORIES=" + filepath.Join(strings.TrimSpace(common), "objects"),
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
	for _, rec := range strings.Split(out, "\x00") {
		if strings.HasPrefix(rec, "?? ") && strings.HasSuffix(rec, "/") {
			p := strings.TrimSuffix(rec[3:], "/")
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

func isGitDir(d string) bool {
	for _, n := range []string{"HEAD", "objects", "refs"} {
		if _, err := os.Lstat(filepath.Join(d, n)); err != nil {
			return false
		}
	}
	return true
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
	p, err := prepare(ctx, a.Checkout)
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
	pr, err := prepare(ctx, a.Checkout)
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
	if err != nil || resolve(strings.TrimSpace(string(back))) != resolve(filepath.Join(path, ".git")) {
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
	recs := strings.Split(st, "\x00")
	for i := 0; i < len(recs); i++ {
		rec := recs[i]
		if len(rec) < 4 {
			continue
		}
		xy, name := rec[:2], rec[3:]
		if xy[0] == 'R' || xy[0] == 'C' {
			i++ // the source path follows
		}
		switch xy {
		case "??":
			loss.Untracked = capAppend(loss.Untracked, Visible(name), &loss.More)
		case "!!":
			loss.Ignored = capAppend(loss.Ignored, Visible(name), &loss.More)
		default:
			loss.Changed = capAppend(loss.Changed, Visible(name), &loss.More)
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
	// admin folder (re-review 3, finding 4). Run in the worktree, so HEAD
	// and refs/worktree/* are its own.
	refs, err := SafeGit(ctx, path, "for-each-ref", "--format=%(refname)", "refs/worktree/", "refs/bisect/", "refs/rewritten/")
	if err != nil {
		return SafePlan{}, loss, err
	}
	revs := []string{"log", "-z", "--format=%h %s", "refs/heads/" + branch, "HEAD"}
	for _, r := range strings.Split(refs, "\n") {
		if r = strings.TrimSpace(r); r != "" {
			if !strings.HasPrefix(r, "refs/") {
				return SafePlan{}, loss, &SafeRefusal{Code: CodeGitArgs, Message: "The worktree has a reference agentflow cannot read: " + Visible(r) + "."}
			}
			revs = append(revs, r)
		}
	}
	revs = append(revs, "--not", "--exclude="+branch, "--branches", "--remotes", "--")
	log, err := SafeGit(ctx, path, revs...)
	if err != nil {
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
	fmt.Fprintf(h, "status %d\x00%s\x00fresh %d\x00%s\x00refs %d\x00%s\x00log %d\x00%s",
		len(st), st, len(fresh), fresh, len(refs), refs, len(log), log)
	plan.LossSHA256 = hex.EncodeToString(h.Sum(nil))
	shown := loss
	plan.Loss = &shown
	return plan, loss, nil
}

// noNestedRepository refuses when anything below root, other than the
// worktree's own root .git file, is named .git: compared as git does on
// case-insensitive, HFS+ and NTFS file systems, and without following links.
func noNestedRepository(root string) error {
	own := filepath.Join(root, ".git")
	found := ""
	err := filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if p == own && d.IsDir() {
			return filepath.SkipDir
		}
		if p == root || p == own || !isDotGit(d.Name()) {
			return nil
		}
		found = p
		return filepath.SkipAll
	})
	if err != nil {
		return &SafeRefusal{Code: CodeNestedRepository, Message: "agentflow could not check the worktree for a repository inside it: " + Visible(err.Error()) + "."}
	}
	if found != "" {
		rel, _ := filepath.Rel(root, filepath.Dir(found))
		return &SafeRefusal{Code: CodeNestedRepository, Message: "The worktree holds another git repository at " + Visible(filepath.ToSlash(rel)) +
			" (" + Visible(filepath.Base(found)) + "), whose commits and files removing the worktree would delete without listing them. Move it out of the worktree, or remove the worktree yourself."}
	}
	return nil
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
	if env.Scratch == "" || !filepath.IsAbs(env.Scratch) {
		return "", nil, &SafeRefusal{Code: CodeGitConfig, Message: "agentflow has no private folder for the removal's index."}
	}
	if err := os.MkdirAll(env.Scratch, 0o700); err != nil {
		return "", nil, err
	}
	tmp, err := os.MkdirTemp(env.Scratch, "remove-")
	if err != nil {
		return "", nil, err
	}
	defer func() { _ = os.RemoveAll(tmp) }()
	common, err := SafeGit(ctx, wt, "rev-parse", "--path-format=absolute", "--git-common-dir")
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
		"GIT_ALTERNATE_OBJECT_DIRECTORIES="+filepath.Join(strings.TrimSpace(common), "objects"))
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
	recs := strings.Split(st, "\x00")
	for i := 0; i < len(recs); i++ {
		if len(recs[i]) < 4 {
			continue
		}
		shown[recs[i][3:]] = true
		if recs[i][0] == 'R' || recs[i][0] == 'C' {
			i++
			if i < len(recs) {
				shown[recs[i]] = true
			}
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
	frecs := strings.Split(fresh, "\x00")
	for i := 0; i < len(frecs); i++ {
		rec := frecs[i]
		if len(rec) < 4 {
			continue
		}
		xy, name := rec[:2], rec[3:]
		if xy[0] == 'R' || xy[0] == 'C' {
			i++
		}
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
