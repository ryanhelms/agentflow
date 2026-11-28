package bus

// Phase 9 event types: delegations and compares (ADR, "Phase 9 events").
// ai.delegate.changed goes to the home repository's store (through
// notifysock.Deliver): its record is written, its session starts, each
// session transition, failed and discarded. ai.compare.changed goes to the
// starting worktree: each compare state change and each run's finish.
// Payloads carry IDs, codes and counts only: no task, prompt, path,
// harness name, diff or test output. No reader trusts a payload; the AI
// projection reads the records from the store.
const (
	// TypeAIDelegateChanged: a delegation's record or session changed.
	TypeAIDelegateChanged Type = "ai.delegate.changed"
	// TypeAICompareChanged: a compare's state changed or one run finished.
	TypeAICompareChanged Type = "ai.compare.changed"
)

var phase9Types = []TypeInfo{
	{Type: TypeAIDelegateChanged, Scope: ScopeRepo, Phase: 9},
	{Type: TypeAICompareChanged, Scope: ScopeWorktree, Phase: 9},
}

func init() {
	for _, info := range phase9Types {
		registry[info.Type] = info
	}
}

// AIDelegateChanged is the payload of ai.delegate.changed.
type AIDelegateChanged struct {
	Delegation string `json:"delegation"`        // aid_...
	Session    string `json:"session,omitempty"` // ais_..., once started
	State      string `json:"state"`             // creating, failed, started, discarded, or the session's state
	Code       string `json:"code,omitempty"`
}

// AICompareChanged is the payload of ai.compare.changed: the compare's
// state and its runs' counts.
type AICompareChanged struct {
	Compare string `json:"compare"` // aic_...
	State   string `json:"state"`   // creating, running, ended, testing, done, failed, cancelled, discarded
	Code    string `json:"code,omitempty"`
	Runs    int    `json:"runs"`
	Ended   int    `json:"ended"`
	Passed  int    `json:"passed"`
	Failed  int    `json:"failed"`
}
