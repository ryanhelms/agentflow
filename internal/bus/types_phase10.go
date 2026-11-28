package bus

// Phase 10A event types: follow-up turns (ADR, "Phase 10A events"). The
// session host (internal/aisession) produces ai.session.turn for the
// session's repository and worktree when a follow-up is queued, starts,
// ends or is dropped. Payloads carry IDs, codes and counts only: no
// prompt, record, feature data or target. No reader trusts a payload; the
// AI projection reads the queue from the store.
const (
	// TypeAISessionTurn: a follow-up turn was queued, started, ended or
	// dropped.
	TypeAISessionTurn Type = "ai.session.turn"
)

// AISessionTurn states.
const (
	TurnQueued  = "queued"
	TurnStarted = "started"
	TurnEnded   = "ended"
	TurnDropped = "dropped"
)

var phase10Types = []TypeInfo{
	{Type: TypeAISessionTurn, Scope: ScopeWorktree, Phase: 10},
}

func init() {
	for _, info := range phase10Types {
		registry[info.Type] = info
	}
}

// AISessionTurn is the payload of ai.session.turn.
type AISessionTurn struct {
	Session string `json:"session"`           // ais_...
	Turn    int    `json:"turn"`              // 2, 3, ...
	State   string `json:"state"`             // queued, started, ended, dropped
	By      string `json:"by"`                // the requester kind: person, agent
	Feature string `json:"feature,omitempty"` // a routed draft feature's ID; empty for ai send
	Code    string `json:"code,omitempty"`    // the turn's stop reason or refusal code
}
