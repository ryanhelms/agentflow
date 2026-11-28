package delegate

import (
	"encoding/json"
	"os/exec"
	"strings"
	"testing"
)

// Plan.ACP is additive: a tmux plan's JSON has no acp key, and the tmux
// session name keeps its "session" key.
func TestPlanACPIsAdditive(t *testing.T) {
	b, err := json.Marshal(Plan{Status: StatusStart, Session: "agentflow-x"})
	if err != nil {
		t.Fatal(err)
	}
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatal(err)
	}
	if _, ok := m["acp"]; ok || m["session"] != "agentflow-x" {
		t.Errorf("%s", b)
	}
}

var jsonMarshal = json.Marshal

// TestDelegateImports: delegate imports internal/boundary, aisession,
// gitx and config, and never the layers above.
func TestDelegateImports(t *testing.T) {
	out, err := exec.Command("go", "list", "-deps", "-f", "{{.ImportPath}}", ".").Output()
	if err != nil {
		t.Skipf("go list: %v: the import rule is not proven", err)
	}
	for _, p := range strings.Fields(string(out)) {
		for _, bad := range []string{"/internal/app", "/internal/ai", "/internal/command", "/internal/webui", "/internal/mcpserver", "/internal/cli", "/internal/plugin", "/internal/aicompare"} {
			if strings.HasSuffix(p, bad) || (strings.Contains(p, bad+"/") && !strings.HasSuffix(p, "/internal/plugin/manifest")) {
				t.Errorf("delegate depends on %s", p)
			}
		}
	}
}
