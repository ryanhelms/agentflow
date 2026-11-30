package webui

import (
	"path/filepath"
	"testing"
)

// useHostName makes the machine's host name name until the test ends.
func useHostName(t *testing.T, name string) {
	t.Helper()
	old := hostName
	hostName = func() (string, error) { return name, nil }
	t.Cleanup(func() { hostName = old })
}

// P8.6 (ADR "Phase 11"): the daemon's files are named by a hash of the host
// name, which macOS changes with the network. A console started under
// another host name is still found by ui --status and stopped by ui --stop.
func TestStatusAndStopFindADaemonOfAnotherHostName(t *testing.T) {
	dir := testServer(t).repo.Dir
	registry := filepath.Join(t.TempDir(), "registry")
	old := globalRegistryDir
	globalRegistryDir = func() (string, error) { return registry, nil }
	t.Cleanup(func() { globalRegistryDir = old })

	useHostName(t, "laptop.home")
	_, wait := startTestDaemon(t, registry, registration(dir, "link", "overview"))
	first, err := prefixFor(registry)
	if err != nil {
		t.Fatal(err)
	}
	current, lock, err := discover(t.Context(), first)
	if err != nil || lock != nil || current == nil {
		t.Fatalf("discovery: %v", err)
	}

	useHostName(t, "laptop.office")
	if second, _ := prefixFor(registry); second == first {
		t.Fatal("the host name did not change the prefix")
	}
	running, port, err := daemonCommand(t.Context(), "status")
	if err != nil || !running || port != current.Port {
		t.Fatalf("status = %v, %d, %v; want running on %d", running, port, err, current.Port)
	}
	running, _, err = daemonCommand(t.Context(), "stop")
	if err != nil || !running {
		t.Fatalf("stop = %v, %v", running, err)
	}
	wait()
	if running, _, err := daemonCommand(t.Context(), "status"); err != nil || running {
		t.Fatalf("status after stop = %v, %v", running, err)
	}
}
