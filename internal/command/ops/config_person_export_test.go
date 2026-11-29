package ops

import "github.com/ryanhelms/agentflow/internal/webui"

// ConsoleSettingsForTest is the console's settings backend, for the external
// tests.
var ConsoleSettingsForTest webui.SettingsBackend = consoleSettings{}
