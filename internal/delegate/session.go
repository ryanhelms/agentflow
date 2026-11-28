package delegate

import (
	"context"
	"errors"
	"time"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/boundary"
	"github.com/ryanhelms/agentflow/internal/config"
	"github.com/ryanhelms/agentflow/internal/gitx"
)

// Delegation over ACP (ADR "Phase 9 delegate over ACP"). With
// Request.Harness set, app.Delegate calls BuildSession instead of Build: it
// plans a new delegate/<id> worktree of a target the person listed in
// worktree.checkouts, created through gitx.PlanSafeAdd, and a phase 7
// session there with the confirm ceiling. The plan is Plan.ACP, with
// status StatusSession, then StatusSessionStarted.
//
// Lane 9.1 lands these declarations first. Until it implements them,
// BuildSession and ApplySession return ErrSessionNotImplemented and plan,
// write and start nothing.

// Statuses of an ACP delegation (Plan.Status).
const (
	// StatusSession plans an ACP session in a new worktree of the target.
	StatusSession = "session"
	// StatusSessionStarted reports a delegation whose session started.
	StatusSessionStarted = "session_started"
)

// DelegationIDPrefix starts every delegation ID: "aid_" and 16 hex.
const DelegationIDPrefix = "aid_"

// CodeUsage refuses --agent or --start with --harness. The other refusal
// codes of an ACP delegation are aisession's (nested, target_not_listed
// and the rest) and gitx's (git_include and the rest).
const CodeUsage = "usage"

// SessionPlan is the confirmation summary of an ACP delegation. It hashes
// the same on the preview and on the confirmed call: no time, no random part.
type SessionPlan struct {
	Delegation   string         `json:"delegation"` // "aid_" + the first 16 hex of SHA-256(home common, target common, start, harness, message)
	Target       string         `json:"target"`     // the worktree.checkouts name
	Checkout     string         `json:"checkout"`   // "~/..."
	StartRef     string         `json:"start_ref"`  // origin/<default>, else <default>; never fetched
	Start        string         `json:"start"`      // its full SHA
	StartDate    time.Time      `json:"start_date"` // its committer date, so a stale base shows
	Worktree     string         `json:"worktree"`   // <personal worktree root>/<target>/delegate/<id>, "~/..."
	Branch       string         `json:"branch"`     // delegate/<id>
	Git          gitx.SafePlan  `json:"git"`
	AI           aisession.Plan `json:"ai"`            // harness, env names, ceiling (always confirm), limits, MCP, prompt
	ControlFiles []string       `json:"control_files"` // every control file at Start: the harness loads them
	Keep         string         `json:"keep"`          // fixed text: kept until agentflow ai discard <id>
}

// Starter starts the delegated session. app.Delegate passes in the
// aisession.Manager's Start, so this package never imports the layers above.
type Starter func(ctx context.Context, r aisession.StartRequest) (aisession.Session, error)

// SessionDeps is what BuildSession and ApplySession need from app.Delegate.
type SessionDeps struct {
	// Home is the agentflow home the session runs under.
	Home string
	// User is the person's layer; Account is the OS account's own layer
	// when AGENTFLOW_HOME names another home, else nil (R2, R9).
	User, Account *config.User
	// Prepare runs the phase 7 session checks against the target worktree
	// as it will be (aisession.Manager.Prepare).
	Prepare func(ctx context.Context, r aisession.StartRequest) (aisession.Plan, error)
	// Start starts the session, always detached.
	Start Starter
}

// ErrSessionNotImplemented is what BuildSession and ApplySession return
// until lane 9.1 implements them. Nothing is planned, written or started.
var ErrSessionNotImplemented = errors.New("delegate: delegating over ACP (--harness) is not implemented in this build")

// BuildSession plans an ACP delegation from home, whose worktree from is
// the starting process's own directory, to the target req.Repo names in the
// person's worktree.checkouts. It runs the checks of "Phase 9 delegate over
// ACP" in order and writes nothing.
func BuildSession(ctx context.Context, home boundary.Repo, from string, req Request, d SessionDeps) (*Plan, error) {
	return nil, ErrSessionNotImplemented
}

// ApplySession plans again, writes the delegation record, creates the
// worktree with gitx.ApplySafeAdd and starts the session with d.Start.
func ApplySession(ctx context.Context, p *Plan, d SessionDeps) (*Plan, error) {
	return p, ErrSessionNotImplemented
}
