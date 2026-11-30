package config

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

// getentHome reads an NSS account's home from getent, for an account that
// /etc/passwd does not list (#141.3). The getent here is a test script.
func TestGetentHome(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("getent is POSIX only")
	}
	dir := t.TempDir()
	fake := func(t *testing.T, body string) string {
		t.Helper()
		p := filepath.Join(t.TempDir(), "getent")
		if err := os.WriteFile(p, []byte("#!/bin/sh\n"+body), 0o755); err != nil {
			t.Fatal(err)
		}
		return p
	}
	// A user name with an @, as SSSD and AD accounts have.
	ok := fake(t, `[ "$1 $2" = "passwd 4242" ] || exit 2; printf 'jane@corp.example:*:4242:4242:Jane:`+dir+`:/bin/sh\n'`)
	if got, err := getentHome(ok, "4242"); err != nil || got != dir {
		t.Fatalf("getentHome = %q, %v, want %s", got, err, dir)
	}
	for name, body := range map[string]string{
		"unknown account": "exit 2\n",
		"another uid":     "printf 'x:*:1:1::/home/x:/bin/sh\\n'\n",
		"relative home":   "printf 'x:*:4242:4242::home/x:/bin/sh\\n'\n",
		"too few fields":  "printf 'x:*:4242\\n'\n",
	} {
		t.Run(name, func(t *testing.T) {
			if got, err := getentHome(fake(t, body), "4242"); err == nil {
				t.Fatalf("getentHome = %q, want an error", got)
			}
		})
	}
	if _, err := getentHome(filepath.Join(dir, "missing"), "4242"); err == nil {
		t.Fatal("a missing getent gave no error")
	}
}
