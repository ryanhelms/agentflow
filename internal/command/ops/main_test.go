package ops_test

import (
	"os"
	"testing"

	"github.com/ryanhelms/agentflow/internal/app"
	"github.com/ryanhelms/agentflow/internal/config"
	"github.com/ryanhelms/agentflow/internal/jsonrpc/jsonrpctest"
)

// TestMain lets this test binary play the fake ACP agent
// (aisessiontest.Install) when a test starts it as one.
func TestMain(m *testing.M) {
	jsonrpctest.RunChild()
	// No test reads the user's own boundary allowances or commit identity.
	app.AccountUser = func() *config.User { return &config.User{} }
	os.Exit(m.Run())
}
