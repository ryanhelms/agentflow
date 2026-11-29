package consolecfg

import (
	"context"
	"slices"
	"testing"
)

func TestActiveOnlyListsWhatTheSelectedProvidersUse(t *testing.T) {
	root, _ := fixture(t)
	put(t, root, MainFile, "task_management: {provider: github-issues}\nconfluence: {site: \"https://acme.atlassian.net\"}\n")
	full, err := View(context.Background(), root)
	if err != nil || len(full.Problems) > 0 {
		t.Fatal(err, full.Problems)
	}
	if full.Omitted != nil || len(full.Schemas["task_management"]) < 5 || full.Core["flow_map"] == nil {
		t.Fatalf("the full list changed: %+v", full.Core)
	}
	s := full.ActiveOnly()
	if got := s.Schemas["task_management"]; len(got) != 1 || got["github-issues"].Type == "" {
		t.Errorf("task schemas %v", got)
	}
	if len(s.Schemas["knowledge_base"]) != 1 {
		t.Errorf("a role that is off lists %v", s.Schemas["knowledge_base"])
	}
	if !slices.Contains(s.Omitted.Schemas["task_management"], "jira") || !slices.Contains(s.Omitted.Core, "flow_map") {
		t.Errorf("omitted %+v", s.Omitted)
	}
	if s.Core["flow_map"] != nil || s.Core["jira"] != nil {
		t.Errorf("core still lists Jira's settings: %v", s.Core)
	}
	// The snapshot it narrowed is unchanged.
	if full.Core["flow_map"] == nil || full.Core["jira"] == nil {
		t.Errorf("ActiveOnly deleted from its input: %v", full.Core)
	}
	// A value the file sets stays, though no selected provider reads it.
	if s.Core["confluence"] == nil {
		t.Errorf("a stored value is hidden: %v", s.Core)
	}
	// The choices stay, so a switch is always possible.
	for _, role := range s.Providers.Roles {
		if len(role.Options) < 2 {
			t.Errorf("%s lists %v", role.Role, role.Options)
		}
	}
}
