//go:build darwin || linux

package gh

import (
	"os"
	"path/filepath"
	"testing"
)

// endlessCLI is a gh that prints head (printf escapes allowed) and then
// unit for ever, until agentflow ends it.
func endlessCLI(t *testing.T, head, unit string) *Client {
	t.Helper()
	dir := t.TempDir()
	command := filepath.Join(dir, "gh")
	const script = `#!/bin/sh
printf "$AGENTFLOW_GH_HEAD"
while :; do printf '%s' "$AGENTFLOW_GH_UNIT$AGENTFLOW_GH_UNIT$AGENTFLOW_GH_UNIT$AGENTFLOW_GH_UNIT" || exit 0; done
`
	if err := os.WriteFile(command, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("AGENTFLOW_GH_HEAD", head)
	t.Setenv("AGENTFLOW_GH_UNIT", unit)
	return NewCLI(command, dir, "github.com")
}
