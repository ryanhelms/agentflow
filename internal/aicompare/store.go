package aicompare

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/filelock"
)

// The compare store is <home>/ai/compares: one folder per compare holding
// compare.json, origin.json and runs/<harness>.diff and .test. Every file
// is 0600 and every folder 0700. Every change holds <home>/ai/compares.lock
// (never the session store's lock, which Store.CreateGroup takes) and
// replaces the file by rename, so a reader without the lock, such as the
// session layer's directory rule, always sees a whole file.

// ErrNotFound: no compare of that ID in the caller's repository.
var ErrNotFound = errors.New("aicompare: no such compare")

// Dir is a compare's folder.
func Dir(home string, id ID) string { return filepath.Join(home, "ai", "compares", string(id)) }

func recordPath(home string, id ID) string { return filepath.Join(Dir(home, id), "compare.json") }

func originPath(home string, id ID) string { return filepath.Join(Dir(home, id), "origin.json") }

// RunFile is a run's stored diff (ext "diff") or test output tail ("test").
func RunFile(home string, id ID, harness, ext string) string {
	return filepath.Join(Dir(home, id), "runs", harness+"."+ext)
}

// origin is origin.json: what the record does not carry and the events and
// views need, the starting worktree and its branch. It is this package's
// own file, so the contract's Compare shape stays as it is (an amendment
// proposes moving both into Compare).
type origin struct {
	From   string `json:"from"`   // the starting worktree's top level, absolute
	Branch string `json:"branch"` // its branch, sanitized
}

func ensureDir(dir string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	return os.Chmod(dir, 0o700) //nolint:gosec // a folder needs its search bit; 0700 is owner-only
}

// writeFile replaces path with data, 0600, by rename.
func writeFile(path string, data []byte) error {
	if err := ensureDir(filepath.Dir(path)); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+".*")
	if err != nil {
		return err
	}
	tmp := f.Name()
	defer func() { _ = os.Remove(tmp) }()
	if err := f.Chmod(0o600); err != nil {
		_ = f.Close()
		return err
	}
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

// withLock runs fn holding <home>/ai/compares.lock.
func withLock(home string, fn func() error) error {
	dir := filepath.Join(home, "ai")
	if err := ensureDir(dir); err != nil {
		return err
	}
	f, err := os.OpenFile(filepath.Join(dir, "compares.lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return err
	}
	defer func() { _ = f.Close() }()
	if err := filelock.Exclusive(f); err != nil {
		return err
	}
	return fn()
}

// Load reads one compare record.
func Load(home string, id ID) (Compare, error) {
	if !ValidID(string(id)) {
		return Compare{}, ErrNotFound
	}
	b, err := os.ReadFile(recordPath(home, id))
	if errors.Is(err, fs.ErrNotExist) {
		return Compare{}, ErrNotFound
	}
	if err != nil {
		return Compare{}, err
	}
	var c Compare
	if err := json.Unmarshal(b, &c); err != nil {
		return Compare{}, fmt.Errorf("aicompare: %s: %w", id, err)
	}
	if c.ID != id {
		return Compare{}, fmt.Errorf("aicompare: %s holds the record of %s", id, c.ID)
	}
	return c, nil
}

func exists(home string, id ID) bool {
	_, err := os.Lstat(Dir(home, id))
	return err == nil
}

func save(home string, c Compare) error {
	b, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	return writeFile(recordPath(home, c.ID), append(b, '\n'))
}

// update applies fn to the record under the lock.
func update(home string, id ID, fn func(*Compare) error) (Compare, error) {
	var out Compare
	err := withLock(home, func() error {
		c, err := Load(home, id)
		if err != nil {
			return err
		}
		if err := fn(&c); err != nil {
			return err
		}
		if c.ID != id {
			return errors.New("aicompare: an update may not change the ID")
		}
		if err := save(home, c); err != nil {
			return err
		}
		out = c
		return nil
	})
	return out, err
}

func loadOrigin(home string, id ID) origin {
	var o origin
	if b, err := os.ReadFile(originPath(home, id)); err == nil {
		_ = json.Unmarshal(b, &o)
	}
	return o
}

// List returns the compares of the repository whose common git directory
// is common, newest first.
func List(home, common string) ([]Compare, error) {
	entries, err := os.ReadDir(filepath.Join(home, "ai", "compares"))
	if errors.Is(err, fs.ErrNotExist) {
		return []Compare{}, nil
	}
	if err != nil {
		return nil, err
	}
	out := []Compare{}
	for _, e := range entries {
		if !e.IsDir() || !ValidID(e.Name()) {
			continue
		}
		c, err := Load(home, ID(e.Name()))
		if err != nil || !sameDir(c.Common, common) {
			continue
		}
		out = append(out, c)
	}
	slices.SortFunc(out, func(a, b Compare) int {
		if c := b.CreatedAt.Compare(a.CreatedAt); c != 0 {
			return c
		}
		return strings.Compare(string(a.ID), string(b.ID))
	})
	return out, nil
}

// readRunFile reads at most max bytes of a stored run file: the start of a
// diff, the end of a test tail. The stored text is already sanitized; it is
// sanitized again because the file sits in a folder a same-user process
// could write.
func readRunFile(home string, id ID, harness, ext string, max int, tail bool) string {
	if !validHarness(harness) {
		return ""
	}
	b, err := os.ReadFile(RunFile(home, id, harness, ext))
	if err != nil {
		return ""
	}
	s := aisession.Sanitize(string(b), 0)
	if tail {
		return aisession.ClampStart(s, max)
	}
	return aisession.Clamp(s, max)
}

// sameDir compares two directories with links resolved.
func sameDir(a, b string) bool {
	if a == "" || b == "" {
		return false
	}
	return resolved(a) == resolved(b)
}

func resolved(p string) string {
	if abs, err := filepath.Abs(p); err == nil {
		p = abs
	}
	if r, err := filepath.EvalSymlinks(p); err == nil {
		return r
	}
	return filepath.Clean(p)
}

// inside reports whether path is dir or below it, with links resolved.
func inside(path, dir string) bool {
	rel, err := filepath.Rel(resolved(dir), resolved(path))
	return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) && !filepath.IsAbs(rel)
}
