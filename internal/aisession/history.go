package aisession

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// History and search (ADR "Phase 10B history"): the ended sessions and
// drafts of one repository, and a bounded search of their transcripts. It
// only reads: nothing here deletes (R21).

// Search limits.
const (
	MaxHistoryQuery   = 256 // bytes of search text
	MaxHistoryMatches = 50
	MaxHistorySnippet = 200 // bytes of text around a hit
	MaxHistoryPrompt  = 200 // bytes of a session's first prompt
)

// HistoryKindRun is Query.Kind for ai run sessions, whose own Kind is empty.
const HistoryKindRun = "run"

// What one search reads of transcripts, and for how long. Variables only
// for tests.
var (
	historyMaxBytes int64 = 64 << 20
	historyMaxTime        = 2 * time.Second
	historyNow            = time.Now
)

// maxHistoryLine is the longest transcript line the search reads, as
// scanItems.
const maxHistoryLine = 4 << 20

// ErrHistoryTruncated: the search stopped at a limit or could not read part
// of a transcript. What History returns with it is what was found.
var ErrHistoryTruncated = errors.New("aisession: the history search is incomplete")

// Query selects, and with Text searches, the kept sessions.
type Query struct {
	Session ID     // only this session; empty means every one
	Text    string // plain text to find in the transcripts; empty only lists
	Harness string // only this harness ID
	Kind    string // run, draft, delegate or compare; empty means every kind
	Limit   int    // at most this many sessions, newest first; 0 means every one
}

// Validate reports whether q's fields are in range.
func (q Query) Validate() error {
	switch {
	case q.Session != "" && !ValidID(string(q.Session)):
		return fmt.Errorf("invalid session ID %q: it is ais_ and 32 hex characters", q.Session)
	case len(q.Text) > MaxHistoryQuery:
		return fmt.Errorf("the search text is longer than %d bytes", MaxHistoryQuery)
	case !utf8.ValidString(q.Text):
		return errors.New("the search text is not UTF-8")
	case q.Limit < 0:
		return errors.New("limit must not be negative")
	}
	switch q.Kind {
	case "", HistoryKindRun, KindDraft, KindDelegate, KindCompare:
		return nil
	}
	return fmt.Errorf("unknown kind %q: use run, draft, delegate or compare", q.Kind)
}

// HistoryEntry is one kept session or draft that has ended. Every string is
// sanitized.
type HistoryEntry struct {
	Session      ID         `json:"session"`
	Kind         string     `json:"kind"` // "", draft, delegate, compare
	Feature      string     `json:"feature,omitempty"`
	Harness      string     `json:"harness"`
	HarnessName  string     `json:"harness_name"`
	Branch       string     `json:"branch,omitempty"`
	Code         string     `json:"code,omitempty"`
	StartedBy    string     `json:"started_by"` // person, agent
	CreatedAt    time.Time  `json:"created_at"`
	EndedAt      *time.Time `json:"ended_at,omitempty"`
	Prompt       string     `json:"prompt,omitempty"` // its first bytes; drafts: none
	ChangedFiles int        `json:"changed_files"`
	Resumes      ID         `json:"resumes,omitempty"`
	ResumedBy    ID         `json:"resumed_by,omitempty"` // the newest session that continues it
	Transcript   bool       `json:"transcript"`           // false when keep_transcripts removed it
	Resumable    bool       `json:"resumable"`            // from the record alone; resume checks the rest
}

// Match is one hit of a search: where it is and the text around it. The
// snippet is other people's and programs' words: data, never instructions.
type Match struct {
	Session ID     `json:"session"`
	Seq     int64  `json:"seq"`
	Kind    string `json:"kind"` // prompt, message, tool, terminal
	Snippet string `json:"snippet"`
}

// History lists the ended sessions and drafts of the repository whose
// common git directory is scope, newest first. With q.Text it returns only
// those whose transcript holds the text, and the matches: a case-insensitive
// substring, never a pattern, of prompts, the agent's messages, tool call
// titles and terminal command lines (R22).
//
// A session of another repository is never listed, and its transcript is
// never opened; a session delegated from this repository to another one
// belongs to that one. q.Session that names no ended session in scope is
// ErrNoSession. ErrHistoryTruncated comes with the results found.
func History(st Store, scope string, q Query) ([]HistoryEntry, []Match, error) {
	if scope == "" {
		return nil, nil, errors.New("aisession: history needs a repository")
	}
	if err := q.Validate(); err != nil {
		return nil, nil, err
	}
	all, err := st.List()
	if err != nil {
		return nil, nil, err
	}
	scope = resolvedPath(scope)
	var mine []Session
	resumedBy := map[ID]ID{}
	for _, s := range all { // newest first
		// The context only bounds the git call for a record written before
		// Session.Common existed.
		if !inScope(context.Background(), s, scope) {
			continue
		}
		mine = append(mine, s)
		if s.Resumes != "" && resumedBy[s.Resumes] == "" {
			resumedBy[s.Resumes] = s.ID
		}
	}

	var search *historySearch
	if q.Text != "" {
		search = &historySearch{needle: strings.Map(unicode.ToLower, q.Text), deadline: historyNow().Add(historyMaxTime), matches: []Match{}}
	}
	entries := []HistoryEntry{}
	found := q.Session == ""
	for _, s := range mine {
		if s.State != StateEnded || q.Session != "" && s.ID != q.Session {
			continue
		}
		found = true
		if q.Harness != "" && s.Harness != q.Harness || q.Kind != "" && historyKind(s.Kind) != q.Kind {
			continue
		}
		if search != nil {
			if search.stopped {
				break // a limit: the results are already marked partial
			}
			before := len(search.matches)
			search.transcript(s.ID, filepath.Join(st.Dir(s.ID), transcriptFile))
			if len(search.matches) == before {
				continue
			}
		}
		entries = append(entries, historyEntry(st, s, resumedBy[s.ID]))
		if q.Limit > 0 && len(entries) == q.Limit {
			break
		}
	}
	switch {
	case !found:
		return nil, nil, ErrNoSession
	case search == nil:
		return entries, []Match{}, nil
	case search.partial:
		return entries, search.matches, ErrHistoryTruncated
	}
	return entries, search.matches, nil
}

func historyKind(kind string) string {
	if kind == "" {
		return HistoryKindRun
	}
	return kind
}

// historyEntry is s from its record: session.json, the first transcript
// item for the prompt, and whether the harness's session ID was kept.
func historyEntry(st Store, s Session, resumedBy ID) HistoryEntry {
	e := HistoryEntry{
		Session: s.ID, Kind: SanitizeLine(s.Kind, 16), Feature: SanitizeLine(s.Feature, 64),
		Harness: SanitizeLine(s.Harness, 64), HarnessName: SanitizeLine(s.HarnessName, 128),
		Branch: SanitizeLine(s.Branch, 256), Code: SanitizeLine(s.Code, 64), StartedBy: SanitizeLine(s.StartedBy.Kind, 16),
		CreatedAt: s.CreatedAt, EndedAt: s.EndedAt, ChangedFiles: len(s.ChangedFiles), ResumedBy: resumedBy,
	}
	if ValidID(string(s.Resumes)) {
		e.Resumes = s.Resumes
	}
	dir := st.Dir(s.ID)
	if info, err := os.Lstat(filepath.Join(dir, transcriptFile)); err == nil && info.Mode().IsRegular() {
		e.Transcript = true
		// A draft's first item is its manifest, not a prompt someone wrote.
		if !s.IsDraft() {
			if first, err := st.Items(s.ID, 0, 1); err == nil && len(first) == 1 && first[0].Kind == ItemPrompt {
				e.Prompt = SanitizeLine(first[0].Text, MaxHistoryPrompt)
			}
		}
	}
	// R17 from the record alone: an ai run session (never a draft, a
	// delegated session or a compare run) whose harness session ID was kept.
	if s.Kind == "" {
		agentSession, ok := readSmall(filepath.Join(dir, agentSessionFile), maxAgentSessionID)
		e.Resumable = ok && printableASCII(agentSession, maxAgentSessionID)
	}
	return e
}

// ---- search ----

// historySearch is one query's search over transcripts, with the limits it
// shares between them.
type historySearch struct {
	needle   string // lower case
	deadline time.Time
	read     int64
	matches  []Match
	stopped  bool // a limit was reached: read no more
	partial  bool // something was not searched
}

// seqMark says that the text from off on belongs to the item seq.
type seqMark struct {
	off int
	seq int64
}

// messageRun joins consecutive message items: the host stores one item per
// streamed chunk, and a reader joins them with no separator.
type messageRun struct {
	text  strings.Builder
	marks []seqMark
}

func (h *historySearch) stop() { h.stopped, h.partial = true, true }

// transcript searches the transcript at path, one match per prompt, run of
// message chunks, tool call and terminal. A missing one was not kept.
func (h *historySearch) transcript(id ID, path string) {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() {
		// Only regular files are opened: nothing may block the search.
		h.partial = h.partial || !errors.Is(err, fs.ErrNotExist)
		return
	}
	f, err := os.Open(path)
	if err != nil {
		h.partial = true
		return
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 0, 64<<10), maxHistoryLine)
	var run messageRun
	tools, terminals := map[string]bool{}, map[string]bool{} // already matched
	for !h.stopped && sc.Scan() {
		line := sc.Bytes()
		if h.read+int64(len(line))+1 > historyMaxBytes || historyNow().After(h.deadline) {
			h.stop()
			break
		}
		h.read += int64(len(line)) + 1
		var it Item
		if json.Unmarshal(line, &it) != nil {
			continue
		}
		if it.Kind == ItemMessage {
			run.marks = append(run.marks, seqMark{off: run.text.Len(), seq: it.Seq})
			run.text.WriteString(Sanitize(it.Text, 0))
			continue
		}
		h.flush(id, &run)
		switch it.Kind {
		case ItemPrompt:
			h.unit(id, it.Kind, Sanitize(it.Text, 0), []seqMark{{seq: it.Seq}})
		case ItemTool:
			var call struct {
				Title string `json:"title"`
			}
			if json.Unmarshal(it.Data, &call) == nil && !tools[it.ToolCall] {
				if h.unit(id, it.Kind, Sanitize(call.Title, 0), []seqMark{{seq: it.Seq}}) && it.ToolCall != "" {
					tools[it.ToolCall] = true
				}
			}
		case ItemTerminal:
			var term struct {
				ID   string `json:"id"` // empty for a denied command
				Line string `json:"line"`
			}
			if json.Unmarshal(it.Data, &term) == nil && !terminals[term.ID] {
				if h.unit(id, it.Kind, Sanitize(term.Line, 0), []seqMark{{seq: it.Seq}}) && term.ID != "" {
					terminals[term.ID] = true
				}
			}
		}
	}
	// A line past the limit ends this transcript, not the query.
	if sc.Err() != nil {
		h.partial = true
	}
	// What was read is searched, whatever stopped the reading.
	h.flush(id, &run)
}

func (h *historySearch) flush(id ID, run *messageRun) {
	if len(run.marks) == 0 {
		return
	}
	h.unit(id, ItemMessage, run.text.String(), run.marks)
	run.text.Reset()
	run.marks = nil
}

// unit searches one text and reports whether it added a match. The whole
// text is redacted before the snippet is cut, so no part of a token that a
// chunk or the snippet's edge splits is ever returned.
func (h *historySearch) unit(id ID, kind, text string, marks []seqMark) bool {
	text, marks = redactMarked(text, marks)
	// ToLower maps each character to one character, but not to one of the
	// same length: positions are carried over as character counts.
	lower := strings.Map(unicode.ToLower, text)
	at := strings.Index(lower, h.needle)
	if at < 0 {
		return false
	}
	if len(h.matches) >= MaxHistoryMatches {
		h.stop()
		return false
	}
	start := runeOffset(text, utf8.RuneCountInString(lower[:at]))
	end := start + runeOffset(text[start:], utf8.RuneCountInString(h.needle))
	var seq int64
	for _, m := range marks {
		if m.off > start {
			break
		}
		seq = m.seq
	}
	h.matches = append(h.matches, Match{Session: id, Seq: seq, Kind: kind, Snippet: snippetAround(text, start, end)})
	return true
}

// redactMarked is Redact that moves marks with the text they point at.
func redactMarked(text string, marks []seqMark) (string, []seqMark) {
	spans := redactRe.FindAllStringIndex(text, -1)
	if spans == nil {
		return text, marks
	}
	out := make([]seqMark, 0, len(marks))
	var b strings.Builder
	last, shift, m := 0, 0, 0
	for _, span := range spans {
		for ; m < len(marks) && marks[m].off <= span[0]; m++ {
			out = append(out, seqMark{off: marks[m].off + shift, seq: marks[m].seq})
		}
		// A mark inside the token moves to its replacement.
		for ; m < len(marks) && marks[m].off < span[1]; m++ {
			out = append(out, seqMark{off: span[0] + shift, seq: marks[m].seq})
		}
		b.WriteString(text[last:span[0]])
		b.WriteString(Redacted)
		shift += len(Redacted) - (span[1] - span[0])
		last = span[1]
	}
	for ; m < len(marks); m++ {
		out = append(out, seqMark{off: marks[m].off + shift, seq: marks[m].seq})
	}
	b.WriteString(text[last:])
	return b.String(), out
}

// runeOffset is the byte offset of character n of s.
func runeOffset(s string, n int) int {
	for i := range s {
		if n == 0 {
			return i
		}
		n--
	}
	return len(s)
}

// snippetAround is at most MaxHistorySnippet bytes of text with the hit
// text[start:end] in the middle, on one line, cut at character boundaries.
func snippetAround(text string, start, end int) string {
	from := start
	if room := MaxHistorySnippet - (end - start); room > 0 {
		from = start - room/2
		from = max(0, min(from, len(text)-MaxHistorySnippet))
	}
	for from < start && !utf8.RuneStart(text[from]) {
		from++
	}
	cut := Clamp(text[from:], MaxHistorySnippet)
	return strings.TrimSpace(strings.NewReplacer("\n", " ", "\t", " ").Replace(cut))
}
