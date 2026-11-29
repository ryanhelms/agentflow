package settings_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/app"
	"github.com/ryanhelms/agentflow/internal/settings"
)

// R32 (ADR "Phase 10B harness sharing"): only a person takes a harness off
// personal:ai.harnesses.disabled.

const disabledID = "personal:ai.harnesses.disabled"

func asPerson(t *testing.T) context.Context {
	return aisession.WithRequester(t.Context(), aisession.Requester{Kind: aisession.RequesterPerson, Surface: aisession.SurfaceTerminal})
}

// notPersons are the callers that are not a person. A context without a
// requester is what an MCP tool call has.
func notPersons(t *testing.T) map[string]context.Context {
	with := func(kind string) context.Context {
		return aisession.WithRequester(t.Context(), aisession.Requester{Kind: kind, Surface: aisession.SurfaceCLI})
	}
	return map[string]context.Context{
		"no requester": t.Context(),
		"an agent":     with(aisession.RequesterAgent),
		"a session":    with(aisession.RequesterSession),
	}
}

// noGate fails the test when it runs: a refusal comes before the gate, so no
// token or approval gets past it.
func noGate(t *testing.T) settings.Gate {
	return func(app.OperationGate) (*app.Pending, error) {
		t.Helper()
		t.Error("the gate ran")
		return nil, errors.New("the gate ran")
	}
}

func (f *fixture) journal(t *testing.T) string {
	t.Helper()
	b, err := os.ReadFile(f.svc.JournalPath(t.Context()))
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		t.Fatal(err)
	}
	return string(b)
}

// refusedNeedsPerson runs call, which must be refused needs_person and write
// neither the personal file nor the journal.
func (f *fixture) refusedNeedsPerson(t *testing.T, who string, call func() (any, error)) {
	t.Helper()
	file, journal := f.personal(t), f.journal(t)
	out, err := call()
	var r *app.AIRefusal
	if !errors.As(err, &r) || r.Refusal.Code != aisession.AnswerNeedsPerson {
		t.Fatalf("%s: got %#v, %v; want a needs_person refusal", who, out, err)
	}
	if f.personal(t) != file || f.journal(t) != journal {
		t.Errorf("%s: a refused call wrote the file or the journal", who)
	}
}

// asks returns the token of a call that must ask for confirmation.
func asks(t *testing.T, call func(token string) (any, error)) string {
	t.Helper()
	out, err := call("")
	p, ok := out.(*app.Pending)
	if err != nil || !ok || p.Status != "needs_confirmation" {
		t.Fatalf("got %#v, %v; want needs_confirmation", out, err)
	}
	return p.ConfirmToken
}

// saves asks, confirms and returns the applied result.
func saves(t *testing.T, call func(token string) (any, error)) settings.SaveResult {
	t.Helper()
	out, err := call(asks(t, call))
	res, ok := out.(settings.SaveResult)
	if err != nil || !ok {
		t.Fatalf("got %#v, %v; want a save", out, err)
	}
	return res
}

func (f *fixture) saving(ctx context.Context, cs settings.ChangeSet) func(string) (any, error) {
	return func(token string) (any, error) { return f.svc.Save(ctx, cs, token, f.app.GateOperation) }
}

func (f *fixture) undoing(ctx context.Context) func(string) (any, error) {
	return func(token string) (any, error) {
		return f.svc.Undo(ctx, settings.UndoRequest{}, token, f.app.GateOperation)
	}
}

func change(edits ...settings.Edit) settings.ChangeSet { return settings.ChangeSet{Edits: edits} }

func unset(id string) settings.Edit { return settings.Edit{ID: id, Op: settings.OpUnset} }

func TestEnableHarnessPersonOnly(t *testing.T) {
	const file = "ai:\n  harnesses:\n    disabled: [kimi, goose]\n    poll_interval: 30s\n"
	// Every way a change can take an ID off the list.
	for name, cs := range map[string]settings.ChangeSet{
		"a shorter list":          change(set(disabledID, []string{"goose"})),
		"an empty list":           change(set(disabledID, []string{})),
		"another ID in its place": change(set(disabledID, []string{"goose", "other"})),
		"unset the list":          change(unset(disabledID)),
		"among other edits":       change(set("personal:approval_window", "10m"), set(disabledID, []string{"kimi"})),
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t, "task-1")
			f.writePersonal(t, file)
			for who, ctx := range notPersons(t) {
				f.refusedNeedsPerson(t, who, func() (any, error) { return f.svc.Save(ctx, cs, "", noGate(t)) })
			}
			// The same change is a valid save for a person.
			saves(t, f.saving(asPerson(t), cs))
		})
	}

	// Turning more harnesses off, and every other setting, stays open.
	for name, cs := range map[string]settings.ChangeSet{
		"add an ID":              change(set(disabledID, []string{"kimi", "goose", "other"})),
		"reorder the list":       change(set(disabledID, []string{"goose", "kimi"})),
		"change another setting": change(set("personal:ai.harnesses.poll_interval", "1m")),
		"edit the repository":    {Edits: []settings.Edit{set("repo:commit.subject_max", 60)}, Repo: settings.RepoTarget{Mode: settings.RepoWorktree}},
	} {
		t.Run("an agent may "+name, func(t *testing.T) {
			f := newFixture(t, "task-1")
			f.writePersonal(t, file)
			saves(t, f.saving(t.Context(), cs))
		})
	}
}

// Undo goes through the same check as Save.
func TestEnableHarnessPersonOnlyOnUndo(t *testing.T) {
	f := newFixture(t, "task-1")
	f.writePersonal(t, "ai:\n  harnesses:\n    disabled: []\n")
	person, off := asPerson(t), change(set(disabledID, []string{"kimi"}))
	saves(t, f.saving(person, off))

	// An agent cannot undo the person's save, which would switch kimi on.
	for who, ctx := range notPersons(t) {
		f.refusedNeedsPerson(t, who, func() (any, error) { return f.svc.Undo(ctx, settings.UndoRequest{}, "", noGate(t)) })
	}
	// A token the person was given does not help an agent.
	token := asks(t, f.undoing(person))
	f.refusedNeedsPerson(t, "a person's token", func() (any, error) {
		return f.svc.Undo(t.Context(), settings.UndoRequest{}, token, noGate(t))
	})
	// The person undoes it with that token.
	out, err := f.undoing(person)(token)
	if _, ok := out.(settings.SaveResult); err != nil || !ok || strings.Contains(f.personal(t), "kimi") {
		t.Fatalf("a person's undo: %#v, %v, file %q", out, err, f.personal(t))
	}

	// An agent may undo that undo: it switches kimi off again.
	saves(t, f.undoing(t.Context()))
	if !strings.Contains(f.personal(t), "kimi") {
		t.Fatalf("redo: %q", f.personal(t))
	}

	// An agent turns goose off, and may not take its own save back.
	saves(t, f.saving(t.Context(), change(set(disabledID, []string{"kimi", "goose"}))))
	f.refusedNeedsPerson(t, "its own save", func() (any, error) {
		return f.svc.Undo(t.Context(), settings.UndoRequest{}, "", noGate(t))
	})
}

// With a personal file that does not parse, what is off is unknown: only a
// person may save.
func TestEnableHarnessPersonOnlyWhenTheFileDoesNotParse(t *testing.T) {
	for name, tc := range map[string]struct {
		file string
		cs   settings.ChangeSet
	}{
		"a repair that drops the list": {
			"ai:\n  harnesses:\n    disabled: kimi\n",
			change(set(disabledID, []string{})),
		},
		"a repair of another setting that drops the list": {
			"autonomy:\n  local: always\nai:\n  harnesses:\n    disabled: [kimi]\n",
			change(set("personal:autonomy.local", "confirm"), set(disabledID, []string{})),
		},
		"a repair that keeps the list": {
			"autonomy:\n  local: always\nai:\n  harnesses:\n    disabled: [kimi]\n",
			change(set("personal:autonomy.local", "confirm")),
		},
		"a repository edit": {
			"autonomy:\n  local: always\n",
			settings.ChangeSet{Edits: []settings.Edit{set("repo:commit.subject_max", 60)}, Repo: settings.RepoTarget{Mode: settings.RepoWorktree}},
		},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t, "task-1")
			// Written after the App opened, as under a running MCP server.
			if err := os.WriteFile(filepath.Join(f.home, "config.yml"), []byte(tc.file), 0o600); err != nil {
				t.Fatal(err)
			}
			for who, ctx := range notPersons(t) {
				f.refusedNeedsPerson(t, who, func() (any, error) { return f.svc.Save(ctx, tc.cs, "", noGate(t)) })
			}
			asks(t, f.saving(asPerson(t), tc.cs))
		})
	}
}

// The refusal shows a harness ID only when it has the shape of one.
func TestEnableHarnessRefusalHidesAnOddID(t *testing.T) {
	f := newFixture(t, "task-1")
	f.writePersonal(t, "ai:\n  harnesses:\n    disabled: [\"Odd ID; rm\"]\n")
	_, err := f.svc.Save(t.Context(), change(set(disabledID, []string{})), "", noGate(t))
	if err == nil || !strings.Contains(err.Error(), "(invalid ID)") || strings.Contains(err.Error(), "Odd") {
		t.Fatalf("refusal %v", err)
	}
}
