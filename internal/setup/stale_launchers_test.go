package setup

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// StaleLaunchers (agentflow doctor, #141.11) lists stock launcher files from an
// older release, and changes nothing.
func TestStaleLaunchers(t *testing.T) {
	dir := t.TempDir()
	stock, err := os.ReadFile(filepath.Join("testdata", "stock", "v0.54.0", ".agentflow", "bin", "agentflow"))
	if err != nil {
		t.Fatal(err)
	}
	launcher := filepath.Join(dir, ".agentflow", "bin", "agentflow")
	if err := os.MkdirAll(filepath.Dir(launcher), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(launcher, stock, 0o755); err != nil {
		t.Fatal(err)
	}
	hook := filepath.Join(dir, ".githooks", "commit-msg")
	if err := os.MkdirAll(filepath.Dir(hook), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(hook, []byte("#!/bin/sh\nexit 0\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	stale, err := StaleLaunchers(dir)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(stale, []string{".agentflow/bin/agentflow"}) {
		t.Fatalf("stale = %v", stale)
	}
	if got, _ := os.ReadFile(launcher); string(got) != string(stock) {
		t.Fatal("StaleLaunchers changed the launcher")
	}
	if err := os.WriteFile(launcher, launcherTemplate(t, ".agentflow/bin/agentflow"), 0o755); err != nil {
		t.Fatal(err)
	}
	if stale, err = StaleLaunchers(dir); err != nil || len(stale) != 0 {
		t.Fatalf("current template: stale = %v, %v", stale, err)
	}
}

func TestCheckPinEnvironment(t *testing.T) {
	env := map[string]string{}
	get := func(k string) string { return env[k] }
	if err := CheckPinEnvironment(get); err != nil {
		t.Fatal(err)
	}
	for _, v := range []string{"GIT_DIR", "GIT_WORK_TREE"} {
		env = map[string]string{v: "/elsewhere"}
		if err := CheckPinEnvironment(get); err == nil {
			t.Errorf("%s set: no error", v)
		}
	}
}
