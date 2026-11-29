package aisession

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/ryanhelms/agentflow/internal/bus"
)

// The host's side of follow-up turns (ADR "Phase 10A follow-up turns").

// turnPoll is how often an idle session looks for a queued turn.
var turnPoll = 100 * time.Millisecond

// followUps runs queued turns after a turn that ended with end_turn, on
// the same harness process and ACP session, and returns the session's end
// code. Only an ai run session takes follow-ups: a draft, a delegated
// session and a compare run end after their one turn, as before.
func (h *host) followUps(ctx context.Context, code string) string {
	h.mu.Lock()
	kind := h.sess.Kind
	h.mu.Unlock()
	if h.draft || kind != "" {
		return code
	}
	for code == CodeEndTurn {
		f, text, stop := h.nextTurn(ctx)
		if stop != "" {
			return stop
		}
		code = h.runTurn(ctx, f, text)
	}
	return code
}

// nextTurn waits for the next queued turn: at once when one is queued,
// otherwise in state idle for up to ai.sessions.stay. It returns a stop
// code instead when the session ends: end_turn when the wait is over (the
// queue is then closed under the store lock), cancelled on ai cancel,
// exited when the harness went away.
func (h *host) nextTurn(ctx context.Context) (FollowUp, string, string) {
	stay := time.Duration(0)
	if h.user != nil {
		stay = h.user.AI.Sessions.EffectiveStay()
	}
	until := h.now().Add(stay)
	t := time.NewTicker(turnPoll)
	defer t.Stop()
	for {
		over := !h.now().Before(until)
		f, text, ok, err := h.st.dequeue(h.id, over)
		switch {
		case errors.Is(err, errBadTurn):
			h.ev.turn(ctx, h.id, f, bus.TurnDropped, CodeProtocol)
			continue
		case err != nil:
			return FollowUp{}, "", CodeHostLost
		case ok:
			return f, text, ""
		case over:
			return FollowUp{}, "", CodeEndTurn
		}
		if h.state() == StateRunning {
			h.transition(ctx, StateIdle, "", nil)
		}
		if h.st.CancelRequested(h.id) {
			h.cancel(ctx, CodeCancelled)
			return FollowUp{}, "", CodeCancelled
		}
		select {
		case <-ctx.Done():
			return FollowUp{}, "", CodeHostLost
		case <-h.proc.Exited():
			return FollowUp{}, "", CodeExited
		case <-t.C:
		}
	}
}

// runTurn runs one follow-up turn and returns its end code.
func (h *host) runTurn(ctx context.Context, f FollowUp, text string) string {
	h.mu.Lock()
	h.turn = f.Turn
	starter, ceiling := h.sess.StartedBy, h.sess.Ceiling
	h.mu.Unlock()
	// R28: a turn from someone other than the starter raises the ceiling
	// to the stricter of the two from this turn on. It is never lowered.
	if f.By.Kind != starter.Kind && ceiling != CeilingConfirm {
		h.raiseCeiling(ctx, f.Turn)
	}
	h.record(ctx, Item{Kind: ItemPrompt, Text: Sanitize(f.Record, MaxItemText), Data: dataOf(map[string]any{
		"turn": f.Turn, "by": requesterKind(f.By.Kind), "untrusted": f.Untrusted, "feature": SanitizeLine(f.Feature, 32),
	})})
	if f.Feature != "" {
		h.mu.Lock()
		turn := f
		h.turnDraft = &turn
		h.answer.Reset()
		h.overflow = false
		h.mu.Unlock()
	}
	h.touch()
	if h.state() == StateIdle {
		h.transition(ctx, StateRunning, "", nil)
	}
	h.ev.turn(ctx, h.id, f, bus.TurnStarted, "")
	code := h.prompt(ctx, h.now(), text)
	if f.Feature != "" {
		code = h.finishTurnDraft(ctx, f, code)
	}
	h.ev.turn(ctx, h.id, f, bus.TurnEnded, code)
	return code
}

// raiseCeiling sets the confirm ceiling for the rest of the session: the
// chain is rebuilt with it and session.json records it.
func (h *host) raiseCeiling(ctx context.Context, turn int) {
	h.mu.Lock()
	h.chainCfg.Ceiling = CeilingConfirm
	h.chain = h.makeChain(h.chainCfg)
	h.mu.Unlock()
	h.transition(ctx, "", "", func(s *Session) { s.Ceiling = CeilingConfirm })
	h.record(ctx, Item{Kind: ItemInfo,
		Text: fmt.Sprintf("Turn %d came from someone other than the person or agent who started the session: from this turn on, every write and command asks.", turn),
		Data: dataOf(map[string]any{"ceiling": CeilingConfirm, "turn": turn})})
}

// collectingTurn reports whether a routed draft turn is running: its agent
// message text is collected for draft.json, not kept in the transcript.
func (h *host) collectingTurn() bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.turnDraft != nil
}

// finishTurnDraft writes turns/<n>/draft.json from the turn's answer with
// the pure Options.FinishDraft, and publishes ai.draft.finished with the
// turn, before the next turn. It applies nothing. An answer past
// MaxDraftAnswer ends the session answer_too_large.
func (h *host) finishTurnDraft(ctx context.Context, f FollowUp, code string) string {
	h.mu.Lock()
	answer, overflow := h.answer.String(), h.overflow
	h.turnDraft = nil
	h.answer.Reset()
	h.mu.Unlock()
	if overflow {
		code = CodeAnswerTooLarge
	}
	if b, c, ok := h.draftDoc(f.Feature, f.Targets, code, answer, nil, f.Turn); ok {
		if err := h.st.writeTurnDraft(h.id, f.Turn, b); err == nil {
			h.draftFinished(ctx, c, f.Turn)
		}
	}
	return code
}
