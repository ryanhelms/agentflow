package settings_test

import (
	"strings"
	"testing"

	"github.com/ryanhelms/agentflow/internal/app"
	"github.com/ryanhelms/agentflow/internal/settings"
)

// ADR "Phase 10B restrictive readings", R26: adding a harness override, or
// changing its command, args, kind or base_commands, loosens; removing one
// and changing anything else does not.
func TestOverrideEditLoosens(t *testing.T) {
	const (
		file = "ai:\n  harnesses:\n    overrides:\n      my-agent:\n        name: Mine\n        command: my-agent\n        args: [acp]\n"
		all  = "personal:ai.harnesses.overrides"
		one  = all + ".my-agent"
	)
	entry := func(change map[string]any) map[string]any {
		m := map[string]any{"name": "Mine", "command": "my-agent", "args": []string{"acp"}}
		for k, v := range change {
			m[k] = v
		}
		return m
	}
	whole := func(change map[string]any) settings.Edit {
		return set(all, map[string]any{"my-agent": entry(change)})
	}
	for name, tc := range map[string]struct {
		file    string
		edit    settings.Edit
		message string // empty: not a loosening edit
	}{
		"first entry":           {"", whole(nil), "Adds the harness override my-agent"},
		"another entry":         {file, set(all+".other", map[string]any{"command": "other"}), "Adds the harness override other"},
		"command":               {file, whole(map[string]any{"command": "their-agent"}), "Changes what the harness override my-agent starts"},
		"command by its key":    {file, set(one+".command", "their-agent"), "Changes what the harness override my-agent starts"},
		"args":                  {file, whole(map[string]any{"args": []string{"acp", "--yolo"}}), "my-agent starts"},
		"args by the entry key": {file, set(one, entry(map[string]any{"args": []string{"serve"}})), "my-agent starts"},
		"kind":                  {file, whole(map[string]any{"kind": "adapter"}), "my-agent starts"},
		"base_commands":         {file, whole(map[string]any{"base_commands": []string{"mine"}}), "my-agent starts"},
		"name only":             {file, whole(map[string]any{"name": "Renamed"}), ""},
		"min_version only":      {file, whole(map[string]any{"min_version": "1.2.3"}), ""},
		"removed":               {file, set(all, map[string]any{}), ""},
		"unset":                 {file, settings.Edit{ID: all, Op: settings.OpUnset}, ""},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t, "task-1")
			f.writePersonal(t, tc.file)
			pv, err := f.svc.Preview(t.Context(), settings.ChangeSet{Edits: []settings.Edit{tc.edit}})
			if err != nil {
				t.Fatal(err)
			}
			if pv.Status != settings.StatusOK {
				t.Fatalf("status %s: %+v", pv.Status, pv.Diagnostics)
			}
			loose := tc.message != ""
			if got := has(codes(pv), "info:loosens"); got != loose || (len(pv.Confirm) == 1) != loose {
				t.Fatalf("loosens = %v (%v, %+v), want %v", got, codes(pv), pv.Confirm, loose)
			}
			if loose && !strings.Contains(pv.Confirm[0].Message, tc.message) {
				t.Fatalf("message %q, want %q", pv.Confirm[0].Message, tc.message)
			}
		})
	}
}

// A loosening override edit still saves on the caller's own confirmation. The
// fixture's caller is an agent, so this is what `config set --yes` does.
func TestOverrideEditSavesOnceConfirmed(t *testing.T) {
	f := newFixture(t, "task-1")
	res := f.save(t, settings.ChangeSet{Edits: []settings.Edit{
		set("personal:ai.harnesses.overrides", map[string]any{"my-agent": map[string]any{"command": "my-agent"}}),
	}})
	if len(res.Changes) != 1 || !res.Changes[0].Loosens {
		t.Fatalf("changes %+v", res.Changes)
	}
	if !strings.Contains(f.personal(t), `"command": "my-agent"`) {
		t.Fatalf("not saved:\n%s", f.personal(t))
	}
}

// A loosening edit also answers to console.autonomy: under suggest, an agent
// gets the commands and no token, and nothing is written.
func TestOverrideEditAnswersToConsoleAutonomy(t *testing.T) {
	const personal = "autonomy:\n  actions:\n    console.autonomy: suggest\n"
	f := newFixture(t, "task-1")
	f.writePersonal(t, personal)
	out, err := f.svc.Save(t.Context(), settings.ChangeSet{Edits: []settings.Edit{
		set("personal:ai.harnesses.overrides", map[string]any{"my-agent": map[string]any{"command": "my-agent"}}),
	}}, "", f.app.GateOperation)
	if err != nil {
		t.Fatal(err)
	}
	if p, ok := out.(*app.Pending); !ok || p.Status != "suggest" || p.ConfirmToken != "" {
		t.Fatalf("save returned %#v", out)
	}
	if got := f.personal(t); got != personal {
		t.Errorf("the personal settings changed:\n%s", got)
	}
}
