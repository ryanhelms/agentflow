package assistant

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"regexp"
	"sync"
	"time"
)

// Limits of the chats a console holds.
const (
	MaxChats   = 16
	ConfirmTTL = 5 * time.Minute
)

var threadRule = regexp.MustCompile(`^[A-Za-z0-9_-]{8,64}$`)
var confirmRule = regexp.MustCompile(`^cf_[0-9a-f]{32}$`)

// ValidThread reports whether id is a thread ID the console accepts.
func ValidThread(id string) bool { return threadRule.MatchString(id) }

// ValidConfirm reports whether id has the format of a confirm ID.
func ValidConfirm(id string) bool { return confirmRule.MatchString(id) }

var (
	// ErrBusy: the chat has a run in progress.
	ErrBusy = errors.New("the chat has a run in progress")
	// ErrFull: every chat the console may hold is running.
	ErrFull = errors.New("too many chats")
	// ErrNoConfirm: no confirmation of that ID waits (never asked, used or
	// expired).
	ErrNoConfirm = errors.New("no such confirmation")
)

// Chat is one conversation: its session, the confirmation that waits and the
// requests the agent holds. The token and each fingerprint stay here, never
// on the wire.
type Chat struct {
	Thread string

	mu      sync.Mutex
	running bool
	session string
	token   string
	confirm string
	expires time.Time
	asks    map[string]Ask
	decided chan bool
	last    time.Time
}

// Begin marks a run in progress; it is false when one already is.
func (c *Chat) Begin(now time.Time) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.running {
		return false
	}
	c.running, c.last = true, now
	c.session, c.token, c.confirm = "", "", ""
	c.asks = map[string]Ask{}
	c.decided = make(chan bool, 1)
	return true
}

// End marks the run over.
func (c *Chat) End(now time.Time) {
	c.mu.Lock()
	c.running, c.last = false, now
	c.token, c.confirm = "", ""
	c.asks = nil
	c.mu.Unlock()
}

// Running reports whether a run is in progress.
func (c *Chat) Running() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.running
}

// SetSession records the session the chat runs, and Session returns it.
func (c *Chat) SetSession(id string) {
	c.mu.Lock()
	c.session = id
	c.mu.Unlock()
}

func (c *Chat) Session() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.session
}

// Keep holds token under a new random confirm ID until now+ConfirmTTL.
func (c *Chat) Keep(token string, now time.Time) string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		panic(err) // crypto/rand never fails on supported platforms
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.token, c.confirm, c.expires = token, "cf_"+hex.EncodeToString(b), now.Add(ConfirmTTL)
	return c.confirm
}

// Decide passes the person's answer to the run that waits for it. The
// confirmation is used once.
func (c *Chat) Decide(id string, approve bool, now time.Time) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.running || c.confirm == "" || c.confirm != id || now.After(c.expires) {
		return ErrNoConfirm
	}
	c.confirm = ""
	c.decided <- approve // capacity 1, and confirm was set once
	return nil
}

// Cancel declines a confirmation that waits, if one does, and reports it.
func (c *Chat) Cancel() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.running || c.confirm == "" {
		return false
	}
	c.confirm = ""
	c.decided <- false
	return true
}

// Decision is where the run waits for the person's answer.
func (c *Chat) Decision() <-chan bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.decided
}

// Token is the confirm token kept for the run.
func (c *Chat) Token() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.token
}

// AddAsk keeps a request the page can answer.
func (c *Chat) AddAsk(a Ask) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.asks != nil {
		c.asks[a.ID] = a
	}
}

// Ask returns the request with that ID.
func (c *Chat) Ask(id string) (Ask, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	a, ok := c.asks[id]
	return a, ok
}

// Registry holds at most MaxChats chats in memory. A chat that is not
// running is dropped, the oldest first, to make room.
type Registry struct {
	mu    sync.Mutex
	chats map[string]*Chat
}

// NewRegistry is an empty registry.
func NewRegistry() *Registry { return &Registry{chats: map[string]*Chat{}} }

// Get returns the chat of thread, making it if there is none. It is
// ErrFull when the console holds MaxChats chats and each one is running.
func (r *Registry) Get(thread string) (*Chat, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.getLocked(thread)
}

func (r *Registry) getLocked(thread string) (*Chat, error) {
	if c, ok := r.chats[thread]; ok {
		return c, nil
	}
	for len(r.chats) >= MaxChats {
		var oldest *Chat
		for _, c := range r.chats {
			c.mu.Lock()
			idle, last := !c.running, c.last
			c.mu.Unlock()
			if idle && (oldest == nil || last.Before(oldest.lastTime())) {
				oldest = c
			}
		}
		if oldest == nil {
			return nil, ErrFull
		}
		delete(r.chats, oldest.Thread)
	}
	c := &Chat{Thread: thread}
	r.chats[thread] = c
	return c, nil
}

// Begin returns the chat of thread with a run marked in progress, making the
// chat if there is none. It is one step, so a chat that is about to run is not
// dropped to make room. It is ErrBusy when the chat already runs and ErrFull
// when every chat is running.
func (r *Registry) Begin(thread string, now time.Time) (*Chat, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	c, err := r.getLocked(thread)
	if err != nil {
		return nil, err
	}
	if !c.Begin(now) {
		return nil, ErrBusy
	}
	return c, nil
}

// Lookup returns the chat of thread, if the console holds it.
func (r *Registry) Lookup(thread string) (*Chat, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	c, ok := r.chats[thread]
	return c, ok
}

func (c *Chat) lastTime() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.last
}
