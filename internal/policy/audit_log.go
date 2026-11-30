package policy

import (
	"errors"
	"os"
	"path/filepath"

	"github.com/ryanhelms/agentflow/internal/filelock"
)

// AuditLogLimit is the size at which audit.log rotates (owner answer Q7,
// phase 11): 10 MiB, fixed, with no setting.
const AuditLogLimit = 10 << 20

// auditLockName is the lock file beside audit.log.
const auditLockName = "rotation.lock"

// errNotRegularAudit: a link, pipe, folder or other non-regular file sits
// where an audit file is expected. It is never followed or written to.
var errNotRegularAudit = errors.New("policy: the audit file is not a regular file")

// appendAuditLine appends line to dir/audit.log. Before the append, a
// writer that finds audit.log at or over AuditLogLimit renames it to
// audit.log.1, replacing the older one, so the append starts a new
// audit.log. The size check, the rename and the append share one
// cross-process lock (rotation.lock; its name avoids "audit" so a
// scan for audit files does not take it for one). Keeping the line comes before keeping
// the size: when the lock or the rotation fails, the line is still appended
// to a regular audit.log. A link, pipe or folder at audit.log gets no line.
// Nothing here fails the audited operation.
func appendAuditLine(dir string, line []byte) {
	path := filepath.Join(dir, "audit.log")
	if lock, err := openAuditFile(filepath.Join(dir, auditLockName), false); err == nil {
		defer lock.Close() // releases the lock
		if filelock.Exclusive(lock) == nil {
			rotateAudit(path)
		}
	}
	f, err := openAuditFile(path, true)
	if err != nil {
		return
	}
	defer f.Close()
	_, _ = f.Write(line)
}

// rotateAudit renames a regular audit.log at or over the limit to
// audit.log.1. The caller holds the lock.
func rotateAudit(path string) {
	f, err := openAuditFile(path, false)
	if err != nil {
		return
	}
	info, err := f.Stat()
	if err != nil || info.Size() < AuditLogLimit {
		_ = f.Close()
		return
	}
	_ = f.Chmod(0o600)
	_ = f.Close()
	old := path + ".1"
	if info, err := os.Lstat(old); err == nil && !info.Mode().IsRegular() {
		return // never replace a link, pipe or folder someone put there
	}
	_ = os.Rename(path, old)
}
