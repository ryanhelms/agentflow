package assistant

import "encoding/json"

// AG-UI event types the assistant sends.
const (
	RunStarted       = "RUN_STARTED"
	RunFinished      = "RUN_FINISHED"
	RunError         = "RUN_ERROR"
	TextStart        = "TEXT_MESSAGE_START"
	TextContent      = "TEXT_MESSAGE_CONTENT"
	TextEnd          = "TEXT_MESSAGE_END"
	ReasoningStart   = "REASONING_MESSAGE_START"
	ReasoningContent = "REASONING_MESSAGE_CONTENT"
	ReasoningEnd     = "REASONING_MESSAGE_END"
	ToolStart        = "TOOL_CALL_START"
	ToolArgs         = "TOOL_CALL_ARGS"
	ToolEnd          = "TOOL_CALL_END"
	ToolResult       = "TOOL_CALL_RESULT"
	StateSnapshot    = "STATE_SNAPSHOT"
	Custom           = "CUSTOM"
)

// CUSTOM event names.
const (
	CustomConfirm = "agentflow.confirm"
	CustomAsk     = "agentflow.ask"
	CustomSession = "agentflow.session"
	CustomInfo    = "agentflow.info"
)

// Event is one AG-UI event. Only the fields a type uses are set.
type Event struct {
	Type            string `json:"type"`
	ThreadID        string `json:"threadId,omitempty"`
	RunID           string `json:"runId,omitempty"`
	MessageID       string `json:"messageId,omitempty"`
	Role            string `json:"role,omitempty"`
	Delta           string `json:"delta,omitempty"`
	ToolCallID      string `json:"toolCallId,omitempty"`
	ToolCallName    string `json:"toolCallName,omitempty"`
	ParentMessageID string `json:"parentMessageId,omitempty"`
	Content         string `json:"content,omitempty"`
	Snapshot        any    `json:"snapshot,omitempty"`
	Name            string `json:"name,omitempty"`
	Value           any    `json:"value,omitempty"`
	Message         string `json:"message,omitempty"`
	Code            string `json:"code,omitempty"`
	// Metadata carries the fix of a RUN_ERROR: @ag-ui/client drops top-level
	// fields AG-UI does not define, and keeps metadata.
	Metadata map[string]string `json:"metadata,omitempty"`
}

// JSON is the event as one data frame's payload.
func (e Event) JSON() []byte {
	b, err := json.Marshal(e)
	if err != nil {
		return []byte(`{"type":"RUN_ERROR","message":"the assistant could not encode an event","code":"error"}`)
	}
	return b
}

// Started is the first event of a run.
func Started(thread, run string) Event {
	return Event{Type: RunStarted, ThreadID: thread, RunID: run}
}

// Finished ends a run whose turn ended.
func Finished(thread, run string) Event {
	return Event{Type: RunFinished, ThreadID: thread, RunID: run}
}

// Failed ends a run with an error: agentflow's code, message and fix.
func Failed(code, message, fix string) Event {
	e := Event{Type: RunError, Message: message, Code: code}
	if fix != "" {
		e.Metadata = map[string]string{"fix": fix}
	}
	return e
}

// Session is the CUSTOM event that names the session and its state.
func Session(id, state string) Event {
	return Event{Type: Custom, Name: CustomSession, Value: map[string]string{"id": id, "state": state}}
}

// Confirm is the CUSTOM event that asks the person to approve the start. It
// holds the summary the page shows and an ID; the confirm token stays in the
// daemon.
func Confirm(id string, s ConfirmSummary) Event {
	return Event{Type: Custom, Name: CustomConfirm, Value: struct {
		ConfirmID string         `json:"confirmId"`
		Summary   ConfirmSummary `json:"summary"`
	}{id, s}}
}

// ConfirmSummary is what the person approves.
type ConfirmSummary struct {
	Harness  string `json:"harness"`
	Worktree string `json:"worktree"`
	Branch   string `json:"branch"`
	// Primary is set when the session runs in the primary checkout, not a
	// task worktree: the card says so.
	Primary bool   `json:"primary,omitempty"`
	Prompt  string `json:"prompt"`
}
