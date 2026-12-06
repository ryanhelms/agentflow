package ops

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"strings"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/app"
	"github.com/ryanhelms/agentflow/internal/command"
	"github.com/ryanhelms/agentflow/internal/harness"
	"github.com/ryanhelms/agentflow/internal/hooks"
	"github.com/ryanhelms/agentflow/internal/policy"
)

// ai harnesses fix (ADR "Harness fixes a person runs"): installs one
// harness with the package manager and the pinned package of its registry
// entry, into agentflow's own tools folder. Only a person starts it: this
// command at their own terminal, or Install on the console's Harnesses
// page, which invokes the same Spec. No tool exists, and the never-list
// keeps agents from running the command.

type aiHarnessFixIn struct {
	ID string `json:"id"`
	// Command is the command line the person was shown and agreed to. The
	// install is refused when it is not what would run now.
	Command string `json:"command"`
	// Command-line only.
	yes, asJSON bool
}

var aiHarnessFixSpec = command.Spec[aiHarnessFixIn, app.HarnessFixResult]{
	Name:    "ai.harnesses.fix",
	CLIPath: []string{"ai", "harnesses", "fix"},
	CLI: &command.CLI[aiHarnessFixIn]{
		Flags: func(fs *flag.FlagSet, in *aiHarnessFixIn) {
			fs.BoolVar(&in.yes, "yes", false, "skip the question")
			fs.BoolVar(&in.asJSON, "json", false, "print the result as JSON")
		},
		Args: func(in *aiHarnessFixIn, args []string) error {
			if len(args) != 1 {
				return errors.New("usage: agentflow ai harnesses fix ID [--yes] [--json]")
			}
			in.ID = args[0]
			// Refused before the repository is opened.
			return harnessFixAtTerminal(in.ID)
		},
		Interspersed: true,
		Run:          runAIHarnessFix,
		Usage:        "  ai harnesses fix ID [--yes] [--json]\n                                 install a harness that is not installed, from its pinned registry\n                                 package; only you, in your own terminal",
		Section:      command.SectionWork,
		Order:        4051,
	},
	// Person rules, not an autonomy action: the person's yes, or their
	// Install click in the console, is the confirmation, so the Invoker
	// gates nothing and writes the audit line.
	Policy: command.Policy{Class: policy.Local, Action: "ai.harnesses.fix", Gate: command.GateNone, AuditByInvoker: true},
	Events: command.ScopeWorktree,
	Validate: func(in aiHarnessFixIn) error {
		if !harnessIDRe.MatchString(in.ID) {
			return fmt.Errorf("invalid harness ID %q: use lowercase letters, digits and hyphens", in.ID)
		}
		return nil
	},
	// The subject names the harness ID only.
	Describe: func(in aiHarnessFixIn) command.Detail {
		return command.Detail{Subject: "ai harnesses fix " + in.ID}
	},
	Run: func(ctx context.Context, a *app.App, in aiHarnessFixIn) (any, error) {
		return a.HarnessFix(ctx, in.ID, in.Command)
	},
}

func init() { command.Register(aiHarnessFixSpec) }

// harnessFixAtTerminal refuses an agent environment, a session and a
// standard input that is not a terminal.
func harnessFixAtTerminal(id string) error {
	if app.AgentEnvironment() != "" || os.Getenv(app.SessionEnv) != "" || !StdinIsTerminal() {
		return &app.AIRefusal{Refusal: &aisession.Refusal{Code: aisession.AnswerNeedsPerson,
			Message: "Only you install a harness.",
			Fix:     "Press Install on the console's Harnesses page, or run agentflow ai harnesses fix " + id + " in your own terminal."}}
	}
	return nil
}

// runAIHarnessFix shows the exact command, asks, and prints the package
// manager's output as it arrives.
func runAIHarnessFix(ctx context.Context, call command.CLICall[aiHarnessFixIn], in aiHarnessFixIn) error {
	if err := harnessFixAtTerminal(in.ID); err != nil {
		return err
	}
	ctx = cliHarnessRequester(ctx)
	a := call.App
	var err error
	if a == nil {
		if a, err = call.Env.Open(ctx); err != nil {
			return err
		}
	}
	plan, err := a.HarnessFixPlan(ctx, in.ID)
	if err != nil {
		return err
	}
	fmt.Fprintf(os.Stderr, "Installing %s runs:\n  %s\n", printable(in.ID), printable(plan.Display))
	if !in.yes {
		fmt.Fprint(os.Stderr, "Install? [y/N]: ")
		line, _ := bufio.NewReader(os.Stdin).ReadString('\n')
		if !strings.HasPrefix(strings.ToLower(strings.TrimSpace(line)), "y") {
			return errors.New("cancelled: nothing was installed")
		}
	}
	in.Command = plan.Display
	ctx = app.WithHarnessFixOutput(ctx, func(line string) { fmt.Fprintln(os.Stderr, "  "+line) })
	out, err := call.Invoke(ctx, in)
	if err != nil {
		return err
	}
	res, ok := out.(app.HarnessFixResult)
	if !ok || in.asJSON {
		if err := printJSONTo(os.Stdout, out); err != nil {
			return err
		}
	} else {
		fmt.Println(printable(res.Message))
		if res.After != nil && res.After.State != harness.StateNotInstalled {
			printHarnessFix(os.Stdout, "", res.After.Fix)
		}
	}
	if ok && res.Status != app.HarnessFixInstalled {
		return &hooks.ExitError{Code: 1}
	}
	return nil
}
