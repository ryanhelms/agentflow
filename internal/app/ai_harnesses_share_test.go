package app

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/config"
	"github.com/ryanhelms/agentflow/internal/harness/harnessdef"
	"github.com/ryanhelms/agentflow/internal/plugin/manifest"
)

func refusalCode(err error) string {
	var r *aisession.Refusal
	if errors.As(err, &r) {
		return r.Code
	}
	return ""
}

// An export reads the layers as detection does: the person's overrides and
// enabled plugins, with a switched-off harness included.
func TestAIHarnessExportLayers(t *testing.T) {
	t.Setenv(SessionEnv, "")
	ctx := context.Background()
	user := &config.User{}
	user.AI.Harnesses.Overrides = map[string]harnessdef.Definition{
		"goose": {Name: "My goose"},
		"mine":  {Command: "mine-acp", Args: []string{"--acp"}, CredentialEnv: []string{"MINE_TOKEN"}, StatusFrom: "self"},
		"local": {Command: "/opt/tools/local-acp"},
	}
	user.AI.Harnesses.Disabled = []string{"mine"}
	a := &App{Home: t.TempDir(), User: user}
	for _, p := range []struct {
		plugin, harness string
		enabled         bool
	}{{"on", "from-on", true}, {"off", "from-off", false}} {
		err := manifest.UpdateRegistry(a.Home, func(r *manifest.Registry) error {
			in := manifest.Installed{ID: p.plugin, Version: "1.0.0", Tier: manifest.TierDeclarative}
			in.Manifest.Tier = manifest.TierDeclarative
			in.Manifest.Extensions.Harness = []manifest.HarnessEntry{{ID: p.harness, Definition: harnessdef.Definition{Command: p.harness + "-acp"}}}
			r.Plugins = append(r.Plugins, in)
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
		if user.Plugins == nil {
			user.Plugins = map[string]config.UserPlugin{}
		}
		user.Plugins[p.plugin] = config.UserPlugin{Enabled: p.enabled}
	}

	got, err := a.AIHarnessExport(ctx, "goose")
	if err != nil || got.ID != "goose" || got.Name != "My goose" || got.Command == "" || got.Version != 1 {
		t.Errorf("a registry harness with an override: %+v, %v", got, err)
	}
	got, err = a.AIHarnessExport(ctx, "mine")
	if err != nil || got.Command != "mine-acp" || !slices.Equal(got.Args, []string{"--acp"}) || len(got.Warnings) != 0 {
		t.Errorf("a switched-off harness: %+v, %v", got, err)
	}
	if b, err := got.YAML(); err != nil || strings.Contains(string(b), "MINE_TOKEN") || strings.Contains(string(b), "status") {
		t.Errorf("the export holds a sign-in field: %s (%v)", b, err)
	}
	if got, err = a.AIHarnessExport(ctx, "from-on"); err != nil || got.Command != "from-on-acp" {
		t.Errorf("an enabled plugin's harness: %+v, %v", got, err)
	}
	for id, code := range map[string]string{"from-off": "not_found", "nothing": "not_found", "local": "export_absolute"} {
		_, err := a.AIHarnessExport(ctx, id)
		if refusalCode(err) != code {
			t.Errorf("%s: %v, want %s", id, err, code)
		}
		if err != nil && strings.Contains(err.Error(), "/opt/tools") {
			t.Errorf("the refusal names the path: %v", err)
		}
	}
}

// A review writes nothing and never runs for a session.
func TestAIHarnessReview(t *testing.T) {
	t.Setenv(SessionEnv, "")
	ctx := context.Background()
	a := &App{Home: t.TempDir()}
	const file = "agentflow_harness: 1\nid: shared\ncommand: shared-acp\n"
	got, err := a.AIHarnessReview(ctx, file, map[string]bool{"other": true})
	if err != nil || got.ID != "shared" || got.Definition.Command != "shared-acp" || len(got.Problems) != 0 {
		t.Fatalf("%+v, %v", got, err)
	}
	got, err = a.AIHarnessReview(ctx, file, map[string]bool{"shared": true})
	if err != nil || len(got.Problems) != 1 || got.Problems[0].Code != harnessdef.CodeIDTaken {
		t.Errorf("a defined ID: %+v, %v", got, err)
	}
	got, err = a.AIHarnessReview(ctx, "agentflow_harness: 1\nid: My Token\ncommand: shared-acp\n", nil)
	if err != nil || got.ID != "(invalid ID)" {
		t.Errorf("an invalid ID: %+v, %v", got, err)
	}
	if _, err := a.AIHarnessReview(ctx, "nope", nil); err == nil || !strings.Contains(err.Error(), "not a shared harness file") {
		t.Errorf("not a file: %v", err)
	}

	asSession := aisession.WithRequester(ctx, aisession.Requester{Kind: aisession.RequesterSession})
	for who, run := range map[string]func() error{
		"review": func() error { _, err := a.AIHarnessReview(asSession, file, nil); return err },
		"export": func() error { _, err := a.AIHarnessExport(asSession, "goose"); return err },
		"the environment": func() error {
			t.Setenv(SessionEnv, "ais_0123456789abcdef0123456789abcdef")
			_, err := a.AIHarnessReview(ctx, file, nil)
			return err
		},
	} {
		if err := run(); refusalCode(err) != aisession.RefuseNested {
			t.Errorf("%s in a session: %v", who, err)
		}
	}
}
