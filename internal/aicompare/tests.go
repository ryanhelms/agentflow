package aicompare

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/boundary"
	"github.com/ryanhelms/agentflow/internal/config"
)

// CodeNoTestCommand: ai compare test with no ai.compare.test_command set.
const CodeNoTestCommand = "no_test_command"

// mayRunTests: only a person at a terminal runs tests (owner decision 4).
// The command layer applies the person rules first (no agent environment,
// a terminal on standard input, --yes ignored); this is the last check.
func mayRunTests(ctx context.Context) bool {
	r, ok := aisession.RequesterFrom(ctx)
	return ok && r.Kind == aisession.RequesterPerson && r.Surface == aisession.SurfaceTerminal
}

// inScope reports whether c belongs to the caller's repository.
func inScope(ctx context.Context, c Compare) bool {
	scope, ok := aisession.ScopeFrom(ctx)
	return ok && sameDir(scope, c.Common)
}

// TestPlan is what ai compare test shows before it asks.
type TestPlan struct {
	Compare   ID            `json:"compare"`
	Argv      []string      `json:"argv"`
	Program   string        `json:"program"` // resolved, "~/..."
	Timeout   time.Duration `json:"timeout"`
	Worktrees []string      `json:"worktrees"` // "~/...", in the order they run
}

type testRun struct {
	plan    TestPlan
	c       Compare
	argv    []string
	program string
	timeout time.Duration
}

// PlanTests runs every check of ai compare test and returns what will run.
func PlanTests(ctx context.Context, d Deps, id ID) (TestPlan, error) {
	t, err := d.planTests(ctx, id)
	if err != nil {
		return TestPlan{}, err
	}
	return t.plan, nil
}

func (d Deps) planTests(ctx context.Context, id ID) (*testRun, error) {
	if !mayRunTests(ctx) {
		return nil, refuse(CodeNeedsPerson, "Only you, at your own terminal, run a compare's tests.", "Run agentflow ai compare test "+string(id)+" in your own terminal.")
	}
	c, err := d.load(ctx, id)
	if err != nil {
		return nil, err
	}
	switch c.State {
	case StateEnded, StateDone:
	default:
		return nil, refuse(CodeNotEnded, "Compare "+string(id)+" is "+string(c.State)+"; tests run only once every run has ended.", "Follow it with agentflow ai compare status "+string(id)+".")
	}
	user, account, err := d.layers()
	if err != nil {
		return nil, err
	}
	argv, timeout, err := testSettings(user, account)
	if err != nil {
		return nil, err
	}
	if len(argv) == 0 {
		return nil, refuse(CodeNoTestCommand, "No test command is set.", "Set ai.compare.test_command in your own settings (agentflow config).")
	}
	line := strings.Join(argv, " ")
	// NeverList reads simple commands, which drop a leading sudo; the
	// session chain checks the program apart, and so does this.
	if privileged(argv[0]) {
		return nil, refuse(CodeTestCommand, "The test command runs with other rights ("+aisession.Visible(argv[0], 64)+").", "")
	}
	if why := aisession.NeverList(line); why != "" {
		return nil, refuse(CodeTestCommand, "The test command is refused by the session never-list ("+why+").", "")
	}
	if d.Forbidden != nil {
		if why := d.Forbidden(line); why != "" {
			return nil, refuse(CodeTestCommand, "The test command is refused: "+why, "")
		}
	}
	env, err := d.testEnv(ctx, c.Runs[0].Worktree, c.Common)
	if err != nil {
		return nil, err
	}
	program, err := lookProgram(argv[0], env)
	if err != nil {
		return nil, err
	}
	if privileged(program) {
		return nil, refuse(CodeTestCommand, "The test program runs with other rights.", "")
	}
	t := &testRun{c: c, argv: argv, program: program, timeout: timeout,
		plan: TestPlan{Compare: id, Argv: argv, Program: tildePath(program), Timeout: timeout}}
	for _, r := range c.Runs {
		ck := &boundary.Checker{Home: boundary.Repo{CommonDir: c.Common, Dir: r.Worktree}, Cwd: r.Worktree,
			Resolve: d.resolver(ctx), Getenv: envLookup(env)}
		if ref := ck.Check(line); ref != nil {
			return nil, refuse(CodeTestCommand, "The test command acts on another repository: "+ref.Command, "")
		}
		t.plan.Worktrees = append(t.plan.Worktrees, tildePath(r.Worktree))
	}
	return t, nil
}

// resolver is boundary.GitResolver through SafeGit: the worktree a harness
// wrote into may hold git configuration that plain git would act on. It
// reads no remote (remote get-url is not a safe command), so repositories
// are told apart by their common git directory alone.
func (d Deps) resolver(ctx context.Context) boundary.Resolver {
	g := d.git()
	cache := map[string]boundary.Repo{}
	return func(dir string) (boundary.Repo, bool) {
		if r, ok := cache[dir]; ok {
			return r, r.CommonDir != ""
		}
		var r boundary.Repo
		if st, err := os.Stat(dir); err == nil && st.IsDir() {
			common, err := g.SafeGit(ctx, dir, "rev-parse", "--path-format=absolute", "--git-common-dir")
			if common = strings.TrimSpace(common); err == nil && common != "" {
				r.CommonDir = resolved(common)
				if top, err := g.SafeGit(ctx, dir, "rev-parse", "--show-toplevel"); err == nil {
					r.Dir = resolved(strings.TrimSpace(top))
				}
			}
		}
		cache[dir] = r
		return r, r.CommonDir != ""
	}
}

// RunTests runs the test command in each run's worktree in turn, each in
// its own process group, killed at the time limit or when ctx ends
// (Ctrl-C). The output tail is sanitized and kept in runs/<harness>.test.
// progress, when set, gets one line per run.
func RunTests(ctx context.Context, d Deps, id ID, progress io.Writer) (Compare, error) {
	t, err := d.planTests(ctx, id)
	if err != nil {
		return Compare{}, err
	}
	by, _ := aisession.RequesterFrom(ctx)
	c, err := update(d.Home, id, func(c *Compare) error {
		if c.State != StateEnded && c.State != StateDone {
			return refuse(CodeNotEnded, "Compare "+string(id)+" is "+string(c.State)+".", "")
		}
		c.State = StateTesting
		for i := range c.Runs {
			c.Runs[i].Test = nil
		}
		return nil
	})
	if err != nil {
		return Compare{}, err
	}
	d.emit(ctx, c, c.State)
	for i, r := range t.c.Runs {
		if ctx.Err() != nil {
			break
		}
		env, err := d.testEnv(ctx, r.Worktree, c.Common)
		var res Test
		var tail string
		if err != nil {
			res = Test{Argv: t.argv, Code: TestRefused, Exit: -1}
		} else {
			res, tail = runTest(ctx, t.program, t.argv, r.Worktree, env, t.timeout)
		}
		if ctx.Err() != nil && res.Code != TestTimeout {
			break // interrupted: this run's result is not kept
		}
		res.RanBy, res.At = by, d.now()
		if validHarness(r.Harness) {
			_ = writeFile(RunFile(d.Home, id, r.Harness, "test"), []byte(tail))
		}
		if progress != nil {
			fmt.Fprintf(progress, "%s: %s (exit %d, %s)\n", r.Harness, res.Code, res.Exit, time.Duration(res.DurationMS)*time.Millisecond)
		}
		if c, err = update(d.Home, id, func(c *Compare) error { c.Runs[i].Test = &res; return nil }); err != nil {
			return Compare{}, err
		}
	}
	final := StateDone
	if ctx.Err() != nil {
		final = StateEnded
	}
	c, err = update(d.Home, id, func(c *Compare) error { c.State = final; return nil })
	if err != nil {
		return Compare{}, err
	}
	d.emit(ctx, c, c.State)
	if final != StateDone {
		return c, ctx.Err()
	}
	return c, nil
}

// runTest runs one test: no shell, in its own process group, with the
// fixed environment, killed at the time limit or when ctx ends.
func runTest(ctx context.Context, program string, argv []string, dir string, env []string, timeout time.Duration) (Test, string) {
	res := Test{Argv: argv}
	tctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	cmd := exec.CommandContext(tctx, program, argv[1:]...)
	cmd.Args[0] = argv[0]
	cmd.Dir, cmd.Env = dir, env
	cmd.Stdin = nil
	out := &tailBuffer{max: MaxTestOutput}
	cmd.Stdout, cmd.Stderr = out, out
	processGroup(cmd)
	cmd.WaitDelay = 5 * time.Second
	start := time.Now()
	err := cmd.Run()
	res.DurationMS = time.Since(start).Milliseconds()
	res.Bytes = out.total
	var exit *exec.ExitError
	switch {
	case errors.Is(tctx.Err(), context.DeadlineExceeded):
		res.Code, res.Exit = TestTimeout, -1
	case err == nil:
		res.Code = TestPassed
	case errors.As(err, &exit):
		res.Code, res.Exit = TestFailed, exit.ExitCode()
	default:
		res.Code, res.Exit = TestRefused, -1
	}
	return res, aisession.Sanitize(out.String(), 0)
}

// tailBuffer keeps the last max bytes written and counts them all.
type tailBuffer struct {
	buf   bytes.Buffer
	max   int
	total int
}

func (t *tailBuffer) Write(p []byte) (int, error) {
	t.total += len(p)
	t.buf.Write(p)
	if over := t.buf.Len() - t.max; over > 0 {
		t.buf.Next(over)
	}
	return len(p), nil
}

func (t *tailBuffer) String() string { return aisession.ClampStart(t.buf.String(), t.max) }

// testEnv is the test environment: the phase 7 terminal environment (a
// PATH without entries inside any repository, the account HOME, LANG, LC_*,
// TZ, TMPDIR, USER, LOGNAME; no credential_env value, no AGENTFLOW_*, no
// GIT_*) and AGENTFLOW_SESSION_REPO, the run's repository.
func (d Deps) testEnv(ctx context.Context, worktree, common string) ([]string, error) {
	if d.TestEnv != nil {
		return d.TestEnv(ctx, worktree, common)
	}
	home := accountHome()
	if home == "" {
		return nil, refuse(aisession.RefuseUnsafeEnvironment, "agentflow cannot find your account's home folder, so it runs no test.", "")
	}
	var env []string
	var path []string
	for _, dir := range filepath.SplitList(os.Getenv("PATH")) {
		if dir == "" || !filepath.IsAbs(dir) || inside(dir, worktree) {
			continue
		}
		if in, _ := config.InsideRepository(dir); in {
			continue
		}
		path = append(path, dir)
	}
	if len(path) == 0 && runtime.GOOS != "windows" {
		path = []string{"/usr/bin", "/bin"}
	}
	env = append(env, "PATH="+strings.Join(path, string(os.PathListSeparator)), "HOME="+home)
	pass := []string{"USER", "LOGNAME", "LANG", "TZ", "TMPDIR"}
	if runtime.GOOS == "windows" {
		pass = append(pass, "SystemRoot", "SystemDrive", "COMSPEC", "PATHEXT", "WINDIR", "TEMP", "TMP", "USERNAME")
	}
	for _, kv := range os.Environ() {
		k, _, _ := strings.Cut(kv, "=")
		for _, p := range pass {
			if strings.EqualFold(k, p) {
				env = append(env, kv)
			}
		}
		if strings.HasPrefix(k, "LC_") {
			env = append(env, kv)
		}
	}
	env = append(env, aisession.EnvSessionRepo+"="+common)
	return env, nil
}

func envLookup(env []string) func(string) string {
	return func(name string) string {
		for i := len(env) - 1; i >= 0; i-- {
			if k, v, ok := strings.Cut(env[i], "="); ok && k == name {
				return v
			}
		}
		return ""
	}
}

// lookProgram resolves the test program on the test environment's PATH, or
// takes an absolute path. Neither may be inside a repository: the program
// comes from the person's machine, never from a worktree. In a test binary
// it must be inside the temporary directory (test_guard).
func lookProgram(name string, env []string) (string, error) {
	bad := func(why string) error {
		return refuse(CodeTestCommand, "The test program "+aisession.Visible(name, 256)+" "+why+".", "Name a program on your PATH, outside every repository.")
	}
	var found string
	switch {
	case filepath.IsAbs(name):
		if st, err := os.Stat(name); err != nil || st.IsDir() {
			return "", bad("does not exist")
		}
		found = name
	case strings.ContainsAny(name, `/\`):
		return "", bad("is a relative path")
	default:
		for _, dir := range filepath.SplitList(envLookup(env)("PATH")) {
			for _, cand := range candidates(filepath.Join(dir, name)) {
				if st, err := os.Stat(cand); err == nil && !st.IsDir() && executable(st) {
					found = cand
					break
				}
			}
			if found != "" {
				break
			}
		}
		if found == "" {
			return "", bad("is not on the test PATH")
		}
	}
	found = resolved(found)
	if in, why := config.InsideRepository(filepath.Dir(found)); in {
		return "", bad(why)
	}
	if testing.Testing() && !inside(found, os.TempDir()) {
		return "", refuse(aisession.RefuseTestGuard, "In a test binary, the test program is outside the temporary directory.", "")
	}
	return found, nil
}

// privileged reports whether program names sudo, doas, su, pkexec or runas.
func privileged(program string) bool {
	base := strings.ToLower(filepath.Base(strings.ReplaceAll(program, `\`, "/")))
	for _, ext := range []string{".exe", ".cmd", ".bat", ".com"} {
		base = strings.TrimSuffix(base, ext)
	}
	switch base {
	case "sudo", "doas", "su", "pkexec", "runas":
		return true
	}
	return false
}

func candidates(p string) []string {
	if runtime.GOOS != "windows" {
		return []string{p}
	}
	return []string{p + ".exe", p}
}

func executable(st os.FileInfo) bool {
	return runtime.GOOS == "windows" || st.Mode()&0o111 != 0
}
