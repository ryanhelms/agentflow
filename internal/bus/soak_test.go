package bus

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"runtime"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// soakScale reads the soak scale (ADR, "Phase 11 soak tests"): smoke scale
// in make test and CI, full scale when AGENTFLOW_SOAK=1 (make soak).
func soakScale(t *testing.T) soak {
	t.Helper()
	s := soak{full: os.Getenv("AGENTFLOW_SOAK") == "1", start: time.Now()}
	if s.full {
		t.Log("soak: full scale")
	}
	return s
}

type soak struct {
	full  bool
	start time.Time
}

// pick returns smoke or full by the scale.
func (s soak) pick(smoke, full int) int {
	if s.full {
		return full
	}
	return smoke
}

// done logs the elapsed time and, at full scale, warns when it passed the
// budget. A slow machine is not a failure.
func (s soak) done(t *testing.T, budget time.Duration) {
	t.Helper()
	took := time.Since(s.start)
	t.Logf("soak: %s took %s (full budget %s)", t.Name(), took.Round(time.Millisecond), budget)
	if s.full && took > budget+budget/2 {
		t.Logf("soak: WARNING %s took %s, more than half again its budget %s", t.Name(), took.Round(time.Millisecond), budget)
	}
}

// liveHeap is the heap in use after a collection.
func liveHeap() uint64 {
	runtime.GC()
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	return m.HeapAlloc
}

// soakSub reads one subscription and checks the overflow rule as it goes:
// stored events arrive in Seq order, and every gap is announced by
// stream.overflow markers whose Dropped counts add up to it.
type soakSub struct {
	name  string
	sub   Subscription
	pause func(n int) // called after each stored event; slows or stops the reader

	seen     atomic.Uint64 // the newest Seq received
	got      atomic.Uint64 // stored events received
	markers  int
	gaps     int
	split    int // gaps announced by more than one marker
	announce uint64
	err      string
}

func (s *soakSub) run(wg *sync.WaitGroup) {
	defer wg.Done()
	var pending uint64 // dropped counts of the markers since the last stored event
	var inGap int
	for e := range s.sub.Events() {
		if e.Type == TypeStreamOverflow {
			var p StreamOverflow
			if err := json.Unmarshal(e.Payload, &p); err != nil || p.Dropped == 0 || p.Subscription != s.name {
				s.fail("bad marker %s", e.Payload)
				continue
			}
			s.markers++
			s.announce += p.Dropped
			pending += p.Dropped
			inGap++
			continue
		}
		last := s.seen.Load()
		if e.Seq <= last {
			s.fail("seq %d after %d", e.Seq, last)
			continue
		}
		if missed := e.Seq - last - 1; missed != pending {
			s.fail("seq %d after %d: missed %d, markers said %d", e.Seq, last, missed, pending)
		}
		if pending > 0 {
			s.gaps++
			if inGap > 1 {
				s.split++
			}
		}
		pending, inGap = 0, 0
		s.seen.Store(e.Seq)
		n := s.got.Add(1)
		if s.pause != nil {
			s.pause(int(n))
		}
	}
}

func (s *soakSub) fail(format string, args ...any) {
	if s.err == "" {
		s.err = s.name + ": " + fmt.Sprintf(format, args...)
	}
}

// TestSoakBusOverflow publishes many events to one fast and three slow
// subscribers, one of which stops reading for a while. The fast one loses
// nothing; each gap of a slow one is announced by stream.overflow markers
// whose Dropped counts add up to it; the heap stays bounded and every
// goroutine is gone after Close.
func TestSoakBusOverflow(t *testing.T) {
	sc := soakScale(t)
	defer sc.done(t, 2*time.Minute)
	total := uint64(sc.pick(20_000, 1_000_000))
	stall := time.Duration(sc.pick(int(200*time.Millisecond), int(10*time.Second)))

	baseGoroutines := runtime.NumGoroutine()
	baseHeap := liveHeap()

	b := New(Options{Interceptors: []Interceptor{&sequencer{}}})
	subscribe := func(name string, buffer int) Subscription {
		s, err := b.Subscribe(SubscribeOptions{Name: name, Buffer: buffer}, everything)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	const fastBuffer = 1024
	stalled := make(chan struct{})
	var stallOnce sync.Once
	subs := []*soakSub{
		{name: "fast", sub: subscribe("fast", fastBuffer)},
		{name: "slow-sleep", sub: subscribe("slow-sleep", 64), pause: func(n int) {
			if n%32 == 0 {
				time.Sleep(time.Millisecond)
			}
		}},
		{name: "slow-yield", sub: subscribe("slow-yield", 16), pause: func(n int) {
			if n%4 == 0 {
				runtime.Gosched()
				time.Sleep(50 * time.Microsecond)
			}
		}},
		{name: "stops", sub: subscribe("stops", DefaultBuffer), pause: func(n int) {
			if n == 100 {
				stallOnce.Do(func() { close(stalled) })
				time.Sleep(stall)
			}
		}},
	}
	var wg sync.WaitGroup
	for _, s := range subs {
		wg.Add(1)
		go s.run(&wg)
	}

	// The fast subscriber keeps up by definition: the publisher never runs
	// more than half its buffer ahead of it.
	fast := subs[0]
	var heapPeak uint64
	sampled := false
	payload := json.RawMessage(`{"ref":"refs/heads/soak","oid":"0123456789abcdef0123456789abcdef01234567"}`)
	ctx := context.Background()
	for i := uint64(1); i <= total; i++ {
		for i-fast.seen.Load() > fastBuffer/2 {
			runtime.Gosched()
		}
		if _, err := b.Publish(ctx, Event{Type: TypeGitHeadChanged, Source: "test", Repo: repoA, Worktree: "main", Payload: payload}); err != nil {
			t.Fatal(err)
		}
		if !sampled && i > total/2 {
			select {
			case <-stalled:
				// Mid-run, while one subscriber is stopped.
				sampled = true
				heapPeak = max(heapPeak, liveHeap())
			default:
			}
		}
	}
	// Every subscriber ends with the newest event: the bus drops the
	// oldest, never the newest.
	deadline := time.Now().Add(stall + 30*time.Second)
	for _, s := range subs {
		for s.seen.Load() != total {
			if time.Now().After(deadline) {
				t.Fatalf("%s stopped at seq %d of %d", s.name, s.seen.Load(), total)
			}
			time.Sleep(time.Millisecond)
		}
	}
	heapPeak = max(heapPeak, liveHeap())
	if err := b.Close(); err != nil {
		t.Fatal(err)
	}
	wg.Wait()

	for _, s := range subs {
		if s.err != "" {
			t.Error(s.err)
		}
		if s.announce != s.sub.Dropped() {
			t.Errorf("%s: markers announced %d drops, Dropped() = %d", s.name, s.announce, s.sub.Dropped())
		}
		if s.got.Load()+s.sub.Dropped() != total {
			t.Errorf("%s: got %d + dropped %d != %d", s.name, s.got.Load(), s.sub.Dropped(), total)
		}
		t.Logf("%s: got %d, dropped %d in %d gaps (%d markers, %d gaps split by a racing drop)",
			s.name, s.got.Load(), s.sub.Dropped(), s.gaps, s.markers, s.split)
	}
	if d := fast.sub.Dropped(); d != 0 {
		t.Errorf("fast subscriber lost %d events", d)
	}
	if subs[3].sub.Dropped() == 0 {
		t.Error("the stopped subscriber lost nothing; the test did not overflow it")
	}
	if growth := int64(heapPeak) - int64(baseHeap); growth > 64<<20 {
		t.Errorf("heap grew %d MiB", growth>>20)
	} else {
		t.Logf("heap growth %d KiB", growth>>10)
	}
	waitGoroutines(t, baseGoroutines)
}

// waitGoroutines waits until no more goroutines run than at the start.
func waitGoroutines(t *testing.T, base int) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for runtime.NumGoroutine() > base {
		if time.Now().After(deadline) {
			buf := make([]byte, 1<<20)
			t.Fatalf("%d goroutines, %d at the start:\n%s", runtime.NumGoroutine(), base, buf[:runtime.Stack(buf, true)])
		}
		time.Sleep(10 * time.Millisecond)
	}
}
