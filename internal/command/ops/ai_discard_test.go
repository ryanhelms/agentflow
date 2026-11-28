package ops_test

import (
	"testing"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/app"
)

// ai discard is a person's at a terminal: an agent environment, a session
// or a non-terminal is refused needs_person before the repository is
// opened, and --yes changes nothing.
func TestAIDiscardNeedsPerson(t *testing.T) {
	for name, set := range map[string]func(t *testing.T){
		"agent":       func(t *testing.T) { terminal(t, true); t.Setenv("CLAUDECODE", "1") },
		"no terminal": func(t *testing.T) { person(t); terminal(t, false) },
		"session": func(t *testing.T) {
			person(t)
			t.Setenv(app.SessionEnv, "ais_0123456789abcdef0123456789abcdef")
		},
	} {
		t.Run(name, func(t *testing.T) {
			set(t)
			for _, args := range [][]string{{"ai", "discard", "aid_0123456789abcdef"}, {"ai", "discard", "--yes", "aic_0123456789abcdef"}} {
				if code, _ := aiCode(t, aiVerb(t, args...)); code != aisession.AnswerNeedsPerson {
					t.Errorf("%v: %s", args, code)
				}
			}
		})
	}
}
