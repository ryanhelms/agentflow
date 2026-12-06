package ops

import (
	"context"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/app"
	"github.com/ryanhelms/agentflow/internal/webui"
)

// The console's Assistant hosts its session in the daemon's process, as ai
// run does in a terminal (hostForeground). This file hands the daemon the two
// calls it cannot import: it is a console-only surface with no tool or
// command of its own (docs/design/ui/assistant.md).
func init() {
	webui.AssistantBackend.Host = func(ctx context.Context, a *app.App, id aisession.ID, h aisession.HostOptions) (aisession.Session, error) {
		return a.AIHost(ctx, AIOptions(a), id, h)
	}
	webui.AssistantBackend.State = func(ctx context.Context, a *app.App, id aisession.ID) (aisession.State, error) {
		s, _, err := a.AISession(ctx, AIOptions(a), id)
		return s.State, err
	}
}
