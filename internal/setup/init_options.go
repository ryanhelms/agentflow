package setup

import (
	"bytes"
	"encoding/json"
	"os"
	"regexp"
	"strconv"

	"gopkg.in/yaml.v3"
)

// InitOptions are the choices `agentflow init` applies to a repository.
type InitOptions struct {
	// Force overwrites existing template files.
	Force bool
	// Providers is the provider selection prepared for .agentflow/config.yml,
	// or nil. Init writes it with the template, before anything else can fail.
	Providers *ProviderEdit
}

// ProviderEdit changes .agentflow/config.yml from Before to After.
type ProviderEdit struct {
	Before, After []byte
}

// providerFiles are template files that only one provider uses: Init writes
// them only when that provider is selected.
var providerFiles = map[string]struct{ role, provider string }{
	".jira/config.yml":    {"task_management", "jira"},
	"docs/confluence.yml": {"knowledge_base", "confluence"},
}

// selectedProviders returns the provider of each role that the configuration
// selects. A legacy top-level jira or confluence block selects that provider.
func selectedProviders(config []byte) map[string]string {
	var file map[string]any
	_ = yaml.Unmarshal(config, &file)
	out := map[string]string{}
	for _, role := range []string{"task_management", "knowledge_base"} {
		if m, ok := file[role].(map[string]any); ok {
			if id, ok := m["provider"].(string); ok {
				out[role] = id
			}
		}
	}
	if _, ok := file["jira"]; ok && out["task_management"] == "" {
		out["task_management"] = "jira"
	}
	if _, ok := file["confluence"]; ok && out["knowledge_base"] == "" {
		out["knowledge_base"] = "confluence"
	}
	return out
}

var (
	testCmdRe = regexp.MustCompile(`(?m)^(\s*test_cmd:).*$`)
	lintCmdRe = regexp.MustCompile(`(?m)^(\s*lint_cmd:).*$`)
)

// withCommands sets policy.test_cmd and policy.lint_cmd in the configuration
// to the commands detected in the repository, or to "" when there are none.
func withCommands(root *os.Root, config []byte) []byte {
	test, lint := detectCommands(root)
	config = testCmdRe.ReplaceAll(config, []byte("${1} "+yamlCommand(test, "the command that runs the tests")))
	return lintCmdRe.ReplaceAll(config, []byte("${1} "+yamlCommand(lint, "the command that runs the linters")))
}

var plainCommandRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9 ./_=-]*$`)

func yamlCommand(cmd, what string) string {
	switch {
	case cmd == "":
		return `""                    # none detected; set ` + what
	case plainCommandRe.MatchString(cmd):
		return cmd
	}
	return strconv.Quote(cmd)
}

var (
	makeTestRe = regexp.MustCompile(`(?m)^test\s*:`)
	makeLintRe = regexp.MustCompile(`(?m)^lint\s*:`)
)

// detectCommands finds the commands that run the repository's tests and
// linters: Makefile targets, then package.json scripts, then the Go or Rust
// toolchain. A command it cannot find is "".
func detectCommands(root *os.Root) (test, lint string) {
	read := func(name string) []byte {
		b, err := readProjectFile(root, name)
		if err != nil {
			return nil
		}
		return b
	}
	has := func(name string) bool { return read(name) != nil }
	var makefile []byte
	for _, name := range []string{"GNUmakefile", "makefile", "Makefile"} {
		if b := read(name); b != nil {
			makefile = b
			break
		}
	}
	if makeTestRe.Match(makefile) {
		test = "make test"
	}
	if makeLintRe.Match(makefile) {
		lint = "make lint"
	}
	if pkg := read("package.json"); pkg != nil {
		var p struct {
			Scripts map[string]string `json:"scripts"`
		}
		_ = json.Unmarshal(pkg, &p)
		pm := "npm"
		switch {
		case has("pnpm-lock.yaml"):
			pm = "pnpm"
		case has("yarn.lock"):
			pm = "yarn"
		case has("bun.lock"), has("bun.lockb"):
			pm = "bun"
		}
		if s := p.Scripts["test"]; test == "" && s != "" && !bytes.Contains([]byte(s), []byte("no test specified")) {
			test = pm + " run test"
			if pm == "npm" {
				test = "npm test"
			}
		}
		for _, name := range []string{"lint", "typecheck", "check"} {
			if lint == "" && p.Scripts[name] != "" {
				lint = pm + " run " + name
			}
		}
	}
	if has("go.mod") {
		if test == "" {
			test = "go test ./..."
		}
		if lint == "" {
			lint = "go vet ./..."
			if has(".golangci.yml") || has(".golangci.yaml") {
				lint = "golangci-lint run"
			}
		}
	}
	if has("Cargo.toml") {
		if test == "" {
			test = "cargo test"
		}
		if lint == "" {
			lint = "cargo clippy"
		}
	}
	return test, lint
}
