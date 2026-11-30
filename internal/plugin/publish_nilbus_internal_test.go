package plugin

import (
	"testing"

	"github.com/ryanhelms/agentflow/internal/bus"
)

// A host without a bus publishes nothing and does not panic.
func TestPublishGlobalWithoutABus(t *testing.T) {
	h := &Host{}
	h.publishGlobal(bus.TypePluginLifecycleChanged, map[string]string{"plugin": "demo"})
}
