package bus

// Harness install event types (ADR, "Harness fixes a person runs"). Only
// the console daemon produces them, on its own bus, in GlobalRepo, when a
// person installs a harness from the Harnesses page. Neither is a socket
// type (notifysock.Allowed), so no other process can forge one. Payloads
// carry the harness ID, a status, a code and a count: no command, no path
// and no output text. The output stays in the daemon's memory, and the
// harnesses projection reads it from there.
const (
	// TypeHarnessFixChanged: an install started or ended.
	TypeHarnessFixChanged Type = "harness.fix.changed"
	// TypeHarnessFixOutput: the install printed more lines. Transient; at
	// most 4 a second (coalesced).
	TypeHarnessFixOutput Type = "harness.fix.output"
)

// HarnessFixChanged statuses.
const (
	HarnessFixRunning   = "running"
	HarnessFixInstalled = "installed"
	HarnessFixFailed    = "failed"
	HarnessFixCancelled = "cancelled"
	// HarnessFixDismissed: the person closed the ended install's report.
	HarnessFixDismissed = "dismissed"
)

var harnessFixTypes = []TypeInfo{
	{Type: TypeHarnessFixChanged, Scope: ScopeRepo, Phase: 12, Global: GlobalOnly},
	{Type: TypeHarnessFixOutput, Scope: ScopeRepo, Transient: true, Phase: 12, Global: GlobalOnly},
}

func init() {
	for _, info := range harnessFixTypes {
		registry[info.Type] = info
	}
}

// HarnessFixChanged is the payload of harness.fix.changed.
type HarnessFixChanged struct {
	Harness string `json:"harness"` // definition ID
	Status  string `json:"status"`  // running, installed, failed, cancelled, dismissed
	Code    string `json:"code,omitempty"`
}

// HarnessFixOutput is the payload of harness.fix.output: Lines is how many
// lines the install has printed so far.
type HarnessFixOutput struct {
	Harness string `json:"harness"`
	Lines   int    `json:"lines"`
}
