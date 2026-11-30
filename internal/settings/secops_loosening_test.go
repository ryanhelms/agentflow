package settings_test

import (
	"slices"
	"testing"

	"github.com/ryanhelms/agentflow/internal/app"
	"github.com/ryanhelms/agentflow/internal/settings"
)

// R36 (ADR "Phase 11 restrictive readings"): turning SecOps off is a
// loosening edit. The Save review lists it, the confirmation names it, and
// under console.autonomy: suggest an agent gets no token.
func TestSecOpsOffLoosens(t *testing.T) {
	off := settings.ChangeSet{Edits: []settings.Edit{set("repo:secops.provider", "none")}}
	loosens := func(pv settings.Preview) bool {
		return slices.ContainsFunc(pv.Confirm, func(c settings.Confirmation) bool {
			return c.ID == "repo:secops.provider" && c.Reason == settings.CodeLoosens
		})
	}

	f := newFixture(t, "task-1")
	pv, err := f.svc.Preview(t.Context(), off)
	if err != nil || pv.Status != settings.StatusOK || !loosens(pv) || !has(codes(pv), "info:loosens") {
		t.Fatalf("preview %+v, %v", pv, err)
	}
	out, err := f.svc.Save(t.Context(), off, "", f.app.GateOperation)
	if p, ok := out.(*app.Pending); err != nil || !ok || p.Status != "needs_confirmation" || p.ConfirmToken == "" {
		t.Fatalf("an agent's save: %#v, %v; want needs_confirmation", out, err)
	}

	// Choosing it again does not loosen.
	f.writeRepo(t, "secops:\n  provider: none\n")
	on := settings.ChangeSet{Edits: []settings.Edit{set("repo:secops.provider", "github")}}
	if pv, err := f.svc.Preview(t.Context(), on); err != nil || loosens(pv) {
		t.Errorf("turning it on: %+v, %v", pv, err)
	}

	t.Run("under console.autonomy: suggest", func(t *testing.T) {
		f := newFixture(t, "task-1")
		f.writePersonal(t, "autonomy:\n  actions:\n    console.autonomy: suggest\n")
		out, err := f.svc.Save(t.Context(), off, "", f.app.GateOperation)
		if p, ok := out.(*app.Pending); err != nil || !ok || p.Status != "suggest" || p.ConfirmToken != "" {
			t.Fatalf("save returned %#v, %v", out, err)
		}
	})
}
