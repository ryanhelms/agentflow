package acptest

import (
	"context"
	"fmt"
	"strings"

	"github.com/ryanhelms/agentflow/internal/acp"
)

// Phase 10A follow-up turns (ADR "Phase 10A fake agent and test guard").

// MultiTurnPrefix starts the message a multi-turn session sends for a
// prompt that is not a draft: "Turn <n> done." with n counted from 1.
const MultiTurnPrefix = "Turn "

// MultiTurn is --mode=multi-turn: it answers every session/prompt on the
// same session with one agent message naming the turn, then end_turn. On a
// prompt that holds a draft line ("agentflow-draft v1 feature=<id>") it
// plays the phase 8 valid draft answer for that feature instead. Each
// prompt is logged, as every request is.
func MultiTurn() *SessionScript { return &SessionScript{MultiTurn: true} }

// MultiTurnAnswer is the message the multi-turn mode sends for turn n and
// prompt.
func MultiTurnAnswer(n int, prompt string) string {
	if i := strings.Index(prompt, DraftPromptPrefix); i >= 0 {
		return DraftAnswer(DraftValid, prompt[i:])
	}
	return fmt.Sprintf("%s%d done.", MultiTurnPrefix, n)
}

// multiTurn plays one turn of a MultiTurn script.
func (p *player) multiTurn(ctx context.Context) acp.PromptResponse {
	p.mu.Lock()
	p.turns++
	n, prompt := p.turns, p.prompt
	p.mu.Unlock()
	for _, c := range DraftChunks(MultiTurnAnswer(n, prompt)) {
		p.notifyUpdate(ctx, chunk(c).Update)
	}
	if p.isCancelled() {
		return acp.PromptResponse{StopReason: acp.StopCancelled}
	}
	return acp.PromptResponse{StopReason: acp.StopEndTurn}
}

func init() {
	SessionModeScripts["multi-turn"] = MultiTurn
}
