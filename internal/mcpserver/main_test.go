package mcpserver

import (
	"os"
	"testing"

	"github.com/ryanhelms/agentflow/internal/app"
	"github.com/ryanhelms/agentflow/internal/config"
)

// No test reads the user's own boundary allowances or commit identity.
func TestMain(m *testing.M) {
	app.AccountUser = func() *config.User { return &config.User{} }
	os.Exit(m.Run())
}
