package ops

import (
	"context"

	"github.com/ryanhelms/agentflow/internal/ai"
	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/app"
	"github.com/ryanhelms/agentflow/internal/command"
)

// SendFindingsForTest runs ai review --send's step for a person with the
// answer given, in a's worktree.
func SendFindingsForTest(ctx context.Context, a *app.App, env command.CLIEnv, d ai.Draft, answer string) error {
	old := reviewAsk
	reviewAsk = func(string) string { return answer }
	defer func() { reviewAsk = old }()
	ctx = aisession.WithRequester(ctx, aisession.Requester{Kind: aisession.RequesterPerson, Surface: aisession.SurfaceTerminal})
	return sendFindings(ctx, command.CLICall[aiReviewIn]{App: a, Env: env}, d)
}
