package watch

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
)

// ErrOverflow arrives on Source.Errors when a Source lost changes: the
// kernel queue overflowed (inotify IN_Q_OVERFLOW) or the Source's own
// buffer was full. The Watcher then rescans every Target.
var ErrOverflow = errors.New("watch: change queue overflowed")

// sourceBuffer is the Changes buffer of both built-in Sources. A full
// buffer drops the change and reports ErrOverflow.
const sourceBuffer = 1024

// kqueue (macOS and BSD) watches every file of a watched directory with a
// descriptor of its own. When git renames a lock file over its target
// between fsnotify opening the lock file and registering it, the rename
// is never reported and the descriptor stays open until that file is
// replaced again, one per lock file name (found by TestSoakManyWorktrees).
// So the Source looks again, every sweepEvery, at the lock files it saw
// created, and unwatches each one that is gone. Lock files are Excluded,
// so unwatching one that git has just created again loses nothing. At
// most maxSwept are remembered between sweeps.
const (
	sweepEvery = time.Second
	maxSwept   = 4096
)

// kqueue again: when a directory appears in a watched directory, fsnotify
// sends its Create and then starts a watch of its own on it, with flags it
// read before. A Watcher that adds the directory as soon as the Create
// arrives can finish first, and fsnotify's register then overwrites the
// flags Add set: the directory is watched for its removal only, and no
// later change in it is reported (#111: approval.resolved was lost when
// ~/.agentflow/approvals appeared after the daemon started). So when a
// directory the Source saw created within freshFor (only directories are
// remembered, at most maxSwept) is added, the Source
// adds it again after each of recheckAfter, which restores the flags, and
// reports every entry in it as Created, since a change made while the
// watch was lost was not reported. A Change is a reason to look again, so
// the extra ones change nothing when nothing was lost.
const freshFor = 5 * time.Second

var recheckAfter = []time.Duration{100 * time.Millisecond, time.Second}

// perFileWatches reports whether fsnotify watches each file of a watched
// directory itself (the kqueue backend).
func perFileWatches() bool {
	switch runtime.GOOS {
	case "darwin", "freebsd", "openbsd", "netbsd", "dragonfly":
		return true
	}
	return false
}

// notifySource is the Event-Driven Consumer: a Source over fsnotify
// (inotify on Linux, kqueue on macOS and BSD, ReadDirectoryChangesW on
// Windows). It watches directories, never single files, because git
// replaces files by renaming a lock file over them.
type notifySource struct {
	w       *fsnotify.Watcher
	changes chan Change
	errs    chan error
	done    chan struct{}

	mu      sync.Mutex
	dirs    map[string]bool      // the directories added with Add
	created map[string]struct{}  // files reported created since the last sweep
	fresh   map[string]time.Time // directories reported created within freshFor
	recheck chan string          // directories to add again (recheckAfter)

	closeOnce sync.Once
}

// NewNotifySource returns a ModeNotify Source. It fails when the platform
// has no notification backend or the process cannot create one (for
// example the inotify instance limit); the caller then polls.
func NewNotifySource() (Source, error) {
	w, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, fmt.Errorf("start file notifications: %w: %w", ErrUnsupported, err)
	}
	s := &notifySource{w: w, changes: make(chan Change, sourceBuffer), errs: make(chan error, 8), done: make(chan struct{}),
		dirs: map[string]bool{}, created: map[string]struct{}{}, fresh: map[string]time.Time{}, recheck: make(chan string)}
	go s.pump(w.Events, w.Errors)
	return s, nil
}

func (s *notifySource) Mode() Mode { return ModeNotify }

// Add watches dir. A missing dir returns an error wrapping fs.ErrNotExist;
// every other failure (ENOSPC or EMFILE watch limits, EINVAL on a file
// system without notifications, kqueue running out of descriptors) wraps
// ErrUnsupported so the Watcher falls back to polling.
func (s *notifySource) Add(dir string) error {
	err := s.w.Add(dir)
	switch {
	case err == nil:
		dir = filepath.Clean(dir)
		s.mu.Lock()
		s.dirs[dir] = true
		_, fresh := s.fresh[dir]
		s.mu.Unlock()
		if fresh {
			for _, d := range recheckAfter {
				time.AfterFunc(d, func() {
					select {
					case s.recheck <- dir:
					case <-s.done:
					}
				})
			}
		}
		return nil
	case errors.Is(err, fs.ErrNotExist):
		return fmt.Errorf("watch %s: %w", dir, err)
	default:
		// kqueue may have opened descriptors for some entries before it
		// failed; give them back.
		_ = s.w.Remove(dir)
		return fmt.Errorf("watch %s: %w: %w", dir, ErrUnsupported, err)
	}
}

func (s *notifySource) Remove(dir string) error {
	s.mu.Lock()
	delete(s.dirs, filepath.Clean(dir))
	s.mu.Unlock()
	err := s.w.Remove(dir)
	if err != nil && !errors.Is(err, fsnotify.ErrNonExistentWatch) {
		return fmt.Errorf("unwatch %s: %w", dir, err)
	}
	return nil
}

func (s *notifySource) Changes() <-chan Change { return s.changes }
func (s *notifySource) Errors() <-chan error   { return s.errs }

func (s *notifySource) Close() error {
	var err error
	s.closeOnce.Do(func() {
		err = s.w.Close()
		<-s.done
	})
	return err
}

// pump converts fsnotify events to Changes. It never blocks on a slow
// reader: a full buffer drops the change and reports ErrOverflow once.
func (s *notifySource) pump(events <-chan fsnotify.Event, errs <-chan error) {
	defer close(s.done)
	defer close(s.errs)
	defer close(s.changes)
	var sweep <-chan time.Time
	if perFileWatches() {
		t := time.NewTicker(sweepEvery)
		defer t.Stop()
		sweep = t.C
	}
	for {
		select {
		case <-sweep:
			s.sweep()
		case dir := <-s.recheck:
			s.readd(dir)
		case ev, ok := <-events:
			if !ok {
				return
			}
			kind, ok := notifyKind(ev.Op)
			if !ok {
				continue
			}
			c := Change{Path: filepath.Clean(ev.Name), Kind: kind, Time: time.Now()}
			if kind == Created && sweep != nil {
				s.mu.Lock()
				if strings.HasSuffix(c.Path, ".lock") && len(s.created) < maxSwept {
					s.created[c.Path] = struct{}{}
				}
				s.mu.Unlock()
				// Only directories can be added; a lock file never is.
				if !strings.HasSuffix(c.Path, ".lock") {
					if fi, err := os.Lstat(c.Path); err == nil && fi.IsDir() {
						s.mu.Lock()
						if len(s.fresh) < maxSwept {
							s.fresh[c.Path] = c.Time
						}
						s.mu.Unlock()
					}
				}
			}
			select {
			case s.changes <- c:
			default:
				s.report(ErrOverflow)
			}
		case err, ok := <-errs:
			if !ok {
				return
			}
			if errors.Is(err, fs.ErrNotExist) && perFileWatches() {
				// fsnotify (kqueue) lost a race with a file that vanished
				// while it looked at it, such as a git lock file. Its
				// removal is reported as a change; a rescan for it would
				// hide which refs changed (#165).
				continue
			}
			if errors.Is(err, fsnotify.ErrEventOverflow) {
				err = fmt.Errorf("%w: %w", ErrOverflow, err)
			}
			s.report(err)
		}
	}
}

// sweep unwatches the lock files seen created since the last sweep that
// no longer exist and are not directories added with Add. fsnotify has
// already dropped most of them; Remove then reports a watch it does not
// have, which is ignored.
func (s *notifySource) sweep() {
	s.mu.Lock()
	paths := make([]string, 0, len(s.created))
	for p := range s.created {
		if !s.dirs[p] {
			paths = append(paths, p)
		}
	}
	s.created = map[string]struct{}{}
	for p, at := range s.fresh {
		if time.Since(at) > freshFor {
			delete(s.fresh, p)
		}
	}
	s.mu.Unlock()
	for _, p := range paths {
		if _, err := os.Lstat(p); errors.Is(err, fs.ErrNotExist) {
			_ = s.w.Remove(p)
		}
	}
}

// readd adds dir again and reports its entries as Created (recheckAfter).
// A directory removed with Remove since is left alone.
//
// It holds s.mu throughout, so a Remove either comes first and readd does
// nothing, or comes after and unwatches what readd added. The sends do
// not block.
func (s *notifySource) readd(dir string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.dirs[dir] {
		return
	}
	if err := s.w.Add(dir); err != nil {
		return // gone: its removal is reported as a change
	}
	for _, c := range listChanges(dir, time.Now()) {
		select {
		case s.changes <- c:
		default:
			s.report(ErrOverflow)
			return
		}
	}
}

func (s *notifySource) report(err error) {
	select {
	case s.errs <- err:
	default: // an error is already waiting; the Watcher rescans anyway
	}
}

// notifyKind maps an fsnotify operation to a Kind. Chmod is ignored: git
// never signals state through permissions, and kqueue reports attribute
// changes as Chmod.
func notifyKind(op fsnotify.Op) (Kind, bool) {
	switch {
	case op.Has(fsnotify.Create):
		return Created, true
	case op.Has(fsnotify.Remove), op.Has(fsnotify.Rename):
		return Removed, true
	case op.Has(fsnotify.Write):
		return Modified, true
	}
	return 0, false
}
