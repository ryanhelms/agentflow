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
	// MessagesSnapshot replaces the page's messages: an attach that finds
	// the page's cursor belongs to another session sends it empty, then the
	// history.
	MessagesSnapshot = "MESSAGES_SNAPSHOT"
)

// CUSTOM event names.
const (
	CustomAsk     = "agentflow.ask"
	CustomSession = "agentflow.session"
	CustomInfo    = "agentflow.info"
	// CustomContext says where the session runs: the checkout's branch, and
	// whether it is the primary checkout. It is the first event of a stream
	// and follows every checkout note.
	CustomContext = "agentflow.context"
	// CustomTurn marks the start of a turn (a prompt item).
	CustomTurn = "agentflow.turn"
	// CustomTool is the progress of a tool call that goes on.
	CustomTool = "agentflow.tool"
	// CustomCursor follows the frames of one transcript item: its sequence
	// number is where a page that lost the stream attaches again (since).
	CustomCursor = "agentflow.cursor"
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
	Messages        *[]any `json:"messages,omitempty"`
	Name            string `json:"name,omitempty"`
	Value           any    `json:"value,omitempty"`
	Message         string `json:"message,omitempty"`
	Code            string `json:"code,omitempty"`
	// Result is RUN_FINISHED's: how the turn ended (see TurnResult).
	Result any `json:"result,omitempty"`
	// Metadata carries the fix of a RUN_ERROR: @ag-ui/client drops top-level
	// fields that AG-UI does not define, and keeps metadata.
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

// TurnResult is what RUN_FINISHED carries (its `result`): one turn's end, for
// every turn, reliably. Usage is the session's context use when the harness
// reported it.
type TurnResult struct {
	Turn       int    `json:"turn"`
	StopReason string `json:"stopReason"`
	Usage      *Usage `json:"usage,omitempty"`
}

// Usage is the session's context window use and cost, as the harness
// reported it.
type Usage struct {
	Used         uint64  `json:"used"`
	Size         uint64  `json:"size"`
	CostAmount   float64 `json:"costAmount,omitempty"`
	CostCurrency string  `json:"costCurrency,omitempty"`
}

// Finished ends a run whose turn ended, with no result.
func Finished(thread, run string) Event {
	return Event{Type: RunFinished, ThreadID: thread, RunID: run}
}

// FinishedWith ends a run whose turn ended, and says how.
func FinishedWith(thread, run string, r TurnResult) Event {
	return Event{Type: RunFinished, ThreadID: thread, RunID: run, Result: r}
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

// Context is the CUSTOM event that says where the assistant runs.
func Context(c CheckoutContext) Event { return Event{Type: Custom, Name: CustomContext, Value: c} }

// CheckoutContext is the checkout the console serves, as the panel's context
// line shows it. The path is never sent.
type CheckoutContext struct {
	// Branch is "" for a detached HEAD.
	Branch   string `json:"branch"`
	Detached bool   `json:"detached"`
	Head     string `json:"head,omitempty"`
	// Primary is set for the repository's primary checkout, not a task
	// worktree: the assistant asks before every change there.
	Primary bool   `json:"primary"`
	Harness string `json:"harness"`
}

// Cursor is the CUSTOM event after the frames of the item with sequence seq
// of session. A page that attaches again names both.
func Cursor(seq int64) Event {
	return Event{Type: Custom, Name: CustomCursor, Value: map[string]int64{"seq": seq}}
}

// ClearMessages is MESSAGES_SNAPSHOT with no messages.
func ClearMessages() Event {
	m := []any{}
	return Event{Type: MessagesSnapshot, Messages: &m}
}
