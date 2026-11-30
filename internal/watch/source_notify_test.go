package watch

import (
	"errors"
	"io/fs"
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
		dirs: map[string]bool{}, created: map[string]struct{}{}}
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
