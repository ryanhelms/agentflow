package aisession_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/ryanhelms/agentflow/internal/acp"
	"github.com/ryanhelms/agentflow/internal/acp/acptest"
	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/aisession/aisessiontest"
	"github.com/ryanhelms/agentflow/internal/bus"
	"github.com/ryanhelms/agentflow/internal/config"
)

// Phase 10A follow-up turns (ADR "Phase 10A follow-up turns"), with the
// fake agent's multi-turn mode.

func staySettings(stay time.Duration, maxTurns int) aisessiontest.Settings {
	s := aisessiontest.Settings{AgentStart: true}
	s.Sessions.Stay = &stay
	if maxTurns > 0 {
		s.Sessions.MaxTurns = &maxTurns
	}
	return s
}

func (r *draftRig) run(t *testing.T, ctx context.Context, prompt string) aisession.Session {
	t.Helper()
	s, err := r.m.Start(ctx, aisession.StartRequest{Harness: "drafter", Prompt: prompt, Dir: r.wt, Detach: true})
	if err != nil {
		t.Fatalf("start: %v", err)
	}
	return s
}

// waitFor polls the session until ok holds.
func (r *draftRig) waitFor(t *testing.T, id aisession.ID, what string, ok func(aisession.Session) bool) aisession.Session {
	t.Helper()
	deadline := time.Now().Add(60 * time.Second)
	for {
		s, _, err := r.m.Get(person(context.Background()), id)
		if err == nil && ok(s) {
			return s
		}
		if time.Now().After(deadline) {
			t.Fatalf("session %s: %s did not happen (state %s, turns %d, queued %d, code %q)", id, what, s.State, s.Turns, s.Queued, s.Code)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func idleAfter(turns int) func(aisession.Session) bool {
	return func(s aisession.Session) bool { return s.State == aisession.StateIdle && s.Turns == turns }
}

func (r *draftRig) turnEvents() []bus.AISessionTurn {
	var out []bus.AISessionTurn
	for {
		select {
		case e := <-r.events:
			if e.Type == bus.TypeAISessionTurn {
				var p bus.AISessionTurn
				_ = json.Unmarshal(e.Payload, &p)
				out = append(out, p)
			}
		default:
			return out
		}
	}
}

func prompts(t *testing.T, log string) []string {
	t.Helper()
	var out []string
	for _, e := range readLog(t, log) {
		if e.Method != acp.MethodSessionPrompt {
			continue
		}
		var p struct {
			Prompt []acp.ContentBlock `json:"prompt"`
		}
		_ = json.Unmarshal(e.Params, &p)
		if len(p.Prompt) > 0 {
			out = append(out, p.Prompt[0].Text)
		}
	}
	return out
}

func starts(t *testing.T, log string) int {
	t.Helper()
	n := 0
	for _, e := range readLog(t, log) {
		if e.Dir != "" && e.Method == "" {
			n++
		}
	}
	return n
}

// TestFollowUpTurns: queued turns run in order on one harness process and
// one ACP session; the session waits idle for ai.sessions.stay; a follow-up
// is not a start; max_turns refuses limit_turns; a cancel while idle ends it.
func TestFollowUpTurns(t *testing.T) {
	r := newDraftRig(t, acptest.MultiTurn(), staySettings(time.Minute, 3))
	ctx := person(context.Background())
	s := r.run(t, ctx, "Say hello")
	first := r.waitFor(t, s.ID, "idle after turn 1", idleAfter(1))

	f, err := r.m.FollowUp(ctx, s.ID, "Again", aisession.FollowUp{})
	if err != nil {
		t.Fatalf("follow-up: %v", err)
	}
	if f.Turn != 2 || f.By.Kind != aisession.RequesterPerson {
		t.Errorf("queued %+v", f)
	}
	second := r.waitFor(t, s.ID, "idle after turn 2", idleAfter(2))
	if second.Host.HarnessPID != first.Host.HarnessPID || second.Host.HarnessPID == 0 {
		t.Errorf("harness PID %d, then %d: not the same process", first.Host.HarnessPID, second.Host.HarnessPID)
	}
	if _, err := r.m.FollowUp(ctx, s.ID, "Third", aisession.FollowUp{}); err != nil {
		t.Fatalf("turn 3: %v", err)
	}
	r.waitFor(t, s.ID, "idle after turn 3", idleAfter(3))
	if _, err := r.m.FollowUp(ctx, s.ID, "Fourth", aisession.FollowUp{}); refusal(t, err) != aisession.RefuseLimitTurns {
		t.Errorf("turn 4 past max_turns 3: %v", err)
	}

	if _, err := r.m.Cancel(ctx, s.ID); err != nil {
		t.Fatal(err)
	}
	end := r.d.Wait(t, s.ID, 60*time.Second)
	if end.Code != aisession.CodeCancelled || end.Turns != 3 || end.Queued != 0 {
		t.Errorf("ended %q after %d turns, %d queued", end.Code, end.Turns, end.Queued)
	}
	if got := prompts(t, r.log); strings.Join(got, "|") != "Say hello|Again|Third" {
		t.Errorf("prompts sent: %q", got)
	}
	if n := starts(t, r.log); n != 1 {
		t.Errorf("harness started %d times", n)
	}
	if _, err := os.Stat(filepath.Join(r.home, "ai", "sessions", string(s.ID), "queue")); !os.IsNotExist(err) {
		t.Errorf("the queue outlived the session: %v", err)
	}
	items, _, _ := r.m.Items(ctx, s.ID, 0, 100)
	var answers []string
	for _, it := range items {
		if it.Kind == aisession.ItemMessage {
			answers = append(answers, it.Text)
		}
	}
	if joined := strings.Join(answers, ""); !strings.Contains(joined, "Turn 1 done.") || !strings.Contains(joined, "Turn 3 done.") {
		t.Errorf("transcript messages %q", joined)
	}
	if _, err := r.m.FollowUp(ctx, s.ID, "Late", aisession.FollowUp{}); refusal(t, err) != aisession.AnswerNotFound {
		t.Errorf("a follow-up on an ended session: %v", err)
	}
}

// With the default stay of 0 a session ends after its turn, as in phase 7.
func TestFollowUpStayZeroEndsAsPhase7(t *testing.T) {
	r := newDraftRig(t, acptest.MultiTurn(), aisessiontest.Settings{AgentStart: true})
	ctx := person(context.Background())
	s := r.run(t, ctx, "Say hello")
	end := r.d.Wait(t, s.ID, 60*time.Second)
	if end.Code != aisession.CodeEndTurn || end.Turns != 1 {
		t.Fatalf("ended %q after %d turns", end.Code, end.Turns)
	}
	for _, e := range r.drainAll() {
		if e.Type == bus.TypeAISessionChanged && strings.Contains(string(e.Payload), `"idle"`) {
			t.Errorf("went idle with stay 0: %s", e.Payload)
		}
	}
}

func (r *draftRig) drainAll() []bus.Event {
	var out []bus.Event
	for {
		select {
		case e := <-r.events:
			out = append(out, e)
		default:
			return out
		}
	}
}

// TestFollowUpQueueAndDrop: at most MaxQueued turns wait; a cancel drops
// them, removes their files and publishes ai.session.turn dropped, with
// IDs, codes and counts only.
func TestFollowUpQueueAndDrop(t *testing.T) {
	r := newDraftRig(t, acptest.SessionHang(), aisessiontest.Settings{AgentStart: true})
	ctx := person(context.Background())
	s := r.run(t, ctx, "Work slowly")
	r.waitFor(t, s.ID, "waiting", func(s aisession.Session) bool { return s.State == aisession.StateWaiting })
	for i := range aisession.MaxQueued {
		f, err := r.m.FollowUp(ctx, s.ID, "queued prompt", aisession.FollowUp{})
		if err != nil || f.Turn != i+2 {
			t.Fatalf("queue %d: %+v, %v", i, f, err)
		}
	}
	if _, err := r.m.FollowUp(ctx, s.ID, "one too many", aisession.FollowUp{}); refusal(t, err) != aisession.RefuseLimitQueue {
		t.Errorf("past the queue cap: %v", err)
	}
	queue := filepath.Join(r.home, "ai", "sessions", string(s.ID), "queue")
	entries, _ := os.ReadDir(queue)
	for _, e := range entries {
		info, _ := e.Info()
		if info.Mode().Perm() != 0o600 {
			t.Errorf("%s is %v, want 0600", e.Name(), info.Mode().Perm())
		}
	}
	if len(entries) != 3*aisession.MaxQueued { // record, prompt and MAC
		t.Errorf("queue files: %d", len(entries))
	}
	if _, err := r.m.Cancel(ctx, s.ID); err != nil {
		t.Fatal(err)
	}
	end := r.d.Wait(t, s.ID, 60*time.Second)
	if end.Queued != 0 || end.Turns != 1 {
		t.Errorf("ended with %d turns, %d queued", end.Turns, end.Queued)
	}
	if _, err := os.Stat(queue); !os.IsNotExist(err) {
		t.Errorf("queue files outlived the session: %v", err)
	}
	var queued, dropped int
	for _, e := range r.turnEvents() {
		switch e.State {
		case bus.TurnQueued:
			queued++
		case bus.TurnDropped:
			dropped++
			if e.Code != aisession.CodeCancelled {
				t.Errorf("dropped with code %q", e.Code)
			}
		}
		if e.Session != string(s.ID) || e.By != aisession.RequesterPerson || e.Turn < 2 {
			t.Errorf("turn event %+v", e)
		}
	}
	if queued != aisession.MaxQueued || dropped != aisession.MaxQueued {
		t.Errorf("events: %d queued, %d dropped", queued, dropped)
	}
	if strings.Contains(string(mustJSON(t, r.drainAll())), "queued prompt") {
		t.Error("an event carries the prompt")
	}
}

func mustJSON(t *testing.T, v any) []byte {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// TestAgentSendOnlyOwnSessions: R30. An agent queues only on a session an
// agent started; a session never queues.
func TestAgentSendOnlyOwnSessions(t *testing.T) {
	r := newDraftRig(t, acptest.MultiTurn(), staySettings(time.Minute, 0))
	// One session per worktree: the person's first, then the agent's.
	mine := r.run(t, person(context.Background()), "Say hello")
	r.waitFor(t, mine.ID, "idle", idleAfter(1))
	if _, err := r.m.FollowUp(agentCtx(context.Background()), mine.ID, "Again", aisession.FollowUp{}); refusal(t, err) != aisession.AnswerNeedsPerson {
		t.Errorf("agent on a person's session: %v", err)
	}
	_, _ = r.m.Cancel(person(context.Background()), mine.ID)
	r.d.Wait(t, mine.ID, 60*time.Second)

	theirs := r.run(t, agentCtx(context.Background()), "Say hello")
	r.waitFor(t, theirs.ID, "idle", idleAfter(1))
	if f, err := r.m.FollowUp(agentCtx(context.Background()), theirs.ID, "Again", aisession.FollowUp{}); err != nil || f.By.Kind != aisession.RequesterAgent {
		t.Errorf("agent on an agent's session: %+v, %v", f, err)
	}
	self := aisession.WithRequester(context.Background(), aisession.Requester{Kind: aisession.RequesterSession, Session: theirs.ID})
	if _, err := r.m.FollowUp(self, theirs.ID, "Again", aisession.FollowUp{}); refusal(t, err) != aisession.RefuseNested {
		t.Errorf("a session queueing: %v", err)
	}
	if _, err := r.m.FollowUp(person(context.Background()), aisession.NewID(), "Again", aisession.FollowUp{}); refusal(t, err) != aisession.AnswerNotFound {
		t.Errorf("an unknown session: %v", err)
	}
	_, _ = r.m.Cancel(person(context.Background()), theirs.ID)
	r.d.Wait(t, theirs.ID, 60*time.Second)
}

// TestFollowUpCeiling: R28 and owner answer 10. A person's session keeps
// the person's rules for an untrusted turn the person sends; an agent's
// session keeps confirm; a turn queued by someone other than the starter
// raises the ceiling to confirm from that turn on, and it is never lowered.
func TestFollowUpCeiling(t *testing.T) {
	r := newDraftRig(t, acptest.MultiTurn(), staySettings(time.Minute, 0))
	ctx := person(context.Background())
	s := r.run(t, ctx, "Say hello")
	r.waitFor(t, s.ID, "idle", idleAfter(1))
	if _, err := r.m.FollowUp(ctx, s.ID, "Routed text", aisession.FollowUp{Untrusted: true, Record: "manifest"}); err != nil {
		t.Fatal(err)
	}
	got := r.waitFor(t, s.ID, "turn 2", idleAfter(2))
	if got.Ceiling != "" {
		t.Errorf("a person's session after the person's untrusted turn: ceiling %q", got.Ceiling)
	}

	// A turn from another requester, as a router hand-off queues it.
	aisession.EnqueueForTest(t, r.home, s.ID, "From elsewhere", aisession.FollowUp{
		By: aisession.Requester{Kind: aisession.RequesterAgent, Surface: aisession.SurfaceMCP}, Record: "From elsewhere"})
	got = r.waitFor(t, s.ID, "turn 3", idleAfter(3))
	if got.Ceiling != aisession.CeilingConfirm {
		t.Errorf("after another requester's turn: ceiling %q, want confirm", got.Ceiling)
	}
	if _, err := r.m.FollowUp(ctx, s.ID, "Back to me", aisession.FollowUp{}); err != nil {
		t.Fatal(err)
	}
	got = r.waitFor(t, s.ID, "turn 4", idleAfter(4))
	if got.Ceiling != aisession.CeilingConfirm {
		t.Errorf("the ceiling was lowered to %q", got.Ceiling)
	}
	items, _, _ := r.m.Items(ctx, s.ID, 0, 200)
	raised := 0
	for _, it := range items {
		if it.Kind == aisession.ItemInfo && strings.Contains(string(it.Data), `"ceiling":"confirm"`) {
			raised++
		}
	}
	if raised != 1 {
		t.Errorf("ceiling raised %d times in the transcript", raised)
	}
	_, _ = r.m.Cancel(ctx, s.ID)
	r.d.Wait(t, s.ID, 60*time.Second)

	agent := r.run(t, agentCtx(context.Background()), "Say hello")
	r.waitFor(t, agent.ID, "idle", idleAfter(1))
	if agent.Ceiling != aisession.CeilingConfirm {
		t.Fatalf("an agent's session: ceiling %q", agent.Ceiling)
	}
	if _, err := r.m.FollowUp(ctx, agent.ID, "A person's turn", aisession.FollowUp{}); err != nil {
		t.Fatal(err)
	}
	if got := r.waitFor(t, agent.ID, "turn 2", idleAfter(2)); got.Ceiling != aisession.CeilingConfirm {
		t.Errorf("an agent's session after a person's turn: ceiling %q", got.Ceiling)
	}
	_, _ = r.m.Cancel(ctx, agent.ID)
	r.d.Wait(t, agent.ID, 60*time.Second)
}

// TestRoutedDraftTurn: a routed draft turn's answer becomes
// turns/<n>/draft.json through FinishDraft, the transcript never holds its
// words, ai.draft.finished names the turn, and nothing is applied.
func TestRoutedDraftTurn(t *testing.T) {
	r := newDraftRig(t, acptest.MultiTurn(), staySettings(time.Minute, 0))
	writeFile(t, filepath.Join(r.wt, "notes.txt"), "hello\n")
	before := gitStatus(t, r.wt)
	ctx := person(context.Background())
	s := r.run(t, ctx, "Say hello")
	r.waitFor(t, s.ID, "idle", idleAfter(1))
	f, err := r.m.FollowUp(ctx, s.ID, draftPrompt, aisession.FollowUp{Feature: "commit", Record: "manifest: feature commit, 1 part",
		Untrusted: true, Targets: []byte(`{"feature":"commit"}`)})
	if err != nil {
		t.Fatal(err)
	}
	r.waitFor(t, s.ID, "turn 2", idleAfter(2))
	st, _ := aisession.OpenStore(r.home)
	b, err := aisession.ReadTurnDraft(st, s.ID, f.Turn)
	if err != nil {
		t.Fatalf("turn draft: %v", err)
	}
	var doc map[string]any
	if err := json.Unmarshal(b, &doc); err != nil || doc["state"] != "ready" || doc["turn"] != float64(2) {
		t.Errorf("draft.json %s (%v)", b, err)
	}
	info, _ := os.Stat(filepath.Join(st.Dir(s.ID), "turns", "2", "draft.json"))
	if info == nil || info.Mode().Perm() != 0o600 {
		t.Errorf("turns/2/draft.json mode: %v", info)
	}
	want := acptest.DraftAnswers[acptest.DraftValid]["commit"]
	r.mu.Lock()
	calls := r.finished
	r.mu.Unlock()
	if len(calls) != 1 || calls[0].answer != want || calls[0].targets != `{"feature":"commit"}` || calls[0].stopReason != aisession.CodeEndTurn {
		t.Errorf("FinishDraft calls %+v", calls)
	}
	if got := aisession.TurnDrafts(st, s.ID); len(got) != 1 || got[0] != 2 {
		t.Errorf("turn drafts %v", got)
	}
	items, _, _ := r.m.Items(ctx, s.ID, 0, 200)
	for _, it := range items {
		if strings.Contains(it.Text, "feat: add notes") {
			t.Errorf("the transcript holds the draft's words: %+v", it)
		}
	}
	var finished bool
	for _, e := range r.drainAll() {
		if e.Type == bus.TypeAIDraftFinished {
			var p bus.AIDraftFinished
			_ = json.Unmarshal(e.Payload, &p)
			finished = p.Turn == 2 && p.Session == string(s.ID)
		}
	}
	if !finished {
		t.Error("no ai.draft.finished for turn 2")
	}
	if got := gitStatus(t, r.wt); got != before {
		t.Errorf("the worktree changed:\n%s", got)
	}
	_, _ = r.m.Cancel(ctx, s.ID)
	r.d.Wait(t, s.ID, 60*time.Second)
}

// TestCheckFollowUp is the rule table of CheckFollowUp.
func TestCheckFollowUp(t *testing.T) {
	personReq := aisession.Requester{Kind: aisession.RequesterPerson}
	agentReq := aisession.Requester{Kind: aisession.RequesterAgent}
	running := aisession.Session{State: aisession.StateRunning, Turns: 1, StartedBy: personReq}
	for _, c := range []struct {
		name string
		s    aisession.Session
		req  aisession.Requester
		f    aisession.FollowUp
		n    int
		code string
	}{
		{"person", running, personReq, aisession.FollowUp{}, 5, ""},
		{"idle", with(running, func(s *aisession.Session) { s.State = aisession.StateIdle }), personReq, aisession.FollowUp{}, 5, ""},
		{"agent on a person's", running, agentReq, aisession.FollowUp{}, 5, aisession.AnswerNeedsPerson},
		{"agent on an agent's", with(running, func(s *aisession.Session) { s.StartedBy = agentReq }), agentReq, aisession.FollowUp{}, 5, ""},
		{"session", running, aisession.Requester{Kind: aisession.RequesterSession}, aisession.FollowUp{}, 5, aisession.RefuseNested},
		{"draft", with(running, func(s *aisession.Session) { s.Kind = aisession.KindDraft }), personReq, aisession.FollowUp{}, 5, aisession.AnswerNotFound},
		{"delegate", with(running, func(s *aisession.Session) { s.Kind = aisession.KindDelegate }), personReq, aisession.FollowUp{}, 5, aisession.AnswerNotFound},
		{"cancelling", with(running, func(s *aisession.Session) { s.State = aisession.StateCancelling }), personReq, aisession.FollowUp{}, 5, aisession.AnswerNotFound},
		{"ended", with(running, func(s *aisession.Session) { s.State = aisession.StateEnded }), personReq, aisession.FollowUp{}, 5, aisession.AnswerNotFound},
		{"max turns", with(running, func(s *aisession.Session) { s.Turns, s.Queued = 3, 2 }), personReq, aisession.FollowUp{}, 5, aisession.RefuseLimitTurns},
		{"queue", with(running, func(s *aisession.Session) { s.Queued = aisession.MaxQueued }), personReq, aisession.FollowUp{}, 10, aisession.RefuseLimitQueue},
	} {
		err := aisession.CheckFollowUp(c.s, c.req, c.f, 5, c.n)
		if c.code == "" {
			if err != nil {
				t.Errorf("%s: %v", c.name, err)
			}
			continue
		}
		if got := refusal(t, err); got != c.code {
			t.Errorf("%s: %s, want %s", c.name, got, c.code)
		}
	}
	if err := aisession.CheckFollowUp(running, personReq, aisession.FollowUp{}, aisession.MaxPrompt+1, 5); err == nil {
		t.Error("an ai send prompt past 4 KiB was accepted")
	}
	if err := aisession.CheckFollowUp(running, personReq, aisession.FollowUp{Feature: "commit"}, aisession.MaxPrompt+1, 5); err != nil {
		t.Errorf("a routed prompt past 4 KiB: %v", err)
	}
}

func with(s aisession.Session, fn func(*aisession.Session)) aisession.Session {
	fn(&s)
	return s
}

// TestTurnEvents: a follow-up publishes queued, started and ended, in that
// order, with IDs, codes and counts only: never the prompt.
func TestTurnEvents(t *testing.T) {
	r := newDraftRig(t, acptest.MultiTurn(), staySettings(time.Minute, 0))
	ctx := person(context.Background())
	s := r.run(t, ctx, "Say hello")
	r.waitFor(t, s.ID, "idle", idleAfter(1))
	r.drainAll()
	if _, err := r.m.FollowUp(ctx, s.ID, "a secret-free follow-up prompt", aisession.FollowUp{}); err != nil {
		t.Fatal(err)
	}
	r.waitFor(t, s.ID, "turn 2", idleAfter(2))
	all := r.drainAll()
	var states []string
	for _, e := range all {
		if strings.Contains(string(e.Payload), "follow-up prompt") {
			t.Errorf("%s carries the prompt: %s", e.Type, e.Payload)
		}
		if e.Type != bus.TypeAISessionTurn {
			continue
		}
		if e.Worktree == "" {
			t.Errorf("turn event without its scope: %+v", e)
		}
		var p bus.AISessionTurn
		_ = json.Unmarshal(e.Payload, &p)
		if p.Session != string(s.ID) || p.Turn != 2 || p.By != aisession.RequesterPerson {
			t.Errorf("payload %+v", p)
		}
		states = append(states, p.State)
		if p.State == bus.TurnEnded && p.Code != aisession.CodeEndTurn {
			t.Errorf("ended with code %q", p.Code)
		}
	}
	if strings.Join(states, ",") != "queued,started,ended" {
		t.Errorf("turn states %v", states)
	}
	_, _ = r.m.Cancel(ctx, s.ID)
	r.d.Wait(t, s.ID, 60*time.Second)
}

// M1: an ai send prompt is sanitized once, before it is queued: the file,
// the prompt the harness gets and the transcript hold the same bytes as
// the confirmation summary, whatever hidden characters the caller added.
func TestSendPromptIsSanitized(t *testing.T) {
	r := newDraftRig(t, acptest.MultiTurn(), staySettings(time.Minute, 0))
	ctx := person(context.Background())
	s := r.run(t, ctx, "Say hello")
	r.waitFor(t, s.ID, "idle", idleAfter(1))
	raw := "Run the tests" + "\U000E0041\U000E0042\u202e\u200b"
	want := aisession.Sanitize(raw, aisession.MaxPrompt)
	if want == raw {
		t.Fatal("the test prompt holds nothing Sanitize removes")
	}
	f, err := r.m.FollowUp(ctx, s.ID, raw, aisession.FollowUp{})
	if err != nil {
		t.Fatal(err)
	}
	if f.Record != want {
		t.Errorf("record %q, want %q", f.Record, want)
	}
	r.waitFor(t, s.ID, "turn 2", idleAfter(2))
	got := prompts(t, r.log)
	if len(got) != 2 || got[1] != want {
		t.Errorf("the harness got %q, want %q", got, want)
	}
	items, _, _ := r.m.Items(ctx, s.ID, 0, 200)
	var shown []string
	for _, it := range items {
		if it.Kind == aisession.ItemPrompt {
			shown = append(shown, it.Text)
		}
	}
	if len(shown) != 2 || shown[1] != want {
		t.Errorf("transcript prompts %q", shown)
	}
	_, _ = r.m.Cancel(ctx, s.ID)
	r.d.Wait(t, s.ID, 60*time.Second)
}

// M3: the host runs only the turn it expects, within max_turns, with a
// valid MAC. A record written straight into the store, or one past
// max_turns, is dropped, and the session goes on.
func TestForgedAndExtraTurnsAreDropped(t *testing.T) {
	r := newDraftRig(t, acptest.MultiTurn(), staySettings(time.Minute, 2))
	ctx := person(context.Background())
	s := r.run(t, ctx, "Say hello")
	r.waitFor(t, s.ID, "idle", idleAfter(1))
	st, _ := aisession.OpenStore(r.home)

	// An unsigned record and prompt, counted in session.json.
	dir := filepath.Join(st.Dir(s.ID), "queue")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(aisession.FollowUp{Turn: 2, By: aisession.Requester{Kind: aisession.RequesterPerson}, Record: "forged"})
	_ = os.WriteFile(filepath.Join(dir, "0002.prompt"), []byte("forged"), 0o600)
	if _, err := st.Update(s.ID, func(s *aisession.Session) error { s.Queued++; return nil }); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(dir, "0002.json"), b, 0o600)
	r.waitFor(t, s.ID, "the forged turn dropped", func(s aisession.Session) bool { return s.Queued == 0 })

	// A real turn still runs as turn 2.
	if f, err := r.m.FollowUp(ctx, s.ID, "Again", aisession.FollowUp{}); err != nil || f.Turn != 2 {
		t.Fatalf("follow-up after the drop: %+v, %v", f, err)
	}
	r.waitFor(t, s.ID, "turn 2", idleAfter(2))
	// Past max_turns 2, even signed: dropped limit_turns.
	aisession.EnqueueForTest(t, r.home, s.ID, "Third", aisession.FollowUp{By: aisession.Requester{Kind: aisession.RequesterPerson}})
	r.waitFor(t, s.ID, "the extra turn dropped", func(s aisession.Session) bool { return s.Queued == 0 })
	time.Sleep(300 * time.Millisecond)
	if got := prompts(t, r.log); strings.Join(got, "|") != "Say hello|Again" {
		t.Errorf("prompts sent: %q", got)
	}
	codes := map[string]int{}
	for _, e := range r.turnEvents() {
		if e.State == bus.TurnDropped {
			codes[e.Code]++
		}
	}
	if codes[aisession.CodeProtocol] != 1 || codes[aisession.RefuseLimitTurns] != 1 {
		t.Errorf("dropped codes %v", codes)
	}
	if s, _, _ := r.m.Get(ctx, s.ID); s.Turns != 2 || s.State != aisession.StateIdle {
		t.Errorf("after the drops: %d turns, %s", s.Turns, s.State)
	}
	_, _ = r.m.Cancel(ctx, s.ID)
	r.d.Wait(t, s.ID, 60*time.Second)
}

// F1: between turns every file, terminal and permission request is
// refused between_turns, and the turn's terminals are killed when it ends.
func TestRequestsBetweenTurnsAreRefused(t *testing.T) {
	pidFile := filepath.Join(t.TempDir(), "pid")
	bin := script(t, "sleeper", "echo $$ > \"$1\"\nexec /bin/sleep 30\n")
	script := acptest.MultiTurn()
	script.Steps = []acptest.Step{{Ask: &acptest.Ask{Terminal: acptest.JSON(map[string]any{"command": "sleeper", "args": []string{pidFile}, "cwd": "{cwd}"})}}, {Sleep: "1s"}}
	script.After = []acptest.Step{
		{Ask: &acptest.Ask{Read: acptest.JSON(map[string]any{"path": "{cwd}/notes.txt"})}},
		{Ask: &acptest.Ask{Terminal: acptest.JSON(map[string]any{"command": "sleeper", "args": []string{pidFile}, "cwd": "{cwd}"})}},
		{Ask: &acptest.Ask{Permission: acptest.JSON(map[string]any{
			"toolCall": map[string]any{"toolCallId": "late", "title": "Late edit", "kind": acp.ToolEdit, "status": acp.ToolPending},
			"options":  []map[string]any{{"optionId": "allow-once", "name": "Allow once", "kind": acp.AllowOnce}, {"optionId": "reject-once", "name": "Reject", "kind": acp.RejectOnce}},
		})}},
	}
	set := staySettings(time.Minute, 0)
	set.Rules = map[string]config.AIRule{"sleeper": {Kind: config.AIRuleKindTerminal, Match: "sleeper", Decision: config.AIDecisionAllow}}
	r := newDraftRigWith(t, acptest.Script{Session: script}, set, bin)
	writeFile(t, filepath.Join(r.wt, "notes.txt"), "hello\n")
	ctx := person(context.Background())
	s := r.run(t, ctx, "Start a sleeper")
	r.waitFor(t, s.ID, "idle", idleAfter(1))

	var pid int
	deadline := time.Now().Add(10 * time.Second)
	for pid == 0 && time.Now().Before(deadline) {
		if b, err := os.ReadFile(pidFile); err == nil {
			pid, _ = strconv.Atoi(strings.TrimSpace(string(b)))
		}
		time.Sleep(20 * time.Millisecond)
	}
	if pid == 0 {
		t.Fatalf("the turn's terminal never started: %+v", readLog(t, r.log))
	}
	for alive(pid) && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if alive(pid) {
		t.Error("the turn's terminal outlived the turn")
	}

	var after []acptest.LogEntry
	for time.Now().Before(deadline) {
		after = after[:0]
		for _, e := range readLog(t, r.log) {
			if e.Asked != "" {
				after = append(after, e)
			}
		}
		if len(after) >= 4 {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if len(after) != 4 {
		t.Fatalf("asks logged: %+v", after)
	}
	for _, e := range after[1:3] {
		if e.ErrData != aisession.VerdictBetweenTurns {
			t.Errorf("%s between turns: code %d, %q", e.Asked, e.Code, e.ErrData)
		}
	}
	if !strings.Contains(string(after[3].Answer), "reject-once") {
		t.Errorf("permission between turns answered %s", after[3].Answer)
	}
	_, _ = r.m.Cancel(ctx, s.ID)
	r.d.Wait(t, s.ID, 60*time.Second)
	got, _, _ := r.m.Get(ctx, s.ID)
	if got.Counters.Denied < 3 || got.Counters.Asks != 0 {
		t.Errorf("counters %+v", got.Counters)
	}
}

func alive(pid int) bool { return syscall.Kill(pid, 0) == nil }

// Ruling 4: a routed draft turn whose answer passes MaxDraftAnswer fails
// only that draft (answer_too_large, nothing of the answer used); the
// session goes on and takes the next turn.
func TestRoutedDraftTurnTooLargeKeepsTheSession(t *testing.T) {
	r := newDraftRig(t, acptest.MultiTurn(), staySettings(time.Minute, 0))
	ctx := person(context.Background())
	s := r.run(t, ctx, "Say hello")
	r.waitFor(t, s.ID, "idle", idleAfter(1))
	prompt := acptest.DraftPromptPrefix + acptest.MultiTurnOversize + "\nthe frame\n"
	if _, err := r.m.FollowUp(ctx, s.ID, prompt, aisession.FollowUp{Feature: acptest.MultiTurnOversize, Record: "manifest", Targets: []byte(`{}`)}); err != nil {
		t.Fatal(err)
	}
	r.waitFor(t, s.ID, "turn 2", idleAfter(2))
	r.mu.Lock()
	calls := r.finished
	r.mu.Unlock()
	if len(calls) != 1 || calls[0].stopReason != aisession.CodeAnswerTooLarge || calls[0].answer != "" {
		t.Errorf("FinishDraft calls: %d, stop %q, answer %d bytes", len(calls), calls[0].stopReason, len(calls[0].answer))
	}
	if _, err := r.m.FollowUp(ctx, s.ID, "Again", aisession.FollowUp{}); err != nil {
		t.Fatal(err)
	}
	got := r.waitFor(t, s.ID, "turn 3", idleAfter(3))
	if got.State != aisession.StateIdle || got.Code != "" {
		t.Errorf("the session after the oversize draft: %s %q", got.State, got.Code)
	}
	_, _ = r.m.Cancel(ctx, s.ID)
	r.d.Wait(t, s.ID, 60*time.Second)
}

// waitPid returns the pid a test script wrote to path, 0 if none within d.
func waitPid(path string, d time.Duration) int {
	deadline := time.Now().Add(d)
	for time.Now().Before(deadline) {
		if b, err := os.ReadFile(path); err == nil {
			if n, _ := strconv.Atoi(strings.TrimSpace(string(b))); n > 0 {
				return n
			}
		}
		time.Sleep(20 * time.Millisecond)
	}
	return 0
}

// F1: an ask still waiting when its turn ends is denied then, as on
// cancel, and an allow sent afterwards does nothing: no terminal starts and
// no file is written. The session goes running, then idle, and the next
// turn runs.
func TestAskWaitingAtTurnEndIsDenied(t *testing.T) {
	pidFile := filepath.Join(t.TempDir(), "pid")
	bin := script(t, "sleeper", "echo $$ > \"$1\"\nexec /bin/sleep 30\n")
	for _, c := range []struct {
		name string
		ask  *acptest.Ask
	}{
		{"terminal", &acptest.Ask{Terminal: acptest.JSON(map[string]any{"command": "sleeper", "args": []string{pidFile}, "cwd": "{cwd}"})}},
		{"write", &acptest.Ask{Write: acptest.JSON(map[string]any{"path": "{cwd}/late.txt", "content": "late\n"})}},
	} {
		t.Run(c.name, func(t *testing.T) {
			sc := acptest.MultiTurn()
			sc.Steps = []acptest.Step{{Async: true, Ask: c.ask}, {Sleep: "1s"}}
			r := newDraftRigWith(t, acptest.Script{Session: sc}, staySettings(time.Minute, 0), bin)
			ctx := person(context.Background())
			s := r.run(t, ctx, "Ask and end the turn")
			var a aisession.AskRecord
			deadline := time.Now().Add(10 * time.Second)
			for a.ID == "" && time.Now().Before(deadline) {
				if _, asks, err := r.m.Get(ctx, s.ID); err == nil && len(asks) > 0 {
					a = asks[0]
				}
				time.Sleep(10 * time.Millisecond)
			}
			if a.ID == "" {
				t.Fatal("no ask was held")
			}
			got := r.waitFor(t, s.ID, "idle after turn 1", idleAfter(1))
			if _, asks, _ := r.m.Get(ctx, s.ID); len(asks) != 0 {
				t.Errorf("asks still held while idle: %d", len(asks))
			}
			_, _ = r.m.Answer(ctx, aisession.AnswerRequest{Session: s.ID, Ask: a.ID, Decision: aisession.Allow, Fingerprint: a.Fingerprint})
			if pid := waitPid(pidFile, time.Second); pid != 0 {
				t.Errorf("the terminal started after its turn ended (pid %d)", pid)
			}
			if _, err := os.Stat(filepath.Join(r.wt, "late.txt")); err == nil {
				t.Error("the file was written after its turn ended")
			}
			var answered bool
			for _, e := range readLog(t, r.log) {
				if e.Asked != "" && e.Asked != acp.MethodRequestPermission {
					answered = true
					if e.Code != acp.CodeRequestCancelled {
						t.Errorf("%s answered code %d, want cancelled", e.Asked, e.Code)
					}
				}
			}
			if !answered {
				t.Error("the ask was never answered")
			}
			if _, err := r.m.FollowUp(ctx, s.ID, "Again", aisession.FollowUp{}); err != nil {
				t.Fatal(err)
			}
			got = r.waitFor(t, s.ID, "turn 2", idleAfter(2))
			if got.State != aisession.StateIdle {
				t.Errorf("after turn 2: %s", got.State)
			}
			_, _ = r.m.Cancel(ctx, s.ID)
			r.d.Wait(t, s.ID, 60*time.Second)
		})
	}
}

// F1: an allowed terminal asked for in the turn's last instant either
// starts inside the turn, and is killed with it, or is refused; it never
// runs while the session is idle.
func TestLastInstantTerminalDoesNotOutliveTheTurn(t *testing.T) {
	for i := range 4 {
		pidFile := filepath.Join(t.TempDir(), "pid")
		bin := script(t, "sleeper", "echo $$ > \"$1\"\nexec /bin/sleep 30\n")
		sc := acptest.MultiTurn()
		sc.Steps = []acptest.Step{{Async: true, Ask: &acptest.Ask{Terminal: acptest.JSON(map[string]any{"command": "sleeper", "args": []string{pidFile}, "cwd": "{cwd}"})}}}
		set := staySettings(time.Minute, 0)
		set.Rules = map[string]config.AIRule{"sleeper": {Kind: config.AIRuleKindTerminal, Match: "sleeper", Decision: config.AIDecisionAllow}}
		r := newDraftRigWith(t, acptest.Script{Session: sc}, set, bin)
		ctx := person(context.Background())
		s := r.run(t, ctx, "Start")
		r.waitFor(t, s.ID, "idle", idleAfter(1))
		if pid := waitPid(pidFile, time.Second); pid != 0 {
			deadline := time.Now().Add(3 * time.Second)
			for alive(pid) && time.Now().Before(deadline) {
				time.Sleep(20 * time.Millisecond)
			}
			if alive(pid) {
				t.Errorf("run %d: the terminal runs while the session is idle (pid %d)", i, pid)
			}
		}
		_, _ = r.m.Cancel(ctx, s.ID)
		r.d.Wait(t, s.ID, 60*time.Second)
	}
}
