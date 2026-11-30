package policy

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// The plugin host keeps a held plugin write in memory only (R40, decision
// D8). Each host that starts records a new instance ID in the approvals
// folder, and each held write's request names the instance that holds it.
// An approval of a request from another instance, or with no host running,
// would run nothing: it is refused daemon_restarted, and the record is
// cancelled so that it never runs later either.

// CodeDaemonRestarted is the refusal code of ErrDaemonRestarted.
const CodeDaemonRestarted = "daemon_restarted"

// ErrDaemonRestarted: the plugin host that held the write is gone.
var ErrDaemonRestarted = errors.New("daemon_restarted: the console restarted (or stopped) after the plugin asked, and held writes do not survive that, so approving would run nothing; the request was cancelled. The plugin asks again when it next acts")

const pluginHostFile = "plugin-host"

// ErrNeedsPerson marks a refusal of a command only a person at a terminal
// may run (plugin add, plugin remove, plugin approve); its code is
// needs_person.
var ErrNeedsPerson = errors.New("needs_person")

// NewPluginHostID returns a new plugin host instance ID.
func NewPluginHostID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// RegisterPluginHost records plugin host instance id as the running one
// under the agentflow home home, and returns a function that removes the
// record when it is still id's.
func RegisterPluginHost(home, id string) (func(), error) {
	dir := ApprovalsDir(home)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return func() {}, err
	}
	path := filepath.Join(dir, pluginHostFile)
	if err := atomicFile(path, []byte(id+"\n")); err != nil {
		return func() {}, err
	}
	return func() {
		if currentPluginHost(home) == id {
			_ = os.Remove(path)
		}
	}, nil
}

// Dir is the agentflow home this gate keeps its journal and audit log in.
func (g *Gate) Dir() string { return g.auditDir }

// currentPluginHost is the instance ID of the running plugin host, or ""
// when none is recorded or the record is not a small regular file.
func currentPluginHost(home string) string { return currentPluginHostIn(ApprovalsDir(home)) }

// currentPluginHostIn is currentPluginHost for the approvals folder dir.
func currentPluginHostIn(dir string) string {
	path := filepath.Join(dir, pluginHostFile)
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > 128 {
		return ""
	}
	f, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, 128))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}
