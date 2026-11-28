package cli

import (
	"os"
	"testing"

	"github.com/ryanhelms/agentflow/internal/consolecfg"
)

// TestGoldenConfigSettings pins the output of the settings commands: config
// set (preview, confirmed save, refusal), config undo and config fields.
func TestGoldenConfigSettings(t *testing.T) {
	g := goldenConfigRepo(t)
	g.check("config_settings/set_dry_run.txt", g.run("", "config", "set", "--dry-run", "autonomy.local=auto", "approval_window=10m"))
	g.check("config_settings/set_invalid.txt", g.run("", "config", "set", "--yes", "personal:autonomy.remote=always"))
	g.check("config_settings/set_protected.txt", g.run("", "config", "set", "--yes", "--mode", "worktree", "commit.subject_max=60"))
	g.check("config_settings/set.txt", g.run("", "config", "set", "--yes", "autonomy.remote=suggest", "approval_window=10m"))
	g.check("config_settings/fields_modified.txt", g.run("", "config", "fields", "--modified"))
	g.check("config_settings/undo_json.txt", g.run("", "config", "undo", "--yes", "--json"))
	g.check("config_settings/undo_redo.txt", g.run("", "config", "undo", "--yes"))
}

// TestGoldenProviderSwitch pins what a provider switch prints: a refusal for
// a missing required setting, the removals in the preview, the confirmation
// summary and the result, and config fields and config list afterwards.
func TestGoldenProviderSwitch(t *testing.T) {
	g := goldenConfigRepo(t)
	const source = "agentflow: 1\ncommit: {require_key: false}\ntask_management:\n  provider: github-issues\n  settings:\n    repository: example/console\n    labels: [agentflow]\n"
	if err := os.WriteFile(consolecfg.MainFile, []byte(source), 0o600); err != nil {
		t.Fatal(err)
	}
	goldenGit(t, ".", "switch", "-q", "-c", "task-1")
	to := []string{"config", "set", "--mode", "worktree", "task_management.provider=jira", "task_management.settings.site=https://example.atlassian.net"}
	g.check("config_switch/needs_site.txt", g.run("", "config", "set", "--yes", "--mode", "worktree", "task_management.provider=jira"))
	g.check("config_switch/fields_before.txt", g.run("", "config", "fields", "--group", "providers.task_management"))
	g.check("config_switch/dry_run.txt", g.run("", "config", append([]string{"set", "--dry-run"}, to[2:]...)...))
	g.check("config_switch/declined.txt", g.run("n\n", to[0], to[1:]...))
	g.check("config_switch/set.txt", g.run("", "config", append([]string{"set", "--yes"}, to[2:]...)...))
	g.check("config_switch/fields_after.txt", g.run("", "config", "fields", "--group", "providers.task_management"))
	g.check("config_switch/undo.txt", g.run("", "config", "undo", "--yes"))
}
