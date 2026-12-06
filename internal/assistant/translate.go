package assistant

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/ryanhelms/agentflow/internal/acp"
	"github.com/ryanhelms/agentflow/internal/aisession"
)

// Translator turns one run's transcript items into AG-UI events. Items of
// the same kind in a row are one message; any other item ends it. A Translator
// belongs to one run and is not safe for concurrent use: the caller
// serialises Feed, Ask and Finish.
type Translator struct {
	run   string
	n     int    // message IDs issued
	kind  string // the open message's item kind, or ""
	id    string // the open message's ID
	tools map[string]*toolSeen
}

type toolSeen struct {
	done bool // its result was sent
}

// NewTranslator starts the translation of run.
func NewTranslator(run string) *Translator {
	return &Translator{run: run, tools: map[string]*toolSeen{}}
}

func (t *Translator) newID() string {
	t.n++
	return fmt.Sprintf("%s-m%d", t.run, t.n)
}

// closeOpen ends the open message.
func (t *Translator) closeOpen(out []Event) []Event {
	switch t.kind {
	case aisession.ItemMessage:
		out = append(out, Event{Type: TextEnd, MessageID: t.id})
	case aisession.ItemThought:
		out = append(out, Event{Type: ReasoningEnd, MessageID: t.id})
	}
	t.kind, t.id = "", ""
	return out
}

// Finish ends the open message. Call it once, when the run ends.
func (t *Translator) Finish() []Event { return t.closeOpen(nil) }

// Feed translates items in order.
func (t *Translator) Feed(items []aisession.Item) []Event {
	var out []Event
	for _, it := range items {
		switch it.Kind {
		case aisession.ItemMessage, aisession.ItemThought:
			if it.Text == "" {
				continue
			}
			if t.kind != it.Kind {
				out = t.closeOpen(out)
				t.kind, t.id = it.Kind, t.newID()
				if it.Kind == aisession.ItemMessage {
					out = append(out, Event{Type: TextStart, MessageID: t.id, Role: "assistant"})
				} else {
					out = append(out, Event{Type: ReasoningStart, MessageID: t.id, Role: "reasoning"})
				}
			}
			if it.Kind == aisession.ItemMessage {
				out = append(out, Event{Type: TextContent, MessageID: t.id, Delta: it.Text})
			} else {
				out = append(out, Event{Type: ReasoningContent, MessageID: t.id, Delta: it.Text})
			}
		case aisession.ItemTool:
			out = t.tool(out, it)
		case aisession.ItemPlan:
			out = t.plan(out, it)
		case aisession.ItemLimit:
			out = t.closeOpen(out)
			out = append(out, Event{Type: Custom, Name: CustomInfo, Value: map[string]string{"kind": "limit", "text": it.Text}})
		}
		// Everything else (the prompt, usage, mode, file and terminal records,
		// asks, answers, unasked and unknown updates) is not shown in the chat.
		// An ask arrives through Ask, with its options.
	}
	return out
}

// toolData is the tool item's view (aisession's toolState).
type toolData struct {
	ID        string   `json:"id"`
	Title     string   `json:"title"`
	Kind      string   `json:"kind"`
	Status    string   `json:"status"`
	Locations []string `json:"locations"`
	Diffs     []struct {
		Path    string `json:"path"`
		OldText string `json:"old_text,omitempty"`
		NewText string `json:"new_text"`
		Cut     bool   `json:"cut,omitempty"`
	} `json:"diffs"`
	Terminal string `json:"terminal"`
}

func (t *Translator) tool(out []Event, it aisession.Item) []Event {
	var d toolData
	if json.Unmarshal(it.Data, &d) != nil {
		return out
	}
	id := it.ToolCall
	if id == "" {
		id = d.ID
	}
	if id == "" {
		return out
	}
	seen, known := t.tools[id]
	if !known {
		out = t.closeOpen(out)
		seen = &toolSeen{}
		t.tools[id] = seen
		name := d.Kind
		if name == "" {
			name = string(acp.ToolOther)
		}
		args, _ := json.Marshal(struct {
			Title     string   `json:"title"`
			Locations []string `json:"locations,omitempty"`
		}{d.Title, d.Locations})
		out = append(out,
			Event{Type: ToolStart, ToolCallID: id, ToolCallName: name},
			Event{Type: ToolArgs, ToolCallID: id, Delta: string(args)},
			Event{Type: ToolEnd, ToolCallID: id})
	}
	if !seen.done && (d.Status == string(acp.ToolCompleted) || d.Status == string(acp.ToolFailed)) {
		seen.done = true
		out = t.closeOpen(out)
		type diff struct {
			Path    string `json:"path"`
			OldText string `json:"old_text,omitempty"`
			NewText string `json:"new_text"`
			Cut     bool   `json:"cut,omitempty"`
		}
		res := struct {
			Status   string `json:"status"`
			Title    string `json:"title,omitempty"`
			Diffs    []diff `json:"diffs,omitempty"`
			Terminal string `json:"terminal,omitempty"`
		}{Status: d.Status, Title: d.Title, Terminal: d.Terminal}
		for _, df := range d.Diffs {
			res.Diffs = append(res.Diffs, diff(df))
		}
		b, _ := json.Marshal(res)
		out = append(out, Event{Type: ToolResult, MessageID: t.newID(), ToolCallID: id, Role: "tool", Content: string(b)})
	}
	return out
}

// PlanEntry is one line of the agent's plan.
type PlanEntry struct {
	Content string `json:"content"`
	Status  string `json:"status"`
}

func (t *Translator) plan(out []Event, it aisession.Item) []Event {
	var d struct {
		Entries []struct {
			Content string `json:"content"`
			Status  string `json:"status"`
		} `json:"entries"`
	}
	if json.Unmarshal(it.Data, &d) != nil {
		return out
	}
	entries := make([]PlanEntry, 0, len(d.Entries))
	for _, e := range d.Entries {
		entries = append(entries, PlanEntry{Content: e.Content, Status: e.Status})
	}
	out = t.closeOpen(out)
	return append(out, Event{Type: StateSnapshot, Snapshot: map[string]any{"plan": entries}})
}

// AskOption is one choice of a waiting request.
type AskOption struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Kind  string `json:"kind"`
}

// Ask is a request the agent holds for the person. The daemon keeps the
// fingerprint; the page sees ID, Title and Options only.
type Ask struct {
	ID          string
	Fingerprint string
	Title       string
	Options     []AskOption
	decisions   map[string]string
}

// NewAsk shows rec to the person. Only the options that allow once or reject
// are offered (agentflow never allows always). A request with none gets an
// Allow and a Reject.
func NewAsk(rec aisession.AskRecord) Ask {
	a := Ask{ID: rec.ID, Fingerprint: rec.Fingerprint, Title: askTitle(rec), decisions: map[string]string{}}
	for _, o := range rec.Options {
		var d string
		switch o.Kind {
		case acp.AllowOnce:
			d = "allow"
		case acp.RejectOnce, acp.RejectAlways:
			d = "reject"
		default:
			continue
		}
		if o.OptionID == "" || a.decisions[o.OptionID] != "" {
			continue
		}
		a.decisions[o.OptionID] = d
		a.Options = append(a.Options, AskOption{ID: o.OptionID, Label: o.Name, Kind: string(o.Kind)})
	}
	if len(a.Options) == 0 {
		a.Options = []AskOption{{ID: "allow", Label: "Allow", Kind: string(acp.AllowOnce)}, {ID: "reject", Label: "Reject", Kind: string(acp.RejectOnce)}}
		a.decisions = map[string]string{"allow": "allow", "reject": "reject"}
	}
	return a
}

func askTitle(rec aisession.AskRecord) string {
	switch {
	case rec.Title != "":
		return rec.Title
	case rec.Line != "":
		return rec.Line
	case len(rec.Paths) > 0:
		return string(rec.Kind) + " " + strings.Join(rec.Paths, ", ")
	}
	return string(rec.Kind)
}

// Decide maps the option the person chose to "allow" or "reject", the words
// ai.respond takes. Only an offered option is accepted.
func (a Ask) Decide(option string) (string, bool) {
	d, ok := a.decisions[option]
	return d, ok
}

// Event is the CUSTOM event that shows the request.
func (a Ask) Event() Event {
	return Event{Type: Custom, Name: CustomAsk, Value: struct {
		AskID   string      `json:"askId"`
		Title   string      `json:"title"`
		Options []AskOption `json:"options"`
	}{a.ID, a.Title, a.Options}}
}

// Ask ends the open message and shows the request.
func (t *Translator) Ask(a Ask) []Event {
	return append(t.closeOpen(nil), a.Event())
}
