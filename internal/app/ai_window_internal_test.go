package app

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/ryanhelms/agentflow/internal/config"
)

func TestAccountAIWindow(t *testing.T) {
	acct, home := t.TempDir(), t.TempDir()
	accountAgentflowHome = func() (string, error) { return acct, nil }
	saved := accountAgentflowHome
	t.Cleanup(func() { accountAgentflowHome = saved })
	write := func(body string) {
		if err := os.WriteFile(filepath.Join(acct, "config.yml"), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if got := accountAIWindow(acct); got != 0 {
		t.Errorf("the account home itself: %v", got)
	}
	if got := accountAIWindow(home); got != config.DefaultApprovalWindow {
		t.Errorf("no approval_window there: %v", got)
	}
	write("approval_window: 2m\n")
	if got := accountAIWindow(home); got != 2*time.Minute {
		t.Errorf("approval_window 2m: %v", got)
	}
	write("approval_window: [\n")
	if got := accountAIWindow(home); got != config.MinApprovalWindow {
		t.Errorf("a file that does not load: %v", got)
	}
	accountAgentflowHome = func() (string, error) { return filepath.Join(acct, "missing"), nil }
	if got := accountAIWindow(home); got != 0 {
		t.Errorf("no account home: %v", got)
	}
}
