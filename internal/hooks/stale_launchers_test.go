package hooks

import (
	"bytes"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// #141.11: the session-start hook reports stock launcher files from an
// older release, as it reports a stale workflow pin.
func TestSessionStartReportsStaleLaunchers(t *testing.T) {
	stock, err := os.ReadFile(filepath.Join("..", "setup", "testdata", "stock", "v0.54.0", ".agentflow", "bin", "agentflow"))
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	t.Chdir(dir)
	t.Setenv("AGENTFLOW_HOME", t.TempDir())
	if out, err := exec.CommandContext(t.Context(), "git", "init", "-q").CombinedOutput(); err != nil {
		t.Fatalf("git init: %s, %v", out, err)
	}
	if err := os.MkdirAll(filepath.Join(".agentflow", "bin"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(".agentflow/config.yml", []byte("task_management: {provider: none}\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if err := SessionStart(t.Context(), "test", "", &out); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(out.String(), "launcher files") {
		t.Fatalf("no launcher, yet: %s", out.String())
	}
	if err := os.WriteFile(".agentflow/bin/agentflow", stock, 0o755); err != nil { //nolint:gosec // a launcher is executable
		t.Fatal(err)
	}
	out.Reset()
	if err := SessionStart(t.Context(), "test", "", &out); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), "launcher files are from an older agentflow release: .agentflow/bin/agentflow") ||
		!strings.Contains(out.String(), "/agentflow:pin") {
		t.Fatalf("session context = %s", out.String())
	}
}
