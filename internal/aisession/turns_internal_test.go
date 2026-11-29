package aisession

import (
	"testing"
	"time"

	"github.com/ryanhelms/agentflow/internal/config"
)

// The account layer takes the lower stay and max_turns (phase 10A).
func TestFollowUpAccountLayer(t *testing.T) {
	var u, a config.User
	stay, long := time.Minute, time.Hour
	five, twenty := 5, 20
	u.AI.Sessions.Stay, u.AI.Sessions.MaxTurns = &long, &twenty
	a.AI.Sessions.Stay, a.AI.Sessions.MaxTurns = &stay, &five
	got := strictest(&u, &a)
	if got.AI.Sessions.EffectiveStay() != stay || got.AI.Sessions.EffectiveMaxTurns() != five {
		t.Errorf("stay %s, max_turns %d", got.AI.Sessions.EffectiveStay(), got.AI.Sessions.EffectiveMaxTurns())
	}
}
