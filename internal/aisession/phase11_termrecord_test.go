package aisession_test

import (
	"context"
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"testing"

	"github.com/ryanhelms/agentflow/internal/acp"
	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/aisession/aisessiontest"
	"github.com/ryanhelms/agentflow/internal/config"
)

// P5.11: a terminal that has exited is no longer listed in terminals.json,
// so a reader that ends the session later never signals its PID.
func TestPhase11ExitedTerminalIsNotListed(t *testing.T) {
	skipNotUnix(t)
	bin := script(t, "quick", "exit 0\n")
	set := aisessiontest.Settings{
		Rules: map[string]config.AIRule{"quick": {Kind: config.AIRuleKindTerminal, Match: "quick", Decision: config.AIDecisionAllow}},
	}
	r := newRig(t, aisessiontest.Script{Steps: []aisessiontest.Step{
		call(acp.MethodTerminalCreate, map[string]any{"sessionId": "$SESSION", "command": "quick"}),
		call(acp.MethodTerminalWaitForExit, map[string]any{"sessionId": "$SESSION", "terminalId": "$TERMINAL"}),
	}}, set, bin)
	if s := r.run(t, person(context.Background()), "quick"); s.Code != aisession.CodeEndTurn {
		t.Fatalf("session ended %s", s.Code)
	}
	found := 0
	_ = filepath.WalkDir(r.home, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || d.Name() != "terminals.json" {
			return nil
		}
		found++
		b, _ := os.ReadFile(p)
		var list []json.RawMessage
		if err := json.Unmarshal(b, &list); err != nil || len(list) != 0 {
			t.Errorf("%s still lists %s", p, b)
		}
		return nil
	})
	if found == 0 {
		t.Fatal("no terminals.json: the terminal did not run")
	}
}
