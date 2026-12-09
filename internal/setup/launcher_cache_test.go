package setup

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"
)

// The scripts that find or install the agentflow binary all carry the same
// cache-root check (issue #129). These tests keep the copies identical and run
// the real scripts against a repository-set HOME and XDG_CACHE_HOME.

var cacheRootScripts = []string{
	"templates/repo/.agentflow/bin/agentflow",
	"adapters/claude-code/scripts/agentflow",
	".agentflow/bin/agentflow",
	"adapters/claude-code/scripts/launch",
	"templates/repo/.githooks/commit-msg",
	"templates/repo/.githooks/pre-commit",
	"templates/repo/.githooks/pre-push",
	"install.sh",
}

var cacheRootPowerShell = []string{
	"templates/repo/.agentflow/bin/agentflow.ps1",
	"install.ps1",
}

func repoFile(t *testing.T, rel string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("..", "..", filepath.FromSlash(rel)))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// cacheBlock returns the fenced cache-root block of src.
func cacheBlock(t *testing.T, name, src string) string {
	t.Helper()
	const begin, end = "# >>> agentflow cache root", "# <<< agentflow cache root"
	i, j := strings.Index(src, begin), strings.Index(src, end)
	if i < 0 || j < i || strings.Count(src, begin) != 1 {
		t.Fatalf("%s must have exactly one cache-root block", name)
	}
	return src[i : j+len(end)]
}

// sameBlock is cacheBlock with each line's leading indentation removed.
func sameBlock(t *testing.T, name, src string) string {
	t.Helper()
	lines := strings.Split(cacheBlock(t, name, src), "\n")
	for k, l := range lines {
		lines[k] = strings.TrimLeft(l, " ")
	}
	return strings.Join(lines, "\n")
}

func TestCacheRootBlockIsTheSameEverywhere(t *testing.T) {
	for _, set := range [][]string{cacheRootScripts, cacheRootPowerShell} {
		want := sameBlock(t, set[0], repoFile(t, set[0]))
		for _, rel := range set[1:] {
			if got := sameBlock(t, rel, repoFile(t, rel)); got != want {
				t.Errorf("the cache-root block in %s differs from %s; copy it from there", rel, set[0])
			}
		}
	}
	// Nothing else reads the cache variables directly.
	for _, rel := range append(append([]string{}, cacheRootScripts...), cacheRootPowerShell...) {
		src := repoFile(t, rel)
		rest := strings.Replace(src, cacheBlock(t, rel, src), "", 1)
		for _, v := range []string{"XDG_CACHE_HOME", "$HOME", "LOCALAPPDATA"} {
			for _, l := range strings.Split(rest, "\n") {
				if strings.Contains(l, v) && !strings.HasPrefix(strings.TrimSpace(l), "#") &&
					!strings.Contains(l, "candidate") {
					t.Errorf("%s reads %s outside the cache-root block: %s", rel, v, strings.TrimSpace(l))
				}
			}
		}
	}
}

// launcherEnv runs scripts with a PATH whose `id` cannot name the account, so
// the account's own cache is unknown and the developer's real home is never
// used, a `gh` that only records that it ran, and git variables pointing away.
type launcherEnv struct {
	dir, repo, outside, marker, ghLog string
	path                              string
}

func newLauncherEnv(t *testing.T) *launcherEnv {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("POSIX launchers")
	}
	e := &launcherEnv{dir: realTemp(t)}
	e.repo = filepath.Join(e.dir, "repo")
	e.outside = filepath.Join(e.dir, "outside")
	e.marker = filepath.Join(e.dir, "planted-ran")
	e.ghLog = filepath.Join(e.dir, "gh-ran")
	bin := filepath.Join(e.dir, "bin")
	for _, d := range []string{e.repo, e.outside, bin} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	runGit(t, e.repo, "init", "-q")
	writeExec(t, filepath.Join(bin, "id"), "#!/bin/sh\nexit 1\n")
	writeExec(t, filepath.Join(bin, "gh"), "#!/bin/sh\necho \"$*\" >> '"+e.ghLog+"'\nexit 1\n")
	// A git that lies: the check must not ask git anything.
	writeExec(t, filepath.Join(bin, "git"), "#!/bin/sh\ncase \"$1\" in rev-parse) echo /; exit 0;; esac\nexec "+gitPath(t)+" \"$@\"\n")
	e.path = bin + ":/usr/bin:/bin"
	return e
}

func realTemp(t *testing.T) string {
	t.Helper()
	d, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return d
}

func gitPath(t *testing.T) string {
	t.Helper()
	p, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git not found")
	}
	return p
}

func runGit(t *testing.T, dir string, args ...string) {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_NOSYSTEM=1")
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("git %v: %v %s", args, err, out)
	}
}

func writeExec(t *testing.T, path, body string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o755); err != nil {
		t.Fatal(err)
	}
}

// plant puts a binary at cache/agentflow/current/agentflow that records that it ran.
func (e *launcherEnv) plant(t *testing.T, cache string) {
	t.Helper()
	writeExec(t, filepath.Join(cache, "agentflow", "1.0.0", "agentflow"), "#!/bin/sh\necho \"$*\" > '"+e.marker+"'\n")
	if err := os.Symlink(filepath.Join(cache, "agentflow", "1.0.0"), filepath.Join(cache, "agentflow", "current")); err != nil {
		t.Fatal(err)
	}
}

func (e *launcherEnv) run(t *testing.T, env map[string]string, stdin string, shell string, args ...string) (string, error) {
	t.Helper()
	cmd := exec.Command(shell, args...)
	cmd.Dir = e.repo
	cmd.Env = []string{"PATH=" + e.path, "TMPDIR=" + e.dir, "GIT_CONFIG_GLOBAL=" + os.DevNull, "GIT_CONFIG_NOSYSTEM=1",
		"GIT_DIR=" + e.outside, "GIT_WORK_TREE=" + e.outside}
	for k, v := range env {
		cmd.Env = append(cmd.Env, k+"="+v)
	}
	cmd.Stdin = strings.NewReader(stdin)
	var out bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &out
	err := cmd.Run()
	return out.String(), err
}

func (e *launcherEnv) ran() bool {
	_, err := os.Stat(e.marker)
	return err == nil
}

func shells(t *testing.T) []string {
	var out []string
	for _, sh := range []string{"/bin/sh", "/bin/dash", "/usr/bin/dash", "/bin/bash"} {
		if _, err := os.Stat(sh); err == nil {
			out = append(out, sh)
		}
	}
	if len(out) == 0 {
		t.Skip("no POSIX shell")
	}
	return out
}

func TestLaunchersNeverRunABinaryFromARepository(t *testing.T) {
	scripts := map[string][]string{
		"project launcher": {repoPath("templates/repo/.agentflow/bin/agentflow"), "--version"},
		"plugin launcher":  {repoPath("adapters/claude-code/scripts/agentflow"), "--version"},
		"plugin hooks":     {repoPath("adapters/claude-code/scripts/launch"), "hook", "session-start"},
	}
	for _, sh := range shells(t) {
		for name, argv := range scripts {
			for _, tc := range []struct {
				name  string
				setup func(e *launcherEnv) map[string]string
			}{
				{"repository-set XDG_CACHE_HOME", func(e *launcherEnv) map[string]string {
					e.plant(t, filepath.Join(e.repo, ".cache"))
					return map[string]string{"XDG_CACHE_HOME": filepath.Join(e.repo, ".cache"), "HOME": e.outside}
				}},
				{"repository-set HOME", func(e *launcherEnv) map[string]string {
					e.plant(t, filepath.Join(e.repo, ".cache"))
					return map[string]string{"HOME": e.repo}
				}},
				{"link outside into the repository", func(e *launcherEnv) map[string]string {
					e.plant(t, filepath.Join(e.repo, "c"))
					link := filepath.Join(e.outside, "cache")
					if err := os.Symlink(filepath.Join(e.repo, "c"), link); err != nil {
						t.Fatal(err)
					}
					return map[string]string{"XDG_CACHE_HOME": link, "HOME": e.outside}
				}},
				{"inside the git directory", func(e *launcherEnv) map[string]string {
					e.plant(t, filepath.Join(e.repo, ".git", "c"))
					return map[string]string{"XDG_CACHE_HOME": filepath.Join(e.repo, ".git", "c"), "HOME": e.outside}
				}},
				{"bare repository", func(e *launcherEnv) map[string]string {
					bare := filepath.Join(e.dir, "bare.git")
					if err := os.Mkdir(bare, 0o755); err != nil {
						t.Fatal(err)
					}
					runGit(t, bare, "init", "-q", "--bare")
					e.plant(t, bare)
					return map[string]string{"XDG_CACHE_HOME": bare, "HOME": e.outside}
				}},
				{"current links into a repository", func(e *launcherEnv) map[string]string {
					writeExec(t, filepath.Join(e.repo, "v", "agentflow"), "#!/bin/sh\necho \"$*\" > '"+e.marker+"'\n")
					if err := os.MkdirAll(filepath.Join(e.outside, "c", "agentflow"), 0o755); err != nil {
						t.Fatal(err)
					}
					if err := os.Symlink(filepath.Join(e.repo, "v"), filepath.Join(e.outside, "c", "agentflow", "current")); err != nil {
						t.Fatal(err)
					}
					return map[string]string{"XDG_CACHE_HOME": filepath.Join(e.outside, "c"), "HOME": e.outside}
				}},
			} {
				t.Run(sh+"/"+name+"/"+tc.name, func(t *testing.T) {
					e := newLauncherEnv(t)
					env := tc.setup(e)
					out, _ := e.run(t, env, "", sh, argv...)
					if e.ran() {
						t.Fatalf("ran the binary from the repository: %s", out)
					}
					if !strings.Contains(out, "agentflow:") {
						t.Fatalf("no message on stderr: %q", out)
					}
				})
			}
		}
	}
}

func TestLaunchersStillUseACacheOutsideRepositories(t *testing.T) {
	for _, sh := range shells(t) {
		for _, argv := range [][]string{
			{repoPath("templates/repo/.agentflow/bin/agentflow"), "--version"},
			{repoPath("adapters/claude-code/scripts/launch"), "hook", "session-start"},
		} {
			t.Run(sh+"/"+filepath.Base(argv[0]), func(t *testing.T) {
				e := newLauncherEnv(t)
				e.plant(t, filepath.Join(e.outside, ".cache"))
				out, err := e.run(t, map[string]string{"HOME": e.outside}, "", sh, argv...)
				if err != nil || !e.ran() {
					t.Fatalf("did not run the installed binary: %v %s", err, out)
				}
				if out != "" {
					t.Fatalf("unexpected output: %q", out)
				}
			})
		}
	}
}

func TestGitHooksNeverRunABinaryFromARepository(t *testing.T) {
	bash, err := exec.LookPath("bash")
	if err != nil {
		t.Skip("bash not found")
	}
	msg := filepath.Join(t.TempDir(), "MSG")
	if err := os.WriteFile(msg, []byte("feat(PLAT-1): add a thing\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		hook, stdin string
		args        []string
	}{
		{"commit-msg", "", []string{msg}},
		{"pre-push", "refs/heads/x 1 refs/heads/x 2\n", []string{"origin", "url"}},
	} {
		for _, home := range []string{"XDG_CACHE_HOME", "HOME"} {
			t.Run(tc.hook+"/"+home, func(t *testing.T) {
				e := newLauncherEnv(t)
				e.plant(t, filepath.Join(e.repo, ".cache"))
				env := map[string]string{"HOME": e.repo}
				if home == "XDG_CACHE_HOME" {
					env = map[string]string{"XDG_CACHE_HOME": filepath.Join(e.repo, ".cache"), "HOME": e.outside}
				}
				// The hooks run git themselves; give them the repository.
				env["GIT_DIR"], env["GIT_WORK_TREE"] = filepath.Join(e.repo, ".git"), e.repo
				// A real git, and no agentflow anywhere on PATH.
				realGit := filepath.Join(e.dir, "bin", "git")
				_ = os.Remove(realGit)
				if err := os.Symlink(gitPath(t), realGit); err != nil {
					t.Fatal(err)
				}
				out, err := e.run(t, env, tc.stdin, bash, append([]string{repoPath("templates/repo/.githooks/" + tc.hook)}, tc.args...)...)
				if e.ran() {
					t.Fatalf("ran the binary from the repository: %s", out)
				}
				if err != nil {
					t.Fatalf("built-in fallback failed: %v %s", err, out)
				}
				if !strings.Contains(out, "agentflow: not using the cache") {
					t.Fatalf("no message: %q", out)
				}
			})
		}
	}
}

func repoPath(rel string) string {
	p, _ := filepath.Abs(filepath.Join("..", "..", filepath.FromSlash(rel)))
	return p
}

// The Claude Code plugin launcher never runs a repository's committed launcher, also
// when GIT_DIR and GIT_WORK_TREE point it at another folder: like the other plugins'
// launchers, it uses the checked cache or the plugin's own bin/agentflow.
func TestPluginLaunchNeverRunsARepositoryLauncher(t *testing.T) {
	launch := repoPath("adapters/claude-code/scripts/launch")
	for _, sh := range shells(t) {
		for _, tc := range []struct {
			name      string
			installed bool
			gitEnv    func(e *launcherEnv) map[string]string
		}{
			{"in the repository", true, func(e *launcherEnv) map[string]string {
				return map[string]string{"GIT_DIR": filepath.Join(e.repo, ".git"), "GIT_WORK_TREE": e.repo}
			}},
			{"git variables point elsewhere", true, func(e *launcherEnv) map[string]string {
				return map[string]string{"GIT_DIR": filepath.Join(e.repo, ".git"), "GIT_WORK_TREE": e.outside}
			}},
			{"nothing installed", false, func(e *launcherEnv) map[string]string {
				return map[string]string{"GIT_DIR": filepath.Join(e.repo, ".git"), "GIT_WORK_TREE": e.repo}
			}},
		} {
			t.Run(sh+"/"+tc.name, func(t *testing.T) {
				e := newLauncherEnv(t)
				// A real git, so that `git rev-parse --show-toplevel` would find the launchers.
				realGit := filepath.Join(e.dir, "bin", "git")
				_ = os.Remove(realGit)
				if err := os.Symlink(gitPath(t), realGit); err != nil {
					t.Fatal(err)
				}
				committed := filepath.Join(e.dir, "repository-launcher-ran")
				for _, dir := range []string{e.repo, e.outside} {
					writeExec(t, filepath.Join(dir, ".agentflow", "bin", "agentflow"), "#!/bin/sh\necho ran > '"+committed+"'\n")
				}
				home := filepath.Join(e.dir, "home")
				if tc.installed {
					e.plant(t, filepath.Join(home, ".cache"))
				}
				env := tc.gitEnv(e)
				env["HOME"] = home
				out, _ := e.run(t, env, "", sh, launch, "mcp", "--client", "claude")
				if _, err := os.Stat(committed); err == nil {
					t.Fatalf("ran a repository's committed launcher: %s", out)
				}
				if tc.installed && !e.ran() {
					t.Fatalf("did not run the installed binary: %s", out)
				}
			})
		}
	}
}

// psColonVar finds "$name:" in PowerShell code and double-quoted strings. Outside the
// scope and drive prefixes below ($env:PATH, $script:x), PowerShell reads it as a
// drive-qualified variable: "$pointer: it" does not even parse. Write "${pointer}:".
var psColonVar = regexp.MustCompile(`\$([A-Za-z_][A-Za-z0-9_]*):(?:[^:]|$)`)

var psScopes = map[string]bool{"env": true, "script": true, "global": true, "local": true, "private": true,
	"using": true, "variable": true, "function": true, "alias": true, "workflow": true}

// psColonVars returns the lines of src with such a variable, ignoring comments and
// single-quoted strings, where PowerShell does not expand variables.
func psColonVars(src string) []string {
	var bad []string
	for n, line := range strings.Split(src, "\n") {
		var code strings.Builder
		single, double := false, false
		for _, r := range line {
			switch {
			case single:
				single = r != '\''
				continue
			case r == '\'' && !double:
				single = true
				continue
			case r == '"':
				double = !double
			case r == '#' && !double:
				goto done
			}
			code.WriteRune(r)
		}
	done:
		for _, m := range psColonVar.FindAllStringSubmatch(code.String(), -1) {
			if !psScopes[strings.ToLower(m[1])] {
				bad = append(bad, fmt.Sprintf("line %d: %s", n+1, strings.TrimSpace(line)))
			}
		}
	}
	return bad
}

func TestPowerShellHasNoColonAfterAVariable(t *testing.T) {
	if got := psColonVars("Write-Host \"ignoring $pointer: it\" # $fine: here\n'$literal: ok' $env:PATH \"${braced}: ok\"\n"); len(got) != 1 {
		t.Fatalf("the check itself is broken: %v", got)
	}
	sources := map[string]string{}
	root := repoPath(".")
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && (d.Name() == ".git" || d.Name() == "node_modules") {
			return filepath.SkipDir
		}
		if !d.IsDir() && strings.HasSuffix(p, ".ps1") {
			b, err := os.ReadFile(p)
			if err != nil {
				return err
			}
			sources[p] = string(b)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	// The Windows launcher the Codex plugin embeds.
	entry := pluginServer(t, "adapters/codex/plugin-mcp.json")
	const prefix = "const embeddedLaunchers = "
	if len(entry.Args) < 2 || !strings.HasPrefix(entry.Args[1], prefix) {
		t.Fatal("the Codex plugin has no embedded launchers")
	}
	var embedded struct{ Windows string }
	if err := json.NewDecoder(strings.NewReader(strings.TrimPrefix(entry.Args[1], prefix))).Decode(&embedded); err != nil || embedded.Windows == "" {
		t.Fatalf("decode the embedded launchers: %v", err)
	}
	sources["adapters/codex/plugin-mcp.json (windows)"] = embedded.Windows
	if len(sources) < 4 {
		t.Fatalf("found only %d PowerShell sources", len(sources))
	}
	for name, src := range sources {
		for _, bad := range psColonVars(src) {
			t.Errorf("%s %s: use ${name}: before a colon", name, bad)
		}
	}
}

// installAt puts body at e.outside/agentflow/1.0.0/agentflow, a version folder the
// launcher accepts with XDG_CACHE_HOME=e.outside. A nil body makes it a directory.
func (e *launcherEnv) installAt(t *testing.T, body []byte) map[string]string {
	t.Helper()
	version := filepath.Join(e.outside, "agentflow", "1.0.0")
	bin := filepath.Join(version, "agentflow")
	if body == nil {
		if err := os.MkdirAll(bin, 0o755); err != nil {
			t.Fatal(err)
		}
	} else {
		writeExec(t, bin, string(body))
	}
	if err := os.Symlink(version, filepath.Join(e.outside, "agentflow", "current")); err != nil {
		t.Fatal(err)
	}
	return map[string]string{"XDG_CACHE_HOME": e.outside}
}

// Q3: when the plugin launcher finds no checked binary, refuses the one in the
// cache, or the installed binary cannot run or fails, `hook pre-bash` blocks the
// tool call (exit 2) with the fix, and `hook stop` stays open (it never exits 2).
// Neither downloads anything.
func TestPluginLaunchPreBashFailsClosed(t *testing.T) {
	launch := repoPath("adapters/claude-code/scripts/launch")
	for _, sh := range shells(t) {
		for _, tc := range []struct {
			name string
			// fix: the launcher's own message must name the fix. A garbage file may be
			// run as a script by some shells, which then exit 2 themselves.
			fix bool
			env func(e *launcherEnv) map[string]string
		}{
			{"no binary", true, func(e *launcherEnv) map[string]string {
				return map[string]string{"HOME": filepath.Join(e.dir, "home")}
			}},
			{"no binary and no dirname", true, func(e *launcherEnv) map[string]string {
				// Only the test's own id, gh and git: no dirname, cat or any other command.
				e.path = filepath.Join(e.dir, "bin")
				return map[string]string{"HOME": filepath.Join(e.dir, "home")}
			}},
			{"refused binary", true, func(e *launcherEnv) map[string]string {
				// A cache outside every repository whose current links to a binary planted
				// in the repository: af_installed refuses it.
				e.plant(t, filepath.Join(e.repo, "planted"))
				cache := filepath.Join(e.outside, "agentflow")
				if err := os.MkdirAll(cache, 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.Symlink(filepath.Join(e.repo, "planted", "agentflow", "1.0.0"), filepath.Join(cache, "current")); err != nil {
					t.Fatal(err)
				}
				return map[string]string{"XDG_CACHE_HOME": e.outside}
			}},
			{"binary is a directory", true, func(e *launcherEnv) map[string]string {
				return e.installAt(t, nil) // exit 126
			}},
			{"garbage binary", false, func(e *launcherEnv) map[string]string {
				return e.installAt(t, []byte("\x7fELF\x02\x01\x01\x00\x00\x00garbage\x00\x00"))
			}},
			{"binary not found inside", true, func(e *launcherEnv) map[string]string {
				return e.installAt(t, []byte("#!/nonexistent/interpreter\n")) // exit 126 or 127
			}},
			{"binary fails", true, func(e *launcherEnv) map[string]string {
				return e.installAt(t, []byte("#!/bin/sh\nexit 1\n"))
			}},
		} {
			t.Run(sh+"/"+tc.name, func(t *testing.T) {
				e := newLauncherEnv(t)
				env := tc.env(e)
				out, err := e.run(t, env, "{}", sh, launch, "hook", "pre-bash", "--client", "claude")
				var exit *exec.ExitError
				if !errors.As(err, &exit) || exit.ExitCode() != 2 {
					t.Fatalf("hook pre-bash: %v, want exit 2: %s", err, out)
				}
				fix := "\"" + filepath.Dir(launch) + "/agentflow\" version"
				if tc.fix && (!strings.Contains(out, "agentflow: blocked: the pre-bash guard") || !strings.Contains(out, fix)) {
					t.Fatalf("no fix (%s) in the message: %s", fix, out)
				}
				// The launcher reaches the block with shell built-ins only.
				if strings.Contains(out, "not found") && tc.name != "binary not found inside" {
					t.Fatalf("the launcher needed a missing command: %s", out)
				}
				if tc.name == "refused binary" && !strings.Contains(out, "agentflow: not running") {
					t.Fatalf("no refusal reason: %s", out)
				}
				out, err = e.run(t, env, "{}", sh, launch, "hook", "stop", "--client", "claude")
				// Without a binary stop exits 0. An installed binary that cannot run exits
				// 126 or 127, which Claude Code also treats as open; only 2 would block.
				installed := strings.HasPrefix(tc.name, "binary") || tc.name == "garbage binary"
				if err != nil && (!installed || !errors.As(err, &exit) || exit.ExitCode() == 2) {
					t.Fatalf("hook stop: %v, want it to stay open: %s", err, out)
				}
				if e.ran() {
					t.Fatal("ran the planted binary")
				}
				if _, err := os.Stat(e.ghLog); err == nil {
					t.Fatal("tried to download a release")
				}
			})
		}
	}
}

// Q3: with a working binary, `hook pre-bash` returns its exit (0 lets the command
// run, 2 blocks it) and passes stdin, stdout and stderr through unchanged.
func TestPluginLaunchPreBashPassesThrough(t *testing.T) {
	launch := repoPath("adapters/claude-code/scripts/launch")
	const stdin = "{\"tool_input\":{\"command\":\"ls\"}}\n"
	for _, sh := range shells(t) {
		for _, code := range []int{0, 2} {
			t.Run(fmt.Sprintf("%s/exit %d", sh, code), func(t *testing.T) {
				e := newLauncherEnv(t)
				env := e.installAt(t, []byte(fmt.Sprintf("#!/bin/sh\ncat\nprintf 'guard says %%s\\n' \"$*\" >&2\nexit %d\n", code)))
				cmd := exec.Command(sh, launch, "hook", "pre-bash", "--client", "claude")
				cmd.Dir = e.repo
				cmd.Env = []string{"PATH=" + e.path, "TMPDIR=" + e.dir, "XDG_CACHE_HOME=" + env["XDG_CACHE_HOME"]}
				cmd.Stdin = strings.NewReader(stdin)
				var stdout, stderr bytes.Buffer
				cmd.Stdout, cmd.Stderr = &stdout, &stderr
				err := cmd.Run()
				got := 0
				var exit *exec.ExitError
				if errors.As(err, &exit) {
					got = exit.ExitCode()
				} else if err != nil {
					t.Fatal(err)
				}
				if got != code {
					t.Fatalf("exit %d, want %d: %s", got, code, stderr.String())
				}
				if stdout.String() != stdin {
					t.Fatalf("stdout %q, want %q", stdout.String(), stdin)
				}
				if want := "guard says hook pre-bash --client claude\n"; stderr.String() != want {
					t.Fatalf("stderr %q, want %q", stderr.String(), want)
				}
			})
		}
	}
}
