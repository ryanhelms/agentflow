package watch

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"

	"github.com/fsnotify/fsnotify"
)

// An fsnotify error about a file that vanished while fsnotify looked at it
// (a git lock file) is not passed on: the Watcher would rescan, and a
// rescan's git.refs.changed names no refs (#165). Other errors are.
// Only on kqueue, where the race was seen.
func TestNotifySourceIgnoresVanishedFiles(t *testing.T) {
	if !perFileWatches() {
		t.Skip("only kqueue watches files itself")
	}
	w, err := fsnotify.NewWatcher()
	if err != nil {
		t.Skip("no notification backend:", err)
	}
	defer func() { _ = w.Close() }()
	s := &notifySource{w: w, changes: make(chan Change, 1), errs: make(chan error, 8), done: make(chan struct{}),
		dirs: map[string]bool{}, created: map[string]struct{}{}, fresh: map[string]time.Time{}, recheck: make(chan string)}
	events, errs := make(chan fsnotify.Event), make(chan error)
	go s.pump(events, errs)
	errs <- &fs.PathError{Op: "lstat", Path: "/r/.git/AUTO_MERGE.lock", Err: syscall.ENOENT}
	other := errors.New("kernel trouble")
	errs <- other
	select {
	case err := <-s.Errors():
		if !errors.Is(err, other) {
			t.Fatalf("got %v, want only %v", err, other)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no error passed on")
	}
	close(events)
	<-s.done
}

// A directory that appears in a watched directory and is added as soon as
// its Create arrives is watched for its own changes (#111). On kqueue,
// fsnotify starts its own watch of the new directory right after it sends
// the Create, and that watch could overwrite the one Add made, so the
// directory's later changes were never reported.
//
// This test only guards: the race needs fsnotify's goroutine to be
// preempted at one point, so it passes without the fix almost always (it
// lost 1 directory in 8,000 with eight copies in parallel). It fails when
// the recheck stops working.
func TestNotifySourceWatchesADirectoryAddedOnItsCreate(t *testing.T) {
	s, err := NewNotifySource()
	if err != nil {
		t.Skip("no notification backend:", err)
	}
	defer func() { _ = s.Close() }()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Add(root); err != nil {
		t.Fatal(err)
	}
	wait := func(want string, within time.Duration) bool {
		deadline := time.After(within)
		for {
			select {
			case c := <-s.Changes():
				if c.Path == want {
					return true
				}
			case err := <-s.Errors():
				t.Fatalf("source error: %v", err)
			case <-deadline:
				return false
			}
		}
	}
	runs := 200
	if testing.Short() {
		runs = 50
	}
	lost := 0
	for i := range runs {
		dir := filepath.Join(root, fmt.Sprintf("d%d", i))
		if err := os.Mkdir(dir, 0o700); err != nil {
			t.Fatal(err)
		}
		if !wait(dir, 5*time.Second) {
			t.Fatalf("no change for the new directory %s", dir)
		}
		if err := s.Add(dir); err != nil {
			t.Fatal(err)
		}
		// Keep the parent busy, as a daemon's home is, while fsnotify
		// looks at the new directory.
		_ = os.WriteFile(filepath.Join(root, "busy"), []byte{byte(i)}, 0o600)
		file := filepath.Join(dir, "record")
		if err := os.WriteFile(file, []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
		if !wait(file, 3*time.Second) {
			lost++
		}
	}
	if lost > 0 {
		t.Fatalf("%d of %d new directories reported no change after Add", lost, runs)
	}
}

// A recheck of a directory removed since it was added neither watches it
// again nor reports its entries.
func TestNotifySourceRecheckSkipsARemovedDirectory(t *testing.T) {
	src, err := NewNotifySource()
	if err != nil {
		t.Skip("no notification backend:", err)
	}
	s := src.(*notifySource)
	defer func() { _ = s.Close() }()
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "a"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := s.Add(dir); err != nil {
		t.Fatal(err)
	}
	if err := s.Remove(dir); err != nil {
		t.Fatal(err)
	}
	s.readd(dir)
	if err := os.WriteFile(filepath.Join(dir, "b"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	select {
	case c := <-s.Changes():
		t.Fatalf("change %+v from a removed directory", c)
	case <-time.After(300 * time.Millisecond):
	}
}
