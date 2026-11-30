package setup

import (
	"os"
	"os/exec"
	osuser "os/user"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
)

// #141.3: an account whose name has an @ (SSSD, AD) resolves to the same home
// in the launchers' af_account_home as in Go: the shell asks NSS by user ID
// through /usr/bin/getent, as config.AccountHome does when /etc/passwd has no
// entry. The real account is asked; only `id`'s name is replaced.
func TestAccountHomeWithAnAtName(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX launchers")
	}
	if _, err := os.Stat("/usr/bin/getent"); err != nil {
		t.Skip("no /usr/bin/getent here (macOS): the shell keeps the name lookup, and the Go side keeps os/user")
	}
	uid := strconv.Itoa(os.Getuid())
	u, err := osuser.LookupId(uid)
	if err != nil {
		t.Skip("the test account has no user database entry:", err)
	}
	bin := t.TempDir()
	writeExec(t, filepath.Join(bin, "id"), "#!/bin/sh\ncase \"$1\" in -un) echo 'jane@corp.example' ;; -u) echo "+uid+" ;; *) exit 1 ;; esac\n")
	block := cacheBlock(t, "launcher", repoFile(t, "templates/repo/.agentflow/bin/agentflow"))
	for _, sh := range shells(t) {
		cmd := exec.Command(sh, "-euc", block+"\naf_account_home\n")
		cmd.Env = []string{"PATH=" + bin + ":/usr/bin:/bin", "HOME=/nonexistent"}
		out, err := cmd.Output()
		if got := strings.TrimSpace(string(out)); err != nil || got != u.HomeDir {
			t.Errorf("%s: af_account_home = %q, %v, want %s (Go)", sh, got, err, u.HomeDir)
		}
	}
}
