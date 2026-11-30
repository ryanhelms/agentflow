package ops

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"strings"

	"github.com/ryanhelms/agentflow/internal/app"
	"github.com/ryanhelms/agentflow/internal/command"
	"github.com/ryanhelms/agentflow/internal/policy"
)

type promoteIn struct {
	From         string `json:"from,omitempty"`
	To           string `json:"to,omitempty"`
	DryRun       bool   `json:"dry_run,omitempty"`
	ConfirmToken string `json:"confirm_token,omitempty"`
	ReviewID     string `json:"review_id,omitempty"`
	Decision     string `json:"decision,omitempty"`
	Bootstrap    bool   `json:"bootstrap,omitempty"`
	yes          bool
}

func init() {
	command.Register(command.Spec[promoteIn, any]{
		Name:    "promote",
		CLIPath: []string{"promote"},
		CLI: &command.CLI[promoteIn]{
			Flags: func(fs *flag.FlagSet, in *promoteIn) {
				fs.StringVar(&in.From, "from", "", "integration branch (default: origin's default branch, or develop)")
				fs.StringVar(&in.To, "to", "main", "release branch")
				fs.BoolVar(&in.DryRun, "dry-run", false, "show the PR without opening it")
				fs.BoolVar(&in.yes, "yes", false, "skip the prompt for a developer's own promotion")
				fs.StringVar(&in.ConfirmToken, "confirm-token", "", "resume an approved agent promotion by operation ID")
				fs.StringVar(&in.ReviewID, "approve", "", "review an agent's exact promotion request by operation ID")
				fs.BoolVar(&in.Bootstrap, "bootstrap", false, "explicitly review a first promotion into a release branch without repository policy")
			},
			// The legacy command ignored positional arguments.
			Args:    func(*promoteIn, []string) error { return nil },
			Run:     runPromotion,
			Usage:   "  promote [--from develop] [--to main] [--dry-run] [--yes] [--approve ID [--bootstrap] | --confirm-token ID]\n                                 preview or open a release PR; agents require repository opt-in and developer approval",
			Section: command.SectionWork,
			Order:   2800,
		},
		Policy: command.Policy{Class: policy.Remote, Action: "promote"},
		// A promotion belongs to the repository, not to the worktree that ran it.
		Events: command.ScopeRepo,
		Token: func(in *promoteIn) *string {
			if in.ReviewID != "" {
				return &in.ReviewID
			}
			return &in.ConfirmToken
		},
		DryRun: func(in promoteIn) bool { return in.DryRun || in.ReviewID != "" && in.Decision == "" },
		Describe: func(in promoteIn) command.Detail {
			return command.Detail{Subject: "promote to " + in.To, Branch: in.To}
		},
		Run: func(ctx context.Context, a *app.App, in promoteIn) (any, error) {
			if in.ReviewID != "" {
				return a.ReviewAgentPromotion(ctx, in.From, in.To, in.ReviewID, in.Decision, in.Bootstrap)
			}
			return a.Promote(ctx, in.From, in.To, in.DryRun, in.ConfirmToken, nil)
		},
	})
}

func runPromotion(ctx context.Context, call command.CLICall[promoteIn], in promoteIn) error {
	if in.ReviewID != "" {
		if in.ConfirmToken != "" || in.DryRun {
			return errors.New("--approve cannot be combined with --confirm-token or --dry-run")
		}
		return reviewPromotion(ctx, call, in)
	}
	if in.Bootstrap {
		return errors.New("--bootstrap is only valid with --approve ID")
	}
	if in.ConfirmToken != "" {
		id, valid := policy.OperationIDOf(in.ConfirmToken)
		if in.DryRun || !valid || id != in.ConfirmToken || app.AgentEnvironment() == "" {
			return errors.New("--confirm-token requires an approved promotion operation ID from an agent session")
		}
	}
	if in.DryRun || app.AgentEnvironment() != "" {
		return call.Env.Print(call.Invoke(ctx, in))
	}
	return call.Env.Confirm(in.yes, func(token string) (any, error) {
		in.ConfirmToken = token
		return call.Invoke(ctx, in)
	})
}

func reviewPromotion(ctx context.Context, call command.CLICall[promoteIn], in promoteIn) error {
	const action = "promote --approve"
	if err := requirePerson(action, "authorizes a release pull request"); err != nil {
		return err
	}
	ignoredYes(in.yes, action)
	preview, err := call.Invoke(ctx, in)
	if err != nil {
		return err
	}
	summary, err := json.MarshalIndent(preview, "", "  ")
	if err != nil {
		return err
	}
	if _, err := fmt.Fprintln(os.Stderr, string(summary)); err != nil {
		return err
	}
	in.Decision = "decline"
	if in.Bootstrap {
		// This extra authorization is deliberately distinct from a routine y.
		phrase := "bootstrap " + in.ReviewID
		if ask(os.Stdin, fmt.Sprintf("Authorize this one bootstrap PR? Type %q to approve: ", phrase)) == phrase {
			in.Decision = "approve"
		}
	} else {
		switch strings.ToLower(ask(os.Stdin, "Approve this exact release pull request? [y/N]: ")) {
		case "y", "yes":
			in.Decision = "approve"
		}
	}
	return call.Env.Print(call.Invoke(ctx, in))
}
