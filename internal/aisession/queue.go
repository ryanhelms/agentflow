package aisession

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"github.com/ryanhelms/agentflow/internal/bus"
	"github.com/ryanhelms/agentflow/internal/config"
)

// Follow-up turns (ADR "Phase 10A follow-up turns"). A turn is queued as
// <session>/queue/<n>.json and <n>.prompt (0600, created with O_EXCL under
// the store lock); the host takes the lowest one after a turn ends with
// end_turn and removes both files before the turn starts. When the session
// will take no more turns, the host closes the queue under the same lock
// (<session>/queue/closed), so no follow-up is accepted that would never
// run. Every queued turn that does not run is dropped: its files are
// removed and ai.session.turn "dropped" is published.

const (
	queueDir        = "queue"
	queueClosedFile = "closed"
	turnsDir        = "turns"
)

// errBadTurn: a queued record that does not load; it is dropped.
var errBadTurn = errors.New("aisession: a queued turn does not load")

// AllowRulesWarning is what the confirmation of a routed turn on a session
// a person started says (owner answer 10).
const AllowRulesWarning = "This session uses your allow rules. The data in this request was written by others and can make it write without asking."

// activeForFollowUp is whether s may still take a turn: an ai run session
// that is not cancelling or ended.
func activeForFollowUp(s Session) bool {
	switch s.State {
	case StateStarting, StateInitializing, StateCreating, StateRunning, StateWaiting, StateIdle:
		return true
	}
	return false
}

// PromptLimit is the most a follow-up prompt may hold: MaxPrompt for ai
// send, MaxDraftPrompt for routed work (a feature is set).
func PromptLimit(f FollowUp) int {
	if f.Feature != "" {
		return MaxDraftPrompt
	}
	return MaxPrompt
}

// CheckFollowUp applies the follow-up rules to s for the requester req
// (R30), the prompt's size and the limits, without writing anything. A
// broken rule is a *Refusal.
func CheckFollowUp(s Session, req Requester, f FollowUp, promptLen, maxTurns int) error {
	switch {
	case req.Kind == RequesterSession || req.Session != "":
		return refuse(RefuseNested, "A session cannot send a turn to a session.", "")
	case req.Kind != RequesterPerson && req.Kind != RequesterAgent:
		return refuse(RefuseNested, "Only a person or an agent may send a turn to a session.", "")
	case s.Kind != "" || s.Elsewhere:
		return refuse(AnswerNotFound, "Only an ai run session takes follow-up turns.", "Start one with agentflow ai run.")
	case !activeForFollowUp(s):
		// None active (the operation table): not_found.
		return refuse(AnswerNotFound, "The session has ended.", "Start a new one with agentflow ai run.")
	case req.Kind == RequesterAgent && s.StartedBy.Kind != RequesterAgent:
		// R30: an agent queues only on a session an agent started.
		return refuse(AnswerNeedsPerson, "An agent may send turns only to a session an agent started.", "Ask the person to run agentflow ai send in their own terminal.")
	case promptLen == 0:
		return errors.New("the prompt is empty")
	case promptLen > PromptLimit(f):
		return fmt.Errorf("the prompt is longer than %d KiB", PromptLimit(f)>>10)
	}
	if maxTurns <= 0 {
		maxTurns = DefaultMaxTurns
	}
	if max(s.Turns, 1)+s.Queued >= maxTurns {
		return refuse(RefuseLimitTurns, fmt.Sprintf("The session has %d turns run or queued, the most ai.sessions.max_turns allows.", max(s.Turns, 1)+s.Queued),
			"Start a new session with agentflow ai run.")
	}
	if s.Queued >= MaxQueued {
		return refuse(RefuseLimitQueue, fmt.Sprintf("%d turns are already queued on the session, the most agentflow allows.", s.Queued),
			"Wait for one to start.")
	}
	return nil
}

// maxTurnsOf is the effective ai.sessions.max_turns, the account layer
// included.
func maxTurnsOf(user *config.User) int {
	if user == nil {
		return DefaultMaxTurns
	}
	return user.AI.Sessions.EffectiveMaxTurns()
}

func queueName(n int, ext string) string { return fmt.Sprintf("%04d%s", n, ext) }

// writeExclusive creates path 0600 with O_EXCL and writes b.
func writeExclusive(path string, b []byte) error {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	_, werr := f.Write(b)
	if cerr := f.Close(); werr == nil {
		werr = cerr
	}
	if werr != nil {
		_ = os.Remove(path)
	}
	return werr
}

// enqueue checks s with check and writes the turn under the store lock.
func (s *fileStore) enqueue(id ID, prompt string, f FollowUp, check func(Session) error) (FollowUp, Session, error) {
	var out Session
	err := s.locked(func() error {
		sess, err := s.read(id)
		if err != nil {
			return err
		}
		if now := s.now(); s.stale(sess, now) {
			s.endLost(&sess, now)
		}
		if err := check(sess); err != nil {
			return err
		}
		dir := s.path(id, queueDir)
		if _, err := os.Stat(filepath.Join(dir, queueClosedFile)); err == nil {
			return refuse(AnswerNotFound, "The session takes no more turns.", "Start a new one with agentflow ai run.")
		}
		if err := mkdirPrivate(dir); err != nil {
			return err
		}
		f.Turn = max(sess.Turns, 1) + sess.Queued + 1
		b, err := json.Marshal(f)
		if err != nil {
			return err
		}
		promptPath := filepath.Join(dir, queueName(f.Turn, ".prompt"))
		if err := writeExclusive(promptPath, []byte(prompt)); err != nil {
			return err
		}
		if err := writeExclusive(filepath.Join(dir, queueName(f.Turn, ".json")), b); err != nil {
			_ = os.Remove(promptPath)
			return err
		}
		sess.Queued++
		if err := s.write(sess); err != nil {
			_ = os.Remove(promptPath)
			_ = os.Remove(filepath.Join(dir, queueName(f.Turn, ".json")))
			return err
		}
		out = sess
		return nil
	})
	return f, out, err
}

// queued lists the queued turn numbers, lowest first; the lock is held.
func (s *fileStore) queuedLocked(id ID) []int {
	entries, err := os.ReadDir(s.path(id, queueDir))
	if err != nil {
		return nil
	}
	var ns []int
	for _, e := range entries {
		name, ok := strings.CutSuffix(e.Name(), ".json")
		if !ok || e.IsDir() {
			continue
		}
		if n, err := strconv.Atoi(name); err == nil && n > 1 {
			ns = append(ns, n)
		}
	}
	slices.Sort(ns)
	return ns
}

// dequeue takes the lowest queued turn: its record and prompt, both files
// removed before it returns, Queued lowered and Turns set to its number.
// With none queued and closeEmpty, the queue is closed in the same lock.
func (s *fileStore) dequeue(id ID, closeEmpty bool) (FollowUp, string, bool, error) {
	var (
		f      FollowUp
		prompt string
		found  bool
	)
	err := s.locked(func() error {
		sess, err := s.read(id)
		if err != nil {
			return err
		}
		dir := s.path(id, queueDir)
		ns := s.queuedLocked(id)
		if len(ns) == 0 {
			if closeEmpty {
				if err := mkdirPrivate(dir); err != nil {
					return err
				}
				return writePrivate(filepath.Join(dir, queueClosedFile), nil)
			}
			return nil
		}
		n := ns[0]
		jsonPath, promptPath := filepath.Join(dir, queueName(n, ".json")), filepath.Join(dir, queueName(n, ".prompt"))
		b, rerr := os.ReadFile(jsonPath)
		p, perr := os.ReadFile(promptPath)
		_ = os.Remove(promptPath)
		_ = os.Remove(jsonPath)
		sess.Queued = max(sess.Queued-1, 0)
		if rerr != nil || perr != nil || json.Unmarshal(b, &f) != nil || f.Turn != n || len(p) > PromptLimit(f) {
			// A record that does not load is dropped, never run.
			f = FollowUp{Turn: n}
			if werr := s.write(sess); werr != nil {
				return werr
			}
			return errBadTurn
		}
		sess.Turns = n
		prompt, found = string(p), true
		return s.write(sess)
	})
	return f, prompt, found, err
}

// dropQueue removes every queued turn and closes the queue, under the
// lock, and returns the dropped records.
func (s *fileStore) dropQueue(id ID) []FollowUp {
	var dropped []FollowUp
	_ = s.locked(func() error {
		dir := s.path(id, queueDir)
		for _, n := range s.queuedLocked(id) {
			var f FollowUp
			if b, err := os.ReadFile(filepath.Join(dir, queueName(n, ".json"))); err == nil && json.Unmarshal(b, &f) == nil {
				dropped = append(dropped, f)
			} else {
				dropped = append(dropped, FollowUp{Turn: n})
			}
		}
		_ = os.RemoveAll(dir)
		if err := mkdirPrivate(dir); err == nil {
			_ = writePrivate(filepath.Join(dir, queueClosedFile), nil)
		}
		if sess, err := s.read(id); err == nil && sess.Queued != 0 {
			sess.Queued = 0
			_ = s.write(sess)
		}
		return nil
	})
	return dropped
}

// writeTurnDraft writes turns/<n>/draft.json (0600).
func (s *fileStore) writeTurnDraft(id ID, n int, b []byte) error {
	dir := s.path(id, turnsDir, strconv.Itoa(n))
	if err := mkdirPrivate(s.path(id, turnsDir)); err != nil {
		return err
	}
	if err := mkdirPrivate(dir); err != nil {
		return err
	}
	return writePrivate(filepath.Join(dir, draftFile), b)
}

// ReadTurnDraft returns the draft.json a routed draft turn wrote, or
// ErrNoSession when there is none (yet).
func ReadTurnDraft(st Store, id ID, turn int) ([]byte, error) {
	if !ValidID(string(id)) || turn < 2 {
		return nil, ErrNoSession
	}
	b, err := os.ReadFile(filepath.Join(st.Dir(id), turnsDir, strconv.Itoa(turn), draftFile))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, ErrNoSession
	}
	return b, err
}

// TurnDrafts lists the turns of id that wrote a draft.json, lowest first.
func TurnDrafts(st Store, id ID) []int {
	entries, err := os.ReadDir(filepath.Join(st.Dir(id), turnsDir))
	if err != nil {
		return nil
	}
	var ns []int
	for _, e := range entries {
		if n, err := strconv.Atoi(e.Name()); err == nil && n > 1 && e.IsDir() {
			if _, err := os.Stat(filepath.Join(st.Dir(id), turnsDir, e.Name(), draftFile)); err == nil {
				ns = append(ns, n)
			}
		}
	}
	slices.Sort(ns)
	return ns
}

// ---- the manager side ----

// FollowUp queues one turn on an active session (ADR "Phase 10A follow-up
// turns"). The requester comes from ctx; R30 and the limits are
// CheckFollowUp's. It writes the queue files and publishes ai.session.turn
// "queued"; the session's host runs the turn after the turns before it.
func (m *manager) FollowUp(ctx context.Context, id ID, prompt string, f FollowUp) (FollowUp, error) {
	req := requester(ctx)
	if selfOrSession(req) {
		return FollowUp{}, refuse(RefuseNested, "A session cannot send a turn to a session.", "")
	}
	st, err := m.store()
	if err != nil {
		return FollowUp{}, err
	}
	if _, err := m.scoped(ctx, st, id); err != nil {
		if errors.Is(err, ErrNoSession) {
			return FollowUp{}, refuse(AnswerNotFound, "There is no such session.", "List the sessions with agentflow ai status.")
		}
		return FollowUp{}, err
	}
	user, _, err := m.o.loadUser()
	if err != nil {
		return FollowUp{}, err
	}
	maxTurns := maxTurnsOf(user)
	f.By = req
	f.Turn = 0
	f.Queued = m.o.Now().UTC()
	if f.Record == "" {
		f.Record = prompt
	}
	f.Record = Sanitize(f.Record, MaxItemText)
	out, sess, err := st.enqueue(id, prompt, f, func(s Session) error {
		return CheckFollowUp(s, req, f, len(prompt), maxTurns)
	})
	if err != nil {
		return FollowUp{}, err
	}
	newEvents(m.o, sess).turn(ctx, sess.ID, out, bus.TurnQueued, "")
	return out, nil
}

// turn publishes ai.session.turn: IDs, codes and counts only.
func (e *events) turn(ctx context.Context, id ID, f FollowUp, state, code string) {
	e.send(ctx, bus.TypeAISessionTurn, bus.AISessionTurn{
		Session: string(id), Turn: f.Turn, State: state, By: requesterKind(f.By.Kind),
		Feature: SanitizeLine(f.Feature, 32), Code: SanitizeLine(code, 64),
	})
}

func requesterKind(k string) string {
	switch k {
	case RequesterPerson, RequesterAgent:
		return k
	}
	return "unknown"
}
