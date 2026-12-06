package webui

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/app"
	"github.com/ryanhelms/agentflow/internal/assistant"
	"github.com/ryanhelms/agentflow/internal/command"
	"github.com/ryanhelms/agentflow/internal/policy"
)

// The console's Assistant (docs/design/ui/assistant.md; ADR "Console
// assistant: AG-UI over an in-process ACP session"). A chat is one ACP
// session of one harness, hosted in this process; the routes below only
// speak HTTP. They sit behind the console's session, origin and
// request-header checks, and start and cancel the session and answer its
// requests through the same commands as the rest of the console (ai.run,
// ai.respond, ai.cancel), as a person at the console.
//
// The person's Approve is the confirmation of ai.run: the confirm token
// stays in memory, under a random confirm ID the page gets. A console has no
// free prompts after the start (ai.send refuses it), so each message of a
// chat starts a session of its own and asks again.

const (
	// AssistantHarness is the one harness the Assistant runs.
	AssistantHarness = "claude-acp"
	// AIRunCommand is the Spec that starts the session.
	AIRunCommand = "ai.run"

	assistantMaxBody  = 256 << 10
	assistantOutBuf   = 1024
	assistantCallTime = 30 * time.Second
)

// assistantHarness, assistantHeartbeat and assistantPoll are variables for
// tests.
var (
	assistantHarness   = AssistantHarness
	assistantHeartbeat = 15 * time.Second
	assistantPoll      = 750 * time.Millisecond
)

// AssistantBackend is what the daemon needs from the session layer and
// cannot import: internal/command/ops sets it (it imports this package).
// Host runs a started session until it ends; State reads its state.
var AssistantBackend struct {
	Host  func(ctx context.Context, a *app.App, id aisession.ID, h aisession.HostOptions) (aisession.Session, error)
	State func(ctx context.Context, a *app.App, id aisession.ID) (aisession.State, error)
}

var assistantRunIDRule = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

func (s *server) chats() *assistant.Registry {
	s.assistantOnce.Do(func() {
		s.assistantChats = assistant.NewRegistry()
		s.assistantCtx, s.assistantStop = context.WithCancel(context.Background())
	})
	return s.assistantChats
}

// drainAssistant ends every chat that is running (a confirmation that waits is declined, a
// session is cancelled) and waits until each chat's goroutines, the session hosts among them,
// have returned, so that nothing writes into the session home afterwards. It is what the daemon
// does as it stops with a live session, and what the tests' rig does before the test's
// directories are removed. It reports a chat that does not end within timeout.
func (s *server) drainAssistant(timeout time.Duration) error {
	s.chats()
	s.assistantStop()
	done := make(chan struct{})
	go func() { s.assistantRuns.Wait(); close(done) }()
	select {
	case <-done:
		return nil
	case <-time.After(timeout):
		return fmt.Errorf("an Assistant chat did not end within %s", timeout)
	}
}

// drainAssistants drains every console of the daemon.
func (d *daemon) drainAssistants(timeout time.Duration) {
	d.mu.Lock()
	var servers []*server
	for _, ws := range d.live {
		servers = append(servers, ws.server)
	}
	d.mu.Unlock()
	for _, s := range servers {
		if err := s.drainAssistant(timeout); err != nil {
			fmt.Fprintln(os.Stderr, "agentflow:", err)
		}
	}
}

// assistantRunInput is the part of AG-UI's RunAgentInput the console uses.
// Everything else (state, tools, context, forwardedProps) is ignored.
type assistantRunInput struct {
	ThreadID string `json:"threadId"`
	RunID    string `json:"runId"`
	Messages []struct {
		Role    string          `json:"role"`
		Content json.RawMessage `json:"content"`
	} `json:"messages"`
}

// prompt is the text of the last user message.
func (in assistantRunInput) prompt() string {
	for i := len(in.Messages) - 1; i >= 0; i-- {
		m := in.Messages[i]
		if m.Role != "user" {
			continue
		}
		var text string
		if json.Unmarshal(m.Content, &text) == nil {
			return strings.TrimSpace(text)
		}
		var parts []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		}
		if json.Unmarshal(m.Content, &parts) == nil {
			var b strings.Builder
			for _, p := range parts {
				if p.Type == "text" {
					b.WriteString(p.Text)
				}
			}
			return strings.TrimSpace(b.String())
		}
		return ""
	}
	return ""
}

func readAssistantBody(w http.ResponseWriter, r *http.Request, limit int64, v any) bool {
	if media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || media != "application/json" {
		problem(w, http.StatusUnsupportedMediaType, "expected application/json")
		return false
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	if err != nil {
		problem(w, http.StatusRequestEntityTooLarge, "request body too large")
		return false
	}
	// Unknown fields are fine: RunAgentInput carries more than the console uses.
	dec := json.NewDecoder(bytes.NewReader(raw))
	if dec.Decode(v) != nil {
		problem(w, http.StatusBadRequest, "invalid request body")
		return false
	}
	if dec.Decode(&struct{}{}) != io.EOF {
		problem(w, http.StatusBadRequest, "expected a single request")
		return false
	}
	return true
}

// assistantRunState is one run's channel to its stream. The drive goroutine sends;
// the HTTP handler writes. gone is closed when the page left, fin when the
// run is over.
type assistantRunState struct {
	out      chan assistant.Event
	gone     chan struct{}
	fin      chan struct{}
	goneOnce sync.Once
}

func newAssistantRunState() *assistantRunState {
	return &assistantRunState{out: make(chan assistant.Event, assistantOutBuf), gone: make(chan struct{}), fin: make(chan struct{})}
}

func (r *assistantRunState) send(e assistant.Event) {
	select {
	case r.out <- e:
	case <-r.gone:
	case <-r.fin:
	}
}

func (r *assistantRunState) leave() { r.goneOnce.Do(func() { close(r.gone) }) }

func (s *server) assistantRun(w http.ResponseWriter, r *http.Request) {
	var in assistantRunInput
	if !readAssistantBody(w, r, assistantMaxBody, &in) {
		return
	}
	prompt := in.prompt()
	if !assistant.ValidThread(in.ThreadID) || prompt == "" {
		problem(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if len(prompt) > aisession.MaxPrompt {
		// The Manager would cut it: the person approves exactly what runs.
		problem(w, http.StatusBadRequest, fmt.Sprintf("the message is longer than %d KiB", aisession.MaxPrompt>>10))
		return
	}
	runID := in.RunID
	if !assistantRunIDRule.MatchString(runID) {
		b := make([]byte, 8)
		_, _ = rand.Read(b)
		runID = "run_" + hex.EncodeToString(b)
	}
	cmd, ok := aiCommands().Lookup(AIRunCommand)
	jc, isJSON := cmd.(command.JSONCommand)
	if !ok || !isJSON || AssistantBackend.Host == nil {
		problem(w, http.StatusServiceUnavailable, "the Assistant is not available in this build")
		return
	}
	if !allowAI(s, aiNow()) {
		problem(w, http.StatusTooManyRequests, "too many requests: wait a minute")
		return
	}
	chat, err := s.chats().Begin(in.ThreadID, aiNow())
	switch {
	case errors.Is(err, assistant.ErrBusy):
		problem(w, http.StatusConflict, "this chat is already running")
		return
	case err != nil:
		problem(w, http.StatusTooManyRequests, "too many chats are running")
		return
	}
	run := newAssistantRunState()
	s.assistantRuns.Add(1)
	go func() {
		defer s.assistantRuns.Done()
		s.assistantDrive(chat, run, jc, runID, prompt)
	}()
	s.assistantStream(w, r, run)
}

// assistantStream writes the run's events as server-sent events until the
// run is over or the page leaves. A page that leaves does not stop the
// session: the person cancels it.
func (s *server) assistantStream(w http.ResponseWriter, r *http.Request, run *assistantRunState) {
	defer run.leave()
	rc := http.NewResponseController(w)
	_ = rc.SetReadDeadline(time.Time{})
	_ = rc.SetWriteDeadline(time.Time{})
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	if rc.Flush() != nil {
		return
	}
	write := func(e assistant.Event) error {
		if _, err := fmt.Fprintf(w, "data: %s\n\n", e.JSON()); err != nil {
			return err
		}
		return rc.Flush()
	}
	ping := time.NewTicker(assistantHeartbeat)
	defer ping.Stop()
	for {
		select {
		case e := <-run.out:
			if write(e) != nil {
				return
			}
		case <-run.fin:
			for {
				select {
				case e := <-run.out:
					if write(e) != nil {
						return
					}
				default:
					return
				}
			}
		case <-ping.C:
			if _, err := io.WriteString(w, ": ping\n\n"); err != nil || rc.Flush() != nil {
				return
			}
		case <-r.Context().Done():
			return
		}
	}
}

// assistantFailure is the RUN_ERROR for an error of ai.run: agentflow's own
// refusal code, message and fix.
func assistantFailure(err error) assistant.Event {
	var ref *aisession.Refusal
	if errors.As(err, &ref) {
		return assistant.Failed(ref.Code, ref.Message, ref.Fix)
	}
	if c := policy.ErrorCode(err); c != "" {
		return assistant.Failed("refused", "What the assistant would start changed since you saw it, so nothing started.", "Ask again and read the new summary.")
	}
	fmt.Fprintln(os.Stderr, "agentflow: the console assistant failed to start a session")
	return assistant.Failed("error", "The assistant did not start.", "Ask again.")
}

// assistantCall runs command name as a person at the console.
func (s *server) assistantCall(ctx context.Context, a *app.App, jc command.JSONCommand, input []byte, token string) command.JSONResult {
	ctx, cancel := context.WithTimeout(ctx, assistantCallTime)
	defer cancel()
	inv := command.NewInvoker(command.Options{Auditor: command.AuditLog{}})
	return jc.InvokeJSON(consoleRequester(ctx), inv, a, input, token, command.Origin{Source: "daemon", Client: aiClient})
}

// assistantDrive runs one chat run: it asks for the person's approval,
// starts the session, hosts it and translates what it records. It outlives
// the HTTP request on purpose.
func (s *server) assistantDrive(chat *assistant.Chat, run *assistantRunState, runJC command.JSONCommand, runID, prompt string) {
	defer close(run.fin)
	defer chat.End(aiNow())
	run.send(assistant.Started(chat.Thread, runID))
	ctx := consoleRequester(s.assistantCtx)
	input, _ := json.Marshal(map[string]string{"harness": assistantHarness, "prompt": prompt})

	a, err := app.Open(ctx, s.repo.Dir, aiClient)
	if err != nil {
		run.send(assistant.Failed("error", "The assistant could not open the repository.", ""))
		return
	}
	res := s.assistantCall(ctx, a, runJC, input, "")
	if res.Err != nil {
		run.send(assistantFailure(res.Err))
		return
	}
	p, ok := res.Value.(*app.Pending)
	if !ok || p.Status != "needs_confirmation" || p.ConfirmToken == "" {
		run.send(assistant.Failed("refused", "Your autonomy settings do not let the console start the assistant.", "Run agentflow ai run in your own terminal."))
		return
	}
	var plan aisession.Plan
	b, _ := json.Marshal(p.Summary)
	_ = json.Unmarshal(b, &plan)
	id := chat.Keep(p.ConfirmToken, aiNow())
	branch := plan.Branch
	if branch == "" {
		branch = "detached HEAD"
	}
	run.send(assistant.Confirm(id, assistant.ConfirmSummary{Harness: plan.Harness, Worktree: plan.Worktree, Branch: branch, Primary: plan.Primary, Prompt: plan.Prompt}))

	expiry := time.NewTimer(assistant.ConfirmTTL)
	defer expiry.Stop()
	select {
	case approved := <-chat.Decision():
		if !approved {
			_ = p.Cancel()
			run.send(assistant.Failed("declined", "You declined; nothing started.", ""))
			return
		}
	case <-expiry.C:
		_ = p.Cancel()
		run.send(assistant.Failed("declined", "The confirmation expired; nothing started.", "Ask again."))
		return
	case <-run.gone:
		_ = p.Cancel()
		return
	case <-ctx.Done():
		_ = p.Cancel()
		run.send(assistant.Failed("cancelled", "The console is stopping; nothing started.", ""))
		return
	}

	res = s.assistantCall(ctx, a, runJC, input, chat.Token())
	if res.Err != nil {
		run.send(assistantFailure(res.Err))
		return
	}
	started, ok := res.Value.(app.AIRunResult)
	if !ok {
		run.send(assistant.Failed("error", "The assistant did not start.", "Ask again."))
		return
	}
	chat.SetSession(string(started.Session))
	run.send(assistant.Session(string(started.Session), "running"))
	s.assistantHost(ctx, a, chat, run, started.Session, runID)
}

// assistantHost hosts the session and ends the run when it ends, or when its
// turn does (state idle: ai.sessions.stay keeps it; the console sends no
// follow-up, so the session is cancelled).
func (s *server) assistantHost(ctx context.Context, a *app.App, chat *assistant.Chat, run *assistantRunState, id aisession.ID, runID string) {
	var (
		mu       sync.Mutex
		tr       = assistant.NewTranslator(runID)
		turnDone bool
	)
	emit := func(es []assistant.Event) {
		for _, e := range es {
			run.send(e)
		}
	}
	hostDone := make(chan struct{})
	if AssistantBackend.State != nil {
		if cancelCmd, ok := aiCommands().Lookup(AICancelCommand); ok {
			if jc, isJSON := cancelCmd.(command.JSONCommand); isJSON {
				s.assistantRuns.Add(1)
				go func() {
					defer s.assistantRuns.Done()
					tick := time.NewTicker(assistantPoll)
					defer tick.Stop()
					for {
						select {
						case <-hostDone:
							return
						case <-tick.C:
							if st, err := AssistantBackend.State(ctx, a, id); err == nil && st == aisession.StateIdle {
								mu.Lock()
								turnDone = true
								mu.Unlock()
								in, _ := json.Marshal(aiCancelRequest{Session: string(id)})
								_ = s.assistantCall(ctx, a, jc, in, "")
								return
							}
						}
					}
				}()
			}
		}
	}
	sess, err := AssistantBackend.Host(ctx, a, id, aisession.HostOptions{
		Mode: aisession.HostForeground,
		OnItems: func(items []aisession.Item) {
			mu.Lock()
			defer mu.Unlock()
			emit(tr.Feed(items))
		},
		OnAsk: func(rec aisession.AskRecord) {
			ask := assistant.NewAsk(rec)
			chat.AddAsk(ask)
			mu.Lock()
			defer mu.Unlock()
			emit(tr.Ask(ask))
		},
	})
	close(hostDone)
	mu.Lock()
	defer mu.Unlock()
	emit(tr.Finish())
	run.send(assistant.Session(string(id), "ended"))
	switch {
	case err != nil:
		fmt.Fprintln(os.Stderr, "agentflow: the console assistant's session failed")
		run.send(assistant.Failed("error", "The session stopped unexpectedly.", ""))
	case sess.Code == aisession.CodeEndTurn || sess.Code == aisession.CodeCancelled && turnDone:
		run.send(assistant.Finished(chat.Thread, runID))
	case sess.Code == aisession.CodeCancelled:
		run.send(assistant.Failed("cancelled", "The session was cancelled.", ""))
	case strings.HasPrefix(sess.Code, "limit_"):
		run.send(assistant.Failed(sess.Code, "The session reached a limit and ended.", ""))
	default:
		run.send(assistant.Failed(orCode(sess.Code), "The session ended before the turn did.", ""))
	}
}

func orCode(c string) string {
	if c == "" {
		return "error"
	}
	return c
}

type assistantConfirmRequest struct {
	ThreadID  string `json:"threadId"`
	ConfirmID string `json:"confirmId"`
	Approve   bool   `json:"approve"`
}

func (s *server) assistantConfirm(w http.ResponseWriter, r *http.Request) {
	var in assistantConfirmRequest
	if !readHarnessBody(w, r, &in) {
		return
	}
	if !assistant.ValidThread(in.ThreadID) || !assistant.ValidConfirm(in.ConfirmID) {
		problem(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if !allowAI(s, aiNow()) {
		problem(w, http.StatusTooManyRequests, "too many requests: wait a minute")
		return
	}
	chat, ok := s.chats().Lookup(in.ThreadID)
	if !ok || chat.Decide(in.ConfirmID, in.Approve, aiNow()) != nil {
		problem(w, http.StatusConflict, "this confirmation is no longer valid: ask again")
		return
	}
	reply(w, http.StatusAccepted, struct{}{})
}

type assistantAnswerRequest struct {
	ThreadID string `json:"threadId"`
	AskID    string `json:"askId"`
	Option   string `json:"option"`
}

func (s *server) assistantAnswer(w http.ResponseWriter, r *http.Request) {
	var in assistantAnswerRequest
	if !readHarnessBody(w, r, &in) {
		return
	}
	if !assistant.ValidThread(in.ThreadID) || !aiAskRule.MatchString(in.AskID) || in.Option == "" || len(in.Option) > 128 {
		problem(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if !allowAI(s, aiNow()) {
		problem(w, http.StatusTooManyRequests, "too many requests: wait a minute")
		return
	}
	chat, ok := s.chats().Lookup(in.ThreadID)
	if !ok {
		problem(w, http.StatusConflict, "this request is no longer waiting")
		return
	}
	ask, ok := chat.Ask(in.AskID)
	session := chat.Session()
	if !ok || session == "" {
		problem(w, http.StatusConflict, "this request is no longer waiting")
		return
	}
	decision, ok := ask.Decide(in.Option)
	if !ok {
		problem(w, http.StatusBadRequest, "invalid request body")
		return
	}
	// The fingerprint never left this process: the page answers by option.
	input, _ := json.Marshal(aiRespondRequest{Session: session, Ask: ask.ID, Decision: decision, Fingerprint: ask.Fingerprint})
	s.assistantSimple(w, r, AIRespondCommand, input)
}

type assistantCancelRequest struct {
	ThreadID string `json:"threadId"`
}

func (s *server) assistantCancel(w http.ResponseWriter, r *http.Request) {
	var in assistantCancelRequest
	if !readHarnessBody(w, r, &in) {
		return
	}
	if !assistant.ValidThread(in.ThreadID) {
		problem(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if !allowAI(s, aiNow()) {
		problem(w, http.StatusTooManyRequests, "too many requests: wait a minute")
		return
	}
	chat, ok := s.chats().Lookup(in.ThreadID)
	if !ok || !chat.Running() {
		problem(w, http.StatusConflict, "nothing is running in this chat")
		return
	}
	if chat.Cancel() { // the start still waits for the person: decline it
		reply(w, http.StatusAccepted, struct{}{})
		return
	}
	session := chat.Session()
	if session == "" {
		problem(w, http.StatusConflict, "nothing is running in this chat")
		return
	}
	input, _ := json.Marshal(aiCancelRequest{Session: session})
	s.assistantSimple(w, r, AICancelCommand, input)
}

// assistantSimple runs an ai.respond or ai.cancel for the chat's session and
// answers 202: the result arrives over the stream.
func (s *server) assistantSimple(w http.ResponseWriter, r *http.Request, name string, input []byte) {
	cmd, ok := aiCommands().Lookup(name)
	jc, isJSON := cmd.(command.JSONCommand)
	if !ok || !isJSON {
		problem(w, http.StatusServiceUnavailable, "the Assistant is not available in this build")
		return
	}
	ctx := context.WithoutCancel(r.Context())
	a, err := app.Open(ctx, s.repo.Dir, aiClient)
	if err != nil {
		problem(w, http.StatusServiceUnavailable, "cannot open the repository")
		return
	}
	if res := s.assistantCall(ctx, a, jc, input, ""); res.Err != nil && !errors.Is(res.Err, context.Canceled) {
		fmt.Fprintf(os.Stderr, "agentflow: %s from the console assistant failed\n", name)
	}
	reply(w, http.StatusAccepted, struct{}{})
}
