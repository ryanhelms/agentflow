package policy

import (
	"strings"
	"time"

	"github.com/ryanhelms/agentflow/internal/config"
)

// CheckPromotion holds an agent's release PR for human review. It can only
// be resumed using the operation ID after the review is recorded.
func (g *Gate) CheckPromotion(summary any, id string) (Decision, error) {
	return g.checkActionsUntil(Remote, "promote", nil, summary, id, true, false, true, time.Time{})
}

// ReviewPromotion checks the exact held promotion against the snapshot shown
// to the developer. The CLI verifies the reviewer is at a standalone terminal
// and prompts before passing a decision. This path never returns a bearer.
func (g *Gate) ReviewPromotion(id string, summary any, decision string) (Approval, error) {
	if g.Client != "cli" {
		return Approval{}, ErrNotRequester
	}
	digest, err := g.fingerprint(Remote, "promote", nil, summary)
	if err != nil {
		return Approval{}, err
	}
	var r approvalRecord
	err = g.locked(func() error {
		var err error
		if r, err = g.load(id); err != nil {
			return err
		}
		if r.Action != "promote" || r.Class != Remote || !r.HumanReview || r.Fingerprint != digest {
			return ErrChanged
		}
		if err := g.refresh(&r); err != nil {
			return err
		}
		if err := stateError(r.State); err != nil {
			return err
		}
		if r.State != pending {
			return ErrNotPending
		}
		switch decision {
		case "":
			return nil
		case "approve":
			if g.Explain(Remote, "promote", nil, true).Level != config.Confirm {
				return ErrChanged
			}
			return g.change(&r, approved)
		case "decline":
			return g.change(&r, cancelled)
		default:
			return ErrToken
		}
	})
	return r.Approval, err
}

// reviewsPromotion protects the developer's side of the workflow in managed
// shells. Requesting approval and resuming an approved ID are separate.
func reviewsPromotion(cmd string) bool {
	for _, args := range agentflowInvocations(cmd) {
		if len(args) == 0 || args[0] != "promote" {
			continue
		}
		for _, arg := range args[1:] {
			if arg == "--" {
				break
			}
			name, _, _ := strings.Cut(arg, "=")
			if name == "-approve" || name == "--approve" {
				return true
			}
		}
	}
	return false
}
