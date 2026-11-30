package aisession

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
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

// What one search reads of transcripts, for how long, and how much of one
// run of message chunks it joins. The last bounds what is still searched
// after the time check passes. Variables only for tests.
var (
	historyMaxBytes int64 = 64 << 20
	historyMaxTime        = 2 * time.Second
	historyMaxRun         = 1 << 20
	historyNow            = time.Now
)

// maxHistoryLine is the longest transcript line the search reads, as
// scanItems.
const maxHistoryLine = 4 << 20

// tokenChars are the characters of the token shapes Redact knows.
const tokenChars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-"

// ErrHistoryTruncated: the search stopped at a limit, or did not search part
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
	transcript := filepath.Join(dir, transcriptFile)
	if info, err := os.Lstat(transcript); err == nil && info.Mode().IsRegular() {
		e.Transcript = true
		// A draft's first item is its manifest, not a prompt someone wrote.
		if !s.IsDraft() {
			e.Prompt = firstPrompt(transcript)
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

// ---- transcripts ----

// openTranscript opens a transcript so that nothing waits and nothing is
// redirected: openHistoryFile neither waits on a FIFO nor follows a link,
// and the open file itself must be a regular one.
func openTranscript(path string) (*os.File, error) {
	f, err := openHistoryFile(path)
	if err != nil {
		return nil, err
	}
	if info, err := f.Stat(); err != nil || !info.Mode().IsRegular() {
		_ = f.Close()
		return nil, errors.New("aisession: the transcript is not a regular file")
	}
	return f, nil
}

func transcriptLines(r io.Reader) *bufio.Scanner {
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 0, 64<<10), maxHistoryLine)
	return sc
}

// firstPrompt is the start of the prompt the transcript at path opens with.
func firstPrompt(path string) string {
	f, err := openTranscript(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	sc := transcriptLines(f)
	var it Item
	if !sc.Scan() || json.Unmarshal(sc.Bytes(), &it) != nil || it.Kind != ItemPrompt {
		return ""
	}
	return SanitizeLine(it.Text, MaxHistoryPrompt)
}

// stripText is Sanitize without its redaction and its limit: each chunk is
// stripped alone, and unit redacts the joined text once.
func stripText(s string) string {
	return strings.Map(func(r rune) rune {
		if r != '\n' && r != '\t' && Hazard(r) {
			return -1
		}
		return r
	}, StripTerminal(s))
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
	cut   bool // chunks past historyMaxRun are left out
}

// add appends the chunk of item seq.
func (r *messageRun) add(seq int64, chunk string) {
	if r.cut {
		return
	}
	chunk = stripText(chunk)
	// The host redacts each chunk alone, so the rest of a token that a chunk
	// boundary split is stored in the clear after the [redacted]: dropped.
	if strings.HasSuffix(r.text.String(), Redacted) {
		chunk = strings.TrimLeft(chunk, tokenChars)
	}
	if r.text.Len()+len(chunk) > historyMaxRun {
		r.cut = true
		return
	}
	r.marks = append(r.marks, seqMark{off: r.text.Len(), seq: seq})
	r.text.WriteString(chunk)
}

func (h *historySearch) stop() { h.stopped, h.partial = true, true }

// transcript searches the transcript at path, one match per prompt, run of
// message chunks, tool call and terminal. A missing one was not kept.
func (h *historySearch) transcript(id ID, path string) {
	f, err := openTranscript(path)
	if err != nil {
		// A missing one was not kept; anything else was not searched.
		h.partial = h.partial || !errors.Is(err, fs.ErrNotExist)
		return
	}
	defer f.Close()
	sc := transcriptLines(f)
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
			run.add(it.Seq, it.Text)
			continue
		}
		h.flush(id, &run)
		switch it.Kind {
		case ItemPrompt:
			h.unit(id, it.Kind, stripText(it.Text), []seqMark{{seq: it.Seq}})
		case ItemTool:
			var call struct {
				Title string `json:"title"`
			}
			if json.Unmarshal(it.Data, &call) == nil && !tools[it.ToolCall] {
				if h.unit(id, it.Kind, stripText(call.Title), []seqMark{{seq: it.Seq}}) && it.ToolCall != "" {
					tools[it.ToolCall] = true
				}
			}
		case ItemTerminal:
			var term struct {
				ID   string `json:"id"` // empty for a denied command
				Line string `json:"line"`
			}
			if json.Unmarshal(it.Data, &term) == nil && !terminals[term.ID] {
				if h.unit(id, it.Kind, stripText(term.Line), []seqMark{{seq: it.Seq}}) && term.ID != "" {
					terminals[term.ID] = true
				}
			}
		}
	}
	// A line past the limit ends this transcript. What was read of it still
	// counts against the limits.
	if err := sc.Err(); err != nil {
		h.partial = true
		if errors.Is(err, bufio.ErrTooLong) {
			h.read += maxHistoryLine
			if h.read >= historyMaxBytes || historyNow().After(h.deadline) {
				h.stop()
			}
		}
	}
	// What was read is searched, unless the time is up (unit).
	h.flush(id, &run)
}

// flush searches the run and empties it.
func (h *historySearch) flush(id ID, run *messageRun) {
	text := run.text.String()
	if run.cut {
		h.partial = true
		// The cut may leave the head of a token, too short to be known as one.
		text = strings.TrimRight(text, tokenChars)
	}
	if len(run.marks) > 0 {
		h.unit(id, ItemMessage, text, run.marks)
	}
	*run = messageRun{}
}

// unit searches one text and reports whether it added a match; past the
// deadline it searches nothing. The text is redacted as a whole before the
// snippet is cut, so a token that two chunks or the snippet's edge split is
// replaced like any other. As Redact, this is a help, not a guarantee: the
// host redacts chunk by chunk, and of what it stored after its own
// [redacted] only a leading run of token characters is dropped
// (messageRun.add).
func (h *historySearch) unit(id ID, kind, text string, marks []seqMark) bool {
	if historyNow().After(h.deadline) {
		h.stop()
		return false
	}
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

// searchRedactRe is redactRe plus the rest of a private key that the host
// left after its own [redacted] (phase 11 B.5). The host redacts each
// stored chunk alone: a chunk that holds a key's BEGIN line is redacted to
// its end, but the chunks after it hold the rest of the key in the clear.
// After a [redacted], the search also replaces key body lines up to and
// including an END line, or, with no END line in the run, every following
// line of 16 or more base64 characters and a short last one. A line may
// be indented or end in spaces, and a line break may be written as the
// JSON escape \n. It errs toward hiding text that is not a key.
var searchRedactRe = regexp.MustCompile(redactRe.String() +
	`|\[redacted\][A-Za-z0-9+/=\s:,_\\-]*?-----END [A-Z ]*PRIVATE KEY-----` +
	`|\[redacted\][A-Za-z0-9+/=_-]*[ \t]*(?:` + keyBreak + `[ \t]*[A-Za-z0-9+/=]{16,}[ \t]*)+` +
	`(?:` + keyBreak + `[ \t]*[A-Za-z0-9+/=]{1,15}[ \t]*(?:` + keyBreak + `|$))?`)

// keyBreak is a line break in a key body: a newline, or its JSON escape.
const keyBreak = `(?:\r?\n|(?:\\r)?\\n)`

// redactMarked is Redact that moves marks with the text they point at.
func redactMarked(text string, marks []seqMark) (string, []seqMark) {
	spans := searchRedactRe.FindAllStringIndex(text, -1)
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
