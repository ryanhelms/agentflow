package webui_test

import (
	"bufio"
	"encoding/json"
	"net/http"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/ryanhelms/agentflow/internal/acp"
	"github.com/ryanhelms/agentflow/internal/acp/acptest"
	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/aisession/aisessiontest"
	"github.com/ryanhelms/agentflow/internal/config"
	"github.com/ryanhelms/agentflow/internal/harness/harnessdef"
	"github.com/ryanhelms/agentflow/internal/webui"
)

// The Assistant routes run the real ai.run, ai.respond and ai.cancel Specs
// against the fake ACP agent (internal/acp/acptest): never a real harness.

type assistantRig struct {
	c    *webui.AssistantConsoleForTest
	home string
	wt   string
}

func newAssistantRig(t *testing.T, script *acptest.SessionScript, set aisessiontest.Settings) *assistantRig {
	t.Helper()
	return newAssistantRigIn(t, script, set, true, false)
}

// newAssistantRigIn: probed says whether the harness has a probe record;
// primary serves the primary checkout instead of a task worktree.
func newAssistantRigIn(t *testing.T, script *acptest.SessionScript, set aisessiontest.Settings, probed, primary bool) *assistantRig {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("the fake agent is a /bin/sh wrapper")
	}
	bin, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	args := acptest.Install(t, bin, "fake-claude", acptest.Script{Session: script})
	set.Overrides = map[string]harnessdef.Definition{"demo": {Name: "Demo", Command: "fake-claude", Args: args}}
	home := aisessiontest.Home(t, set, bin)
	if probed {
		aisessiontest.Ready(t, home, "demo")
	}
	wt, main := aisessiontest.Worktree(t)
	if primary {
		wt = main
	}
	return &assistantRig{c: webui.NewAssistantConsoleForTest(t, wt), home: home, wt: wt}
}

const thread = "thread-0001-abcd"

func runBody(thread, text string) string {
	b, _ := json.Marshal(map[string]any{
		"threadId": thread, "runId": "run-1", "state": nil, "tools": []any{}, "context": []any{}, "forwardedProps": map[string]any{"x": 1},
		"messages": []map[string]any{{"id": "m1", "role": "user", "content": "an earlier message"}, {"id": "m2", "role": "assistant", "content": "ok"}, {"id": "m3", "role": "user", "content": text}},
	})
	return string(b)
}

// stream reads a run's data frames.
type stream struct {
	t     *testing.T
	lines chan string
	resp  *http.Response
}

func (r *assistantRig) run(t *testing.T, thread, text string) *stream {
	t.Helper()
	resp := r.c.Post(t, "/api/assistant/run", runBody(thread, text), nil) //nolint:bodyclose // the stream is read by a goroutine and closed by t.Cleanup in Post
	if resp.StatusCode != 200 {
		t.Fatalf("run: %d", resp.StatusCode)
	}
	if ct := resp.Header.Get("Content-Type"); ct != "text/event-stream" || resp.Header.Get("Cache-Control") != "no-store" || resp.Header.Get("X-Accel-Buffering") != "no" {
		t.Fatalf("headers %v", resp.Header)
	}
	s := &stream{t: t, lines: make(chan string, 4096), resp: resp}
	go func() {
		sc := bufio.NewScanner(resp.Body)
		sc.Buffer(make([]byte, 1<<20), 8<<20)
		for sc.Scan() {
			s.lines <- sc.Text()
		}
		close(s.lines)
	}()
	return s
}

type event map[string]any

func (e event) str(k string) string { s, _ := e[k].(string); return s }

// next returns the next data frame, skipping comments.
func (s *stream) next() (event, bool) {
	s.t.Helper()
	for {
		select {
		case l, ok := <-s.lines:
			if !ok {
				return nil, false
			}
			if !strings.HasPrefix(l, "data: ") {
				continue
			}
			var e event
			if err := json.Unmarshal([]byte(strings.TrimPrefix(l, "data: ")), &e); err != nil {
				s.t.Fatalf("frame %q: %v", l, err)
			}
			return e, true
		case <-time.After(60 * time.Second):
			s.t.Fatal("no event in 60 s")
		}
	}
}

// until returns every event up to and including the first that ok accepts.
func (s *stream) until(ok func(event) bool) []event {
	s.t.Helper()
	var all []event
	for {
		e, more := s.next()
		if !more {
			s.t.Fatalf("the stream ended before the expected event; got %s", types(all))
		}
		all = append(all, e)
		if ok(e) {
			return all
		}
	}
}

// untilCustom reads up to the CUSTOM event name.
func (s *stream) untilCustom(name string) (event, []event) {
	all := s.until(func(e event) bool { return e.str("type") == "CUSTOM" && e.str("name") == name })
	return all[len(all)-1], all
}

// rest reads to the end of the stream.
func (s *stream) rest() []event {
	var all []event
	for {
		e, more := s.next()
		if !more {
			return all
		}
		all = append(all, e)
	}
}

func types(es []event) string {
	var out []string
	for _, e := range es {
		t := e.str("type")
		if t == "CUSTOM" {
			t += ":" + e.str("name")
		}
		out = append(out, t)
	}
	return strings.Join(out, " ")
}

func (r *assistantRig) confirm(t *testing.T, ev event, approve bool) {
	t.Helper()
	v := ev["value"].(map[string]any)
	body, _ := json.Marshal(map[string]any{"threadId": thread, "confirmId": v["confirmId"], "approve": approve})
	if code := r.status(t, "/api/assistant/confirm", string(body), nil); code != 202 {
		t.Fatalf("confirm: %d", code)
	}
}

func upd(kind acp.UpdateKind, rest map[string]any) json.RawMessage {
	m := map[string]any{"sessionUpdate": kind}
	for k, v := range rest {
		m[k] = v
	}
	return acptest.JSON(m)
}

func chunk(kind acp.UpdateKind, text string) acptest.Step {
	return acptest.Step{Update: upd(kind, map[string]any{"content": map[string]any{"type": "text", "text": text}})}
}

func happyScript() *acptest.SessionScript {
	return &acptest.SessionScript{Steps: []acptest.Step{
		chunk(acp.UpdateAgentThoughtChunk, "thinking"),
		chunk(acp.UpdateAgentMessageChunk, "Hello, "),
		chunk(acp.UpdateAgentMessageChunk, "world."),
		{Update: upd(acp.UpdateToolCall, map[string]any{"toolCallId": "t1", "title": "Read notes", "kind": "read", "status": "in_progress"})},
		{Update: upd(acp.UpdateToolCallUpdate, map[string]any{"toolCallId": "t1", "status": "completed"})},
		{Update: upd(acp.UpdatePlan, map[string]any{"entries": []map[string]any{{"content": "Say hi", "priority": "high", "status": "completed"}}})},
		chunk(acp.UpdateAgentMessageChunk, "Done."),
		{Stop: acp.StopEndTurn},
	}}
}

func TestAssistantConfirmThenStreamsInOrder(t *testing.T) {
	r := newAssistantRig(t, happyScript(), aisessiontest.Settings{})
	s := r.run(t, thread, "say hi")
	pre := s.until(func(e event) bool { return e.str("type") == "CUSTOM" && e.str("name") == "agentflow.confirm" })
	if types(pre) != "RUN_STARTED CUSTOM:agentflow.confirm" || pre[0].str("threadId") != thread || pre[0].str("runId") != "run-1" {
		t.Fatalf("before the confirmation: %s", types(pre))
	}
	conf := pre[1]
	raw, _ := json.Marshal(conf["value"])
	var v struct {
		ConfirmID string `json:"confirmId"`
		Summary   struct{ Harness, Worktree, Branch, Prompt string }
	}
	if err := json.Unmarshal(raw, &v); err != nil || !strings.HasPrefix(v.ConfirmID, "cf_") || v.Summary.Harness != "demo" || v.Summary.Prompt != "say hi" || v.Summary.Worktree == "" {
		t.Fatalf("confirm value %s", raw)
	}
	for _, bad := range []string{"confirm_token", "token", "op_", "fingerprint"} {
		if strings.Contains(string(raw), bad) {
			t.Errorf("the page got %q: %s", bad, raw)
		}
	}
	r.confirm(t, conf, true)
	rest := s.rest()
	want := "CUSTOM:agentflow.session " + // running
		"REASONING_MESSAGE_START REASONING_MESSAGE_CONTENT REASONING_MESSAGE_END " +
		"TEXT_MESSAGE_START TEXT_MESSAGE_CONTENT TEXT_MESSAGE_CONTENT TEXT_MESSAGE_END " +
		"TOOL_CALL_START TOOL_CALL_ARGS TOOL_CALL_END TOOL_CALL_RESULT " +
		"STATE_SNAPSHOT " +
		"TEXT_MESSAGE_START TEXT_MESSAGE_CONTENT TEXT_MESSAGE_END " +
		"CUSTOM:agentflow.session RUN_FINISHED"
	if got := types(rest); got != want {
		t.Fatalf("events\n got %s\nwant %s", got, want)
	}
	var text string
	for _, e := range rest {
		if e.str("type") == "TEXT_MESSAGE_CONTENT" {
			text += e.str("delta")
		}
	}
	if text != "Hello, world.Done." {
		t.Errorf("text %q", text)
	}
	if rest[len(rest)-1].str("runId") != "run-1" || rest[len(rest)-2]["value"].(map[string]any)["state"] != "ended" {
		t.Errorf("end %v %v", rest[len(rest)-2], rest[len(rest)-1])
	}
	// The tool call and the plan.
	for _, e := range rest {
		switch e.str("type") {
		case "TOOL_CALL_START":
			if e.str("toolCallId") != "t1" || e.str("toolCallName") != "read" {
				t.Errorf("tool start %v", e)
			}
		case "TOOL_CALL_ARGS":
			if !strings.Contains(e.str("delta"), `"title":"Read notes"`) {
				t.Errorf("tool args %v", e)
			}
		case "TOOL_CALL_RESULT":
			if !strings.Contains(e.str("content"), `"status":"completed"`) || e.str("toolCallId") != "t1" {
				t.Errorf("tool result %v", e)
			}
		case "STATE_SNAPSHOT":
			b, _ := json.Marshal(e["snapshot"])
			if string(b) != `{"plan":[{"content":"Say hi","status":"completed"}]}` {
				t.Errorf("plan %s", b)
			}
		}
	}
}

func TestAssistantDeclineEndsTheRun(t *testing.T) {
	r := newAssistantRig(t, happyScript(), aisessiontest.Settings{})
	s := r.run(t, thread, "say hi")
	conf, _ := s.untilCustom("agentflow.confirm")
	r.confirm(t, conf, false)
	rest := s.rest()
	if len(rest) != 1 || rest[0].str("type") != "RUN_ERROR" || rest[0].str("code") != "declined" {
		t.Fatalf("events %s %v", types(rest), rest)
	}
	// The confirmation was used once.
	body, _ := json.Marshal(map[string]any{"threadId": thread, "confirmId": conf["value"].(map[string]any)["confirmId"], "approve": true})
	if code := r.status(t, "/api/assistant/confirm", string(body), nil); code != 409 {
		t.Errorf("a used confirmation: %d", code)
	}
}

func TestAssistantPermissionAskAnsweredByOption(t *testing.T) {
	ask := acptest.Step{Ask: &acptest.Ask{Permission: acptest.JSON(map[string]any{
		"toolCall": map[string]any{"toolCallId": "e1", "title": "Write src/a.txt", "kind": "edit", "status": "pending",
			"locations": []map[string]any{{"path": "{cwd}/src/a.txt"}}},
		"options": []map[string]any{
			{"optionId": "allow-once", "name": "Allow once", "kind": "allow_once"},
			{"optionId": "allow-always", "name": "Always allow", "kind": "allow_always"},
			{"optionId": "reject-once", "name": "Reject", "kind": "reject_once"},
		},
	})}}
	r := newAssistantRig(t, &acptest.SessionScript{Steps: []acptest.Step{
		chunk(acp.UpdateAgentMessageChunk, "Asking."), ask, chunk(acp.UpdateAgentMessageChunk, "Thanks."), {Stop: acp.StopEndTurn},
	}}, aisessiontest.Settings{})
	s := r.run(t, thread, "write it")
	conf, _ := s.untilCustom("agentflow.confirm")
	r.confirm(t, conf, true)
	askEv, before := s.untilCustom("agentflow.ask")
	if got := types(before); !strings.HasSuffix(got, "TEXT_MESSAGE_START TEXT_MESSAGE_CONTENT TEXT_MESSAGE_END CUSTOM:agentflow.ask") {
		t.Errorf("the open message ends before the ask: %s", got)
	}
	raw, _ := json.Marshal(askEv["value"])
	var v struct {
		AskID   string `json:"askId"`
		Title   string `json:"title"`
		Options []struct{ ID, Label, Kind string }
	}
	if err := json.Unmarshal(raw, &v); err != nil || !webui.AIAskRule.MatchString(v.AskID) || !strings.Contains(v.Title, "Write src/a.txt") {
		t.Fatalf("ask %s", raw)
	}
	if len(v.Options) != 2 || v.Options[0].ID != "allow-once" || v.Options[1].ID != "reject-once" {
		t.Errorf("options %s (allow always is never offered)", raw)
	}
	if strings.Contains(string(raw), "fingerprint") {
		t.Errorf("the page got the fingerprint: %s", raw)
	}
	answer := func(option string) int {
		b, _ := json.Marshal(map[string]any{"threadId": thread, "askId": v.AskID, "option": option})
		return r.status(t, "/api/assistant/answer", string(b), nil)
	}
	if code := answer("allow-always"); code != 400 {
		t.Errorf("an option that was not offered: %d", code)
	}
	if code := answer("allow-once"); code != 202 {
		t.Fatalf("answer: %d", code)
	}
	rest := s.rest()
	if got := types(rest); !strings.HasSuffix(got, "CUSTOM:agentflow.session RUN_FINISHED") || !strings.Contains(got, "TEXT_MESSAGE_START") {
		t.Errorf("after the answer: %s", got)
	}
}

func TestAssistantCancel(t *testing.T) {
	r := newAssistantRig(t, &acptest.SessionScript{Steps: []acptest.Step{
		chunk(acp.UpdateAgentMessageChunk, "Working slowly."), {Sleep: "24h"}, {Stop: acp.StopEndTurn},
	}}, aisessiontest.Settings{})
	s := r.run(t, thread, "take your time")
	conf, _ := s.untilCustom("agentflow.confirm")
	r.confirm(t, conf, true)
	s.until(func(e event) bool { return e.str("type") == "TEXT_MESSAGE_CONTENT" })
	if code := r.status(t, "/api/assistant/cancel", `{"threadId":"`+thread+`"}`, nil); code != 202 {
		t.Fatalf("cancel: %d", code)
	}
	rest := s.rest()
	last := rest[len(rest)-1]
	if last.str("type") != "RUN_ERROR" || last.str("code") != "cancelled" {
		t.Fatalf("events %s", types(rest))
	}
	if code := r.status(t, "/api/assistant/cancel", `{"threadId":"`+thread+`"}`, nil); code != 409 {
		t.Errorf("cancel of a finished chat: %d", code)
	}
}

func TestAssistantCancelBeforeApproveDeclines(t *testing.T) {
	r := newAssistantRig(t, happyScript(), aisessiontest.Settings{})
	s := r.run(t, thread, "say hi")
	s.untilCustom("agentflow.confirm")
	if code := r.status(t, "/api/assistant/cancel", `{"threadId":"`+thread+`"}`, nil); code != 202 {
		t.Fatalf("cancel: %d", code)
	}
	rest := s.rest()
	if len(rest) != 1 || rest[0].str("code") != "declined" {
		t.Fatalf("events %s", types(rest))
	}
}

// A refusal arrives as RUN_ERROR with agentflow's own code, and the fix is
// part of the message.
func TestAssistantRefusalIsARunError(t *testing.T) {
	for name, c := range map[string]struct {
		probed, primary bool
		code            string
	}{
		"harness not ready": {false, false, aisession.RefuseNotReady},
	} {
		t.Run(name, func(t *testing.T) {
			r := newAssistantRigIn(t, happyScript(), aisessiontest.Settings{}, c.probed, c.primary)
			rest := r.run(t, thread, "say hi").rest()
			if len(rest) != 2 || rest[0].str("type") != "RUN_STARTED" || rest[1].str("type") != "RUN_ERROR" || rest[1].str("code") != c.code {
				t.Fatalf("events %s %v", types(rest), rest)
			}
			if rest[1].str("message") == "" {
				t.Errorf("no message: %v", rest[1])
			}
		})
	}
}

// The Assistant runs in the primary checkout on any branch (ADR "Assistant in
// the primary checkout"). The card says so and names the branch; a write still
// asks even when the person's own settings would allow it.
func TestAssistantRunsInThePrimaryCheckoutOnDevelop(t *testing.T) {
	ask := acptest.Step{Ask: &acptest.Ask{Permission: acptest.JSON(map[string]any{
		"toolCall": map[string]any{"toolCallId": "e1", "title": "Write src/a.txt", "kind": "edit", "status": "pending",
			"locations": []map[string]any{{"path": "{cwd}/src/a.txt"}}},
		"options": []map[string]any{
			{"optionId": "allow-once", "name": "Allow once", "kind": "allow_once"},
			{"optionId": "allow-always", "name": "Always allow", "kind": "allow_always"},
			{"optionId": "reject-once", "name": "Reject", "kind": "reject_once"},
		},
	})}}
	set := aisessiontest.Settings{Autonomy: config.Autonomy{Local: config.Auto, Remote: config.Auto,
		Actions: map[string]config.Level{aisession.ActionFSWrite: config.Auto, aisession.ActionRun: config.Confirm}}}
	r := newAssistantRigIn(t, &acptest.SessionScript{Steps: []acptest.Step{
		chunk(acp.UpdateAgentMessageChunk, "Asking."), ask, chunk(acp.UpdateAgentMessageChunk, "Thanks."), {Stop: acp.StopEndTurn},
	}}, set, true, true)
	if out, err := exec.Command("git", "-C", r.wt, "checkout", "-q", "-b", "develop").CombinedOutput(); err != nil {
		t.Fatalf("git checkout: %v: %s", err, out)
	}
	s := r.run(t, thread, "write it")
	conf, _ := s.untilCustom("agentflow.confirm")
	raw, _ := json.Marshal(conf["value"])
	var v struct {
		Summary struct {
			Worktree, Branch string
			Primary          bool
		}
	}
	if err := json.Unmarshal(raw, &v); err != nil || !v.Summary.Primary || v.Summary.Branch != "develop" || v.Summary.Worktree == "" {
		t.Fatalf("confirm value %s", raw)
	}
	r.confirm(t, conf, true)
	askEv, _ := s.untilCustom("agentflow.ask")
	raw, _ = json.Marshal(askEv["value"])
	var a struct {
		AskID   string `json:"askId"`
		Options []struct{ ID string }
	}
	if err := json.Unmarshal(raw, &a); err != nil || len(a.Options) != 2 || a.Options[0].ID != "allow-once" || a.Options[1].ID != "reject-once" {
		t.Fatalf("ask %s (allow always is never offered)", raw)
	}
	b, _ := json.Marshal(map[string]any{"threadId": thread, "askId": a.AskID, "option": "allow-once"})
	if code := r.status(t, "/api/assistant/answer", string(b), nil); code != 202 {
		t.Fatalf("answer: %d", code)
	}
	if got := types(s.rest()); !strings.HasSuffix(got, "CUSTOM:agentflow.session RUN_FINISHED") {
		t.Errorf("after the answer: %s", got)
	}
}

// A linked worktree still runs the Assistant, and its card is not primary.
func TestAssistantInALinkedWorktreeIsNotPrimary(t *testing.T) {
	r := newAssistantRig(t, happyScript(), aisessiontest.Settings{})
	s := r.run(t, thread, "say hi")
	conf, _ := s.untilCustom("agentflow.confirm")
	raw, _ := json.Marshal(conf["value"])
	var v struct {
		Summary struct {
			Branch  string
			Primary bool
		}
	}
	if err := json.Unmarshal(raw, &v); err != nil || v.Summary.Primary || v.Summary.Branch != "task" {
		t.Fatalf("confirm value %s", raw)
	}
	r.confirm(t, conf, false)
	s.rest()
}

func TestAssistantRejectsBadRequests(t *testing.T) {
	r := newAssistantRig(t, happyScript(), aisessiontest.Settings{})
	post := func(path, body string, h map[string]string) int {
		return r.status(t, path, body, h)
	}
	for name, c := range map[string]struct {
		body string
		h    map[string]string
		want int
	}{
		"thread id with a slash": {runBody("../etc/passwd", "hi"), nil, 400},
		"thread id too short":    {runBody("abc", "hi"), nil, 400},
		"no user message":        {`{"threadId":"` + thread + `","messages":[{"role":"assistant","content":"x"}]}`, nil, 400},
		"prompt over 4 KiB":      {runBody(thread, strings.Repeat("a", 5<<10)), nil, 400},
		"empty prompt":           {runBody(thread, "   "), nil, 400},
		"not json":               {`nope`, nil, 400},
		"oversized body":         {runBody(thread, strings.Repeat("a", 300<<10)), nil, 413},
		"no request header":      {runBody(thread, "hi"), map[string]string{"X-Agentflow-Request": ""}, 403},
		"another origin":         {runBody(thread, "hi"), map[string]string{"Origin": "http://evil.invalid"}, 403},
		"no origin":              {runBody(thread, "hi"), map[string]string{"Origin": ""}, 403},
		"no session":             {runBody(thread, "hi"), map[string]string{"Authorization": ""}, 401},
		"wrong content type":     {runBody(thread, "hi"), map[string]string{"Content-Type": "text/plain"}, 415},
	} {
		if got := post("/api/assistant/run", c.body, c.h); got != c.want {
			t.Errorf("%s: %d, want %d", name, got, c.want)
		}
	}
	for path, body := range map[string]string{
		"/api/assistant/confirm": `{"threadId":"` + thread + `","confirmId":"nope","approve":true}`,
		"/api/assistant/answer":  `{"threadId":"bad/id","askId":"ask_0123456789abcdef","option":"x"}`,
		"/api/assistant/cancel":  `{"threadId":"x"}`,
	} {
		if got := post(path, body, nil); got != 400 {
			t.Errorf("%s: %d", path, got)
		}
		if got := post(path, body, map[string]string{"X-Agentflow-Request": ""}); got != 403 {
			t.Errorf("%s without the request header: %d", path, got)
		}
	}
	// Nothing was started by any of them.
	if code := r.status(t, "/api/assistant/confirm", `{"threadId":"`+thread+`","confirmId":"cf_00000000000000000000000000000000","approve":true}`, nil); code != 409 {
		t.Errorf("confirm of nothing: %d", code)
	}
}

// A second message in the same chat starts a session of its own and asks
// again: the console sends no free prompts to a running session.
func TestAssistantSecondRunAsksAgain(t *testing.T) {
	r := newAssistantRig(t, happyScript(), aisessiontest.Settings{})
	for i, text := range []string{"first", "second"} {
		s := r.run(t, thread, text)
		conf, _ := s.untilCustom("agentflow.confirm")
		if got := conf["value"].(map[string]any)["summary"].(map[string]any)["prompt"]; got != text {
			t.Errorf("run %d asks to run %v", i, got)
		}
		r.confirm(t, conf, true)
		rest := s.rest()
		if last := rest[len(rest)-1]; last.str("type") != "RUN_FINISHED" {
			t.Fatalf("run %d: %s", i, types(rest))
		}
	}
	// A run in progress refuses a second one on the same thread.
	s := r.run(t, thread, "third")
	s.untilCustom("agentflow.confirm")
	if code := r.status(t, "/api/assistant/run", runBody(thread, "fourth"), nil); code != 409 {
		t.Errorf("a second run on a running chat: %d", code)
	}
}

func TestAssistantHeartbeat(t *testing.T) {
	webui.SetAssistantHeartbeatForTest(t, 50*time.Millisecond)
	r := newAssistantRig(t, happyScript(), aisessiontest.Settings{})
	s := r.run(t, thread, "say hi")
	conf, _ := s.untilCustom("agentflow.confirm")
	// The run ends cleanly before the test does: declining it releases the
	// approval the daemon holds, so nothing writes into the rig's directory
	// while the test's cleanup removes it.
	defer func() {
		r.confirm(t, conf, false)
		s.until(func(e event) bool { return e.str("type") == "RUN_ERROR" })
	}()
	deadline := time.After(10 * time.Second)
	for {
		select {
		case l := <-s.lines:
			if strings.HasPrefix(l, ": ping") {
				return
			}
		case <-deadline:
			t.Fatal("no heartbeat while the confirmation waits")
		}
	}
}

// The session outlives the page: a stream that is closed does not cancel it.
func TestAssistantPageLeavingKeepsTheSession(t *testing.T) {
	r := newAssistantRig(t, &acptest.SessionScript{Steps: []acptest.Step{
		chunk(acp.UpdateAgentMessageChunk, "Working."), {Sleep: "700ms"}, chunk(acp.UpdateAgentMessageChunk, "Finished."), {Stop: acp.StopEndTurn},
	}}, aisessiontest.Settings{})
	s := r.run(t, thread, "go")
	conf, _ := s.untilCustom("agentflow.confirm")
	r.confirm(t, conf, true)
	s.until(func(e event) bool { return e.str("type") == "TEXT_MESSAGE_CONTENT" })
	s.resp.Body.Close()
	st, err := aisession.OpenStore(r.home)
	if err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(30 * time.Second)
	for time.Now().Before(deadline) {
		list, _ := st.List()
		if len(list) == 1 && list[0].State == aisession.StateEnded {
			if list[0].Code != aisession.CodeEndTurn {
				t.Fatalf("the session ended %q: leaving cancelled it", list[0].Code)
			}
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("the session never ended")
}

// With ai.sessions.stay the session would wait for a follow-up the console
// cannot send: the turn's end finishes the run, and the session is ended.
func TestAssistantTurnEndWithStayFinishesTheRun(t *testing.T) {
	stay := 5 * time.Minute
	r := newAssistantRig(t, happyScript(), aisessiontest.Settings{Sessions: config.UserAISessions{Stay: &stay}})
	s := r.run(t, thread, "say hi")
	conf, _ := s.untilCustom("agentflow.confirm")
	r.confirm(t, conf, true)
	rest := s.rest()
	if last := rest[len(rest)-1]; last.str("type") != "RUN_FINISHED" {
		t.Fatalf("events %s", types(rest))
	}
	st, err := aisession.OpenStore(r.home)
	if err != nil {
		t.Fatal(err)
	}
	if list, _ := st.List(); len(list) != 1 || list[0].State != aisession.StateEnded {
		t.Errorf("sessions %+v", list)
	}
}

// status posts a request and returns the status of its answer.
func (r *assistantRig) status(t *testing.T, path, body string, h map[string]string) int {
	t.Helper()
	resp := r.c.Post(t, path, body, h)
	resp.Body.Close()
	return resp.StatusCode
}
