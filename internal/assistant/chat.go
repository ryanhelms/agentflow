package assistant

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"regexp"
	"sync"
)

// MaxViewers is how many streams (the run that sends a message, and pages
// that attach) one chat serves at once.
const MaxViewers = 4

var threadRule = regexp.MustCompile(`^[A-Za-z0-9_-]{8,64}$`)

// ValidThread reports whether id is a thread ID the console accepts.
func ValidThread(id string) bool { return threadRule.MatchString(id) }

// ThreadFor is the chat's ID for the checkout at dir: the same for every
// page, every reload and every branch the checkout is on, because it is made
// from the checkout's resolved path alone. It names the chat; it is not a
// secret and gives the path to nobody.
func ThreadFor(dir string) string {
	sum := sha256.Sum256([]byte("agentflow-assistant-chat\x00" + dir))
	return "chat_" + hex.EncodeToString(sum[:12])
}

var (
	// ErrBusy: the chat has a turn in progress.
	ErrBusy = errors.New("the chat has a turn in progress")
	// ErrViewers: the chat already serves MaxViewers streams.
	ErrViewers = errors.New("too many streams on the chat")
)

// Outcome is how a turn ended, as a stream reports it. RunSeq says which run
// it answers.
type Outcome struct {
	RunSeq int
	Turn   int
	// Code is the end code of the turn (end_turn, cancelled, limit_*, ...),
	// "" when the run failed before a turn ran.
	Code string
	// Err is the RUN_ERROR the run ends with, nil for a turn that ended.
	Err *Event
	// Usage is the session's, when the harness reported it.
	Usage *Usage
}

// Chat is the console's one conversation for the checkout it serves: the
// session that holds its memory (hosted in this process), the turn that
// runs, the requests the agent holds and the streams that follow it. The
// transcript is the record; the Chat only wakes the streams and keeps what
// the transcript does not: asks' fingerprints, which never leave the daemon.
type Chat struct {
	// ID is the thread ID the page uses (ThreadFor).
	ID string

	mu      sync.Mutex
	session string // the live session hosted here, "" when none
	lastSeq int64  // the newest transcript item of the live session
	running bool   // a run holds the turn
	runSeq  int
	outcome *Outcome
	asks    map[string]*heldAsk
	order   []string
	subs    map[*Sub]struct{}
}

type heldAsk struct {
	ask  Ask
	open bool
}

// NewChat is an empty chat.
func NewChat(id string) *Chat {
	return &Chat{ID: id, asks: map[string]*heldAsk{}, subs: map[*Sub]struct{}{}}
}

// Sub is one stream's wake-up: C receives when something changed. It never
// holds more than one signal, so a slow stream costs nothing.
type Sub struct {
	C    chan struct{}
	chat *Chat
}

// Subscribe adds a stream. It is ErrViewers at MaxViewers.
func (c *Chat) Subscribe() (*Sub, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.subs) >= MaxViewers {
		return nil, ErrViewers
	}
	s := &Sub{C: make(chan struct{}, 1), chat: c}
	c.subs[s] = struct{}{}
	return s, nil
}

// Close removes the stream.
func (s *Sub) Close() {
	s.chat.mu.Lock()
	delete(s.chat.subs, s)
	s.chat.mu.Unlock()
}

// Wake tells every stream that something changed: it never blocks.
func (c *Chat) Wake() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.wakeLocked()
}

func (c *Chat) wakeLocked() {
	for s := range c.subs {
		select {
		case s.C <- struct{}{}:
		default:
		}
	}
}

// BeginTurn makes the run that sends a message the holder of the turn, and
// returns its number. It is ErrBusy while another run holds it.
func (c *Chat) BeginTurn() (int, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.running {
		return 0, ErrBusy
	}
	c.running = true
	c.runSeq++
	c.outcome = nil
	return c.runSeq, nil
}

// Running reports whether a run holds the turn, and which.
func (c *Chat) Running() (bool, int) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.running, c.runSeq
}

// Finish ends run seq with outcome o. A run that is not the one that holds
// the turn is ignored (its turn was already ended).
func (c *Chat) Finish(seq int, o Outcome) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.running || c.runSeq != seq {
		return
	}
	o.RunSeq = seq
	c.running, c.outcome = false, &o
	c.closeAsksLocked()
	c.wakeLocked()
}

// Outcome returns how run seq ended, once it has.
func (c *Chat) Outcome(seq int) (Outcome, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.outcome == nil || c.outcome.RunSeq != seq {
		return Outcome{}, false
	}
	return *c.outcome, true
}

// SetSession records the live session this process hosts.
func (c *Chat) SetSession(id string) {
	c.mu.Lock()
	if id != c.session {
		c.lastSeq = 0
	}
	c.session = id
	c.wakeLocked()
	c.mu.Unlock()
}

// EndSession records that the session id ended, if it is still the live one.
func (c *Chat) EndSession(id string) {
	c.mu.Lock()
	if c.session == id {
		c.session = ""
		c.closeAsksLocked()
		c.wakeLocked()
	}
	c.mu.Unlock()
}

// NoteSeq records the newest transcript item of the live session.
func (c *Chat) NoteSeq(seq int64) {
	c.mu.Lock()
	if seq > c.lastSeq {
		c.lastSeq = seq
	}
	c.mu.Unlock()
}

// LastSeq is the newest transcript item of the live session the host has
// reported, 0 when there is none.
func (c *Chat) LastSeq() int64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.lastSeq
}

// Session is the live session, "" when none.
func (c *Chat) Session() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.session
}

// AddAsk keeps a request the page can answer.
func (c *Chat) AddAsk(a Ask) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if _, ok := c.asks[a.ID]; !ok {
		c.order = append(c.order, a.ID)
	}
	c.asks[a.ID] = &heldAsk{ask: a, open: true}
	c.wakeLocked()
}

// OpenAsks lists the requests that wait, oldest first.
func (c *Chat) OpenAsks() []Ask {
	c.mu.Lock()
	defer c.mu.Unlock()
	var out []Ask
	for _, id := range c.order {
		if h := c.asks[id]; h != nil && h.open {
			out = append(out, h.ask)
		}
	}
	return out
}

// Ask returns the request with that ID if it still waits.
func (c *Chat) Ask(id string) (Ask, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	h := c.asks[id]
	if h == nil || !h.open {
		return Ask{}, false
	}
	return h.ask, true
}

// CloseAsk marks a request answered.
func (c *Chat) CloseAsk(id string) {
	c.mu.Lock()
	if h := c.asks[id]; h != nil {
		h.open = false
	}
	c.mu.Unlock()
}

// closeAsksLocked drops every held request, and bounds the memory they use:
// a turn's end denies the asks it left waiting.
func (c *Chat) closeAsksLocked() {
	c.asks, c.order = map[string]*heldAsk{}, nil
}
