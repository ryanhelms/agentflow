package webui

import (
	"context"
	"encoding/json"
	"path/filepath"
	"slices"
	"testing"

	"github.com/ryanhelms/agentflow/internal/ai"
	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/bus"
	"github.com/ryanhelms/agentflow/internal/config"
	"github.com/ryanhelms/agentflow/internal/harness"
)

// The ai projection (lane 7.2; ADR "Phase 7 AI projection"). One AIState
// per repository: the sessions of this repository in the daemon home's
// session store, read on every ai.session.* event of the repository, never
// from event payloads. Asks come only from the store.

const (
	aiMaxSessions  = 20
	aiMaxItems     = 200
	aiMaxItemBytes = 256 << 10
	aiMaxToolCalls = 50
)

func init() {
	projectionExtensions = append(projectionExtensions, func(r *repoEvents) Projection {
		return &aiProjection{repo: r, runtime: currentAI}
	})
}

type aiProjection struct {
	repo    *repoEvents
	runtime func() AIOptions
}

func (p *aiProjection) Name() string { return ProjectionAI }

func (p *aiProjection) Topics() []bus.Topic {
	return []bus.Topic{
		{Repo: p.repo.id, Worktree: bus.Any, Types: bus.Pattern("ai.session.**")},
		{Repo: p.repo.id, Worktree: bus.Any, Types: bus.Pattern("ai.draft.**")},
		// Phase 9: a delegation's record or session changed (published to
		// the home repository), or a compare of this repository changed.
		{Repo: p.repo.id, Worktree: bus.Any, Types: bus.Pattern("ai.delegate.**")},
		{Repo: p.repo.id, Worktree: bus.Any, Types: bus.Pattern("ai.compare.**")},
	}
}

func (p *aiProjection) Keys(e bus.Event) []ProjectionKey {
	if e.Repo == p.repo.id && bus.MatchAny(p.Topics(), e) {
		return p.AllKeys()
	}
	return nil
}

func (p *aiProjection) AllKeys() []ProjectionKey { return []ProjectionKey{{Repo: p.repo.id}} }

func (p *aiProjection) State(_ context.Context, key ProjectionKey) (json.RawMessage, error) {
	if key.Repo != p.repo.id || key.Worktree != "" {
		return jsonNull, nil
	}
	o := p.runtime()
	st := aiStateOf(o, string(p.repo.id), osHome())
	if o.Store != nil {
		if h := aisession.StoreHome(o.Store); h != "" {
			st.Delegations = aiDelegationsOf(o.Store, h, p.repo.common, osHome())
			if aiCompares != nil {
				st.Compares = aiCompares(o.Store, h, p.repo.common, osHome())
			}
		}
	}
	return json.Marshal(st)
}

// aiStateOf builds the state of repository repo from the store. A store
// that cannot be read gives no sessions.
func aiStateOf(o AIOptions, repo, home string) AIState {
	st := AIState{Sessions: []AISession{}, MaxRunning: aisession.DefaultMaxRunning, Drafts: []AIDraft{}, Features: aiFeatures(),
		Delegations: []AIDelegation{}, Compares: []AICompare{}}
	if o.MaxRunning != nil {
		st.MaxRunning = o.MaxRunning()
	}
	if o.Store == nil {
		return st
	}
	all, err := o.Store.List()
	if err != nil {
		return st
	}
	for _, s := range all {
		if s.State != aisession.StateEnded {
			st.Running++
		}
		switch {
		case s.Repo != repo:
		case s.Compare != "":
			// A compare run is shown in its compare (phase 9), not here.
		case s.IsDraft():
			// Drafts are listed apart, never among the sessions (phase 8).
			if len(st.Drafts) < aiMaxDrafts {
				st.Drafts = append(st.Drafts, aiDraftOf(o.Store, s, home))
			}
		case len(st.Sessions) < aiMaxSessions:
			st.Sessions = append(st.Sessions, aiSessionOf(o.Store, s, home))
		}
	}
	return st
}

// ---- delegations and compares (phase 9; ADR "Phase 9 AI projection") ----

const aiMaxDelegations = 20

// aiCompares builds the compares of the repository whose common git
// directory is common, from the compare records under home (lane 9.3's
// internal/aicompare, which this package does not import yet). Nil lists
// none; lane 9.3 sets it.
var aiCompares func(store aisession.Store, home, common, osHome string) []AICompare

// aiDelegationsOf lists the delegations started from the repository whose
// common git directory is common, newest first, from their records under
// home. Once a delegation has a session, its state is the session's, and
// its asks are counted from the store: the target's own (R4: shown,
// never answerable here).
func aiDelegationsOf(store aisession.Store, home, common, osHome string) []AIDelegation {
	out := []AIDelegation{}
	recs, err := aisession.ListDelegations(home)
	if err != nil {
		return out
	}
	for _, rec := range recs {
		if len(out) == aiMaxDelegations {
			break
		}
		if !sameDir(rec.Origin, common) {
			continue
		}
		start := rec.Start
		if len(start) > 12 {
			start = start[:12]
		}
		d := AIDelegation{ID: rec.ID, Target: rec.Target, Worktree: tildePath(rec.Worktree, osHome), Branch: rec.Branch, Start: start,
			Harness: rec.Harness, HarnessName: rec.HarnessName, State: string(rec.State), Code: rec.Code, StartedBy: rec.StartedBy.Kind, CreatedAt: rec.CreatedAt}
		if rec.Session != "" {
			if s, err := store.Get(rec.Session); err == nil {
				view := aiSessionOf(store, s, osHome)
				for i := range view.Asks {
					view.Asks[i].CanAllow = false // R4: answered in the target only
				}
				d.Session, d.State, d.Asks = &view, string(s.State), len(view.Asks)
				if s.Code != "" {
					d.Code = s.Code
				}
			}
		}
		out = append(out, d)
	}
	return out
}

func sameDir(a, b string) bool {
	if a == "" || b == "" {
		return false
	}
	if r, err := filepath.EvalSymlinks(a); err == nil {
		a = r
	}
	if r, err := filepath.EvalSymlinks(b); err == nil {
		b = r
	}
	return filepath.Clean(a) == filepath.Clean(b)
}

// ---- drafts (phase 8; ADR "Phase 8 AI projection and console routes") ----

const aiMaxDrafts = 20

// aiDraftOf is one draft from the store: its record, the manifest of its
// prompt item and, once finished, its draft.json. No event payload is
// read: they are never trusted.
func aiDraftOf(store aisession.Store, s aisession.Session, home string) AIDraft {
	out := AIDraft{
		Session: string(s.ID), Feature: s.Feature, Harness: s.Harness, HarnessName: s.HarnessName,
		Worktree: tildePath(s.Worktree, home), WorktreeID: s.WorktreeID, Branch: s.Branch,
		State: aiDraftState(s.State), Code: s.Code, StartedBy: s.StartedBy.Kind,
		CreatedAt: s.CreatedAt, EndedAt: s.EndedAt, Denied: s.Counters.Denied,
	}
	if first, err := store.Items(s.ID, 0, 1); err == nil && len(first) == 1 && first[0].Kind == aisession.ItemPrompt {
		var m ai.Manifest
		if json.Unmarshal([]byte(first[0].Text), &m) == nil {
			out.Manifest = &m
		}
	}
	if s.State == aisession.StateEnded {
		out.State = string(ai.DraftFailed)
		if raw, err := aisession.ReadDraft(store, s.ID); err == nil && raw != nil {
			var d ai.Draft
			if json.Unmarshal(raw, &d) == nil {
				out.Draft = &d
				out.State, out.Code, out.Warnings = string(d.State), d.Code, d.Warnings
			}
		}
	}
	return out
}

// aiDraftState is a running draft's state for the page.
func aiDraftState(s aisession.State) string {
	switch s {
	case aisession.StateStarting, aisession.StateInitializing, aisession.StateCreating:
		return "starting"
	case aisession.StateRunning, aisession.StateWaiting:
		return "running"
	case aisession.StateCancelling:
		return "cancelling"
	}
	return string(s)
}

// aiFeatureState says, per registered feature, whether the console can
// offer "Draft with AI": from the effective configuration and the harness
// state the daemon already published, never by probing. A test binary
// reads no real home unless a test replaces it.
var aiFeatureState = func() (user *config.User, published map[string]harness.PublishedState) {
	if testing.Testing() {
		return nil, nil
	}
	home, err := config.HomeDir()
	if err != nil {
		return nil, nil
	}
	u, err := config.LoadUserAt(home)
	if err != nil {
		return nil, nil
	}
	p, _ := harness.NewFileStore(home).Published()
	return u, p
}

func aiFeatures() []AIFeature {
	user, published := aiFeatureState()
	out := []AIFeature{}
	for _, f := range ai.Features() {
		id := f.ID()
		af := AIFeature{ID: string(id), Label: ai.Label(id)}
		h := ""
		if user != nil {
			h = user.AI.Features.Harness(string(id))
		}
		switch {
		case h == "":
			af.Code, af.Fix = ai.CodeFeatureOff, "Choose a harness for this feature in Settings (ai.features."+string(id)+".harness)."
		case slices.Contains(user.AI.Harnesses.Disabled, h):
			af.Harness, af.Code, af.Fix = h, aisession.RefuseNotReady, "You turned this harness off in Settings."
		default:
			af.Harness = h
			if d, ok := user.AI.Harnesses.Overrides[h]; ok {
				af.HarnessName = aisession.SanitizeLine(d.Name, 64)
			}
			if st, ok := published[h]; ok && (st.State == harness.StateNative || st.State == harness.StateAdapterInstalled) {
				af.Available = true
			} else {
				af.Code, af.Fix = aisession.RefuseNotReady, "Check the harness on the Settings page, or run agentflow ai harnesses --probe --id "+aisession.SanitizeLine(h, 64)+"."
			}
		}
		out = append(out, af)
	}
	return out
}

func aiSessionOf(store aisession.Store, s aisession.Session, home string) AISession {
	out := AISession{
		ID: string(s.ID), Harness: s.Harness, HarnessName: s.HarnessName,
		Worktree: tildePath(s.Worktree, home), WorktreeID: s.WorktreeID, Branch: s.Branch,
		State: string(s.State), Code: s.Code, StartedBy: s.StartedBy.Kind, Client: s.StartedBy.Client,
		Ceiling: s.Ceiling, Home: s.Home, CreatedAt: s.CreatedAt, EndedAt: s.EndedAt,
		Items: []AIItem{}, ToolCalls: []AIToolCall{}, ChangedFiles: s.ChangedFiles, Counters: s.Counters,
	}
	if u := s.Usage; u != nil {
		out.Usage = &AIUsage{Used: u.Used, Size: u.Size, CostAmount: u.CostAmount, CostCurrency: u.CostCurrency}
	}
	if first, err := store.Items(s.ID, 0, 1); err == nil && len(first) == 1 && first[0].Kind == aisession.ItemPrompt {
		out.Prompt = aisession.Clamp(first[0].Text, aisession.MaxPrompt)
	}
	items, truncated, _ := store.Tail(s.ID, aiMaxItems, aiMaxItemBytes)
	out.Truncated = truncated
	tools := map[string]int{} // ID -> index in out.ToolCalls
	terms := map[string]int{}
	for _, it := range items {
		out.Items = append(out.Items, AIItem{Seq: it.Seq, Time: it.Time, Kind: it.Kind, Text: it.Text, ToolCall: it.ToolCall})
		switch it.Kind {
		case aisession.ItemTool:
			var tc AIToolCall
			if json.Unmarshal(it.Data, &tc) != nil || tc.ID == "" {
				continue
			}
			if i, ok := tools[tc.ID]; ok {
				out.ToolCalls[i] = tc
			} else {
				tools[tc.ID] = len(out.ToolCalls)
				out.ToolCalls = append(out.ToolCalls, tc)
			}
		case aisession.ItemPlan:
			var plan struct {
				Entries []AIPlanEntry `json:"entries"`
			}
			if json.Unmarshal(it.Data, &plan) == nil {
				out.Plan = plan.Entries
			}
		case aisession.ItemUsage:
			if out.Usage != nil {
				var u struct {
					Reported bool `json:"cost_reported"`
				}
				if json.Unmarshal(it.Data, &u) == nil {
					out.Usage.CostReported = u.Reported
				}
			}
		case aisession.ItemTerminal:
			var t AITerminal
			if json.Unmarshal(it.Data, &t) != nil || t.ID == "" {
				continue // a denied terminal has no ID
			}
			if i, ok := terms[t.ID]; ok {
				out.Terminals[i] = t
			} else {
				terms[t.ID] = len(out.Terminals)
				out.Terminals = append(out.Terminals, t)
			}
		}
	}
	if n := len(out.ToolCalls); n > aiMaxToolCalls {
		out.ToolCalls = out.ToolCalls[n-aiMaxToolCalls:]
	}
	if s.State != aisession.StateEnded {
		asks, _ := store.Asks(s.ID)
		for _, a := range asks {
			out.Asks = append(out.Asks, aiAskOf(a))
		}
	}
	return out
}

func aiAskOf(a aisession.AskRecord) AIAsk {
	ask := AIAsk{
		ID: a.ID, Kind: string(a.Kind), ToolKind: string(a.ToolKind), Title: a.Title, Paths: a.Paths,
		Line: a.Line, Cwd: a.Cwd, EnvNames: a.EnvNames, Program: a.Program, ResolvedPaths: a.ResolvedPaths,
		Reason: a.Reason, CanAllow: a.CanAllow,
		ExpiresAt: a.ExpiresAt, Fingerprint: a.Fingerprint,
	}
	for _, e := range a.Env {
		ask.Env = append(ask.Env, AIEnv{Name: e.Name, Value: e.Value})
	}
	for _, o := range a.Options {
		ask.Options = append(ask.Options, AIOption{ID: o.OptionID, Name: o.Name, Kind: string(o.Kind)})
	}
	if d := a.Diff; d != nil {
		ask.Diff = &AIDiff{Path: d.Path, OldText: d.OldText, NewText: d.NewText, Cut: d.Cut}
	}
	return ask
}
