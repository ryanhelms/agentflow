package aisession

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
	"unicode/utf8"
)

// historyRig is a store with two repositories, "here" and "there".
type historyRig struct {
	t           *testing.T
	st          *fileStore
	here, there string
	clock       time.Time
}

func newHistoryRig(t *testing.T) *historyRig {
	t.Helper()
	st, err := openStore(t.TempDir(), time.Now)
	if err != nil {
		t.Fatal(err)
	}
	return &historyRig{t: t, st: st, here: t.TempDir(), there: t.TempDir(), clock: time.Now().UTC().Add(-time.Hour)}
}

// add writes a session of the repository at common, newer than the ones
// before it, with its prompt and items, and ends it.
func (r *historyRig) add(common string, s Session, prompt string, items ...Item) ID {
	r.t.Helper()
	r.clock = r.clock.Add(time.Minute)
	s.ID, s.Common, s.CreatedAt = NewID(), common, r.clock
	if s.Worktree == "" {
		s.Worktree = common
	}
	if s.Harness == "" {
		s.Harness = "fake"
	}
	s.Host = HostInfo{Heartbeat: time.Now()}
	if _, err := r.st.Create(s, prompt, Caps{}); err != nil {
		r.t.Fatal(err)
	}
	if len(items) > 0 {
		if _, err := r.st.Append(s.ID, items...); err != nil {
			r.t.Fatal(err)
		}
	}
	r.end(s.ID)
	return s.ID
}

func (r *historyRig) end(id ID) {
	r.t.Helper()
	if _, err := r.st.Update(id, func(s *Session) error {
		end := s.CreatedAt.Add(time.Second)
		s.State, s.Code, s.EndedAt = StateEnded, "end_turn", &end
		return nil
	}); err != nil {
		r.t.Fatal(err)
	}
}

func (r *historyRig) search(q Query) ([]HistoryEntry, []Match) {
	r.t.Helper()
	entries, matches, err := History(r.st, r.here, q)
	if err != nil {
		r.t.Fatalf("%+v: %v", q, err)
	}
	return entries, matches
}

func entryIDs(entries []HistoryEntry) []ID {
	out := []ID{}
	for _, e := range entries {
		out = append(out, e.Session)
	}
	return out
}

func msg(text string) Item { return Item{Kind: ItemMessage, Text: text} }

func toolItem(call, title string) Item {
	return Item{Kind: ItemTool, ToolCall: call, Data: dataOf(map[string]any{"id": call, "title": title})}
}

func termItem(id, line string) Item {
	return Item{Kind: ItemTerminal, Data: dataOf(map[string]any{"id": id, "line": line})}
}

// ADR "Phase 10B history": only the caller's repository is listed and
// searched, the search is a literal bounded substring, and nothing is
// deleted.
func TestHistoryScopeAndSearch(t *testing.T) {
	t.Run("scope", func(t *testing.T) {
		r := newHistoryRig(t)
		mine := r.add(r.here, Session{}, "Say hello")
		other := r.add(r.there, Session{}, "Say hello from there", msg("hello again"))
		// Delegated from here into the other repository: it is that one's.
		delegatedAway := r.add(r.there, Session{Kind: KindDelegate, Origin: r.here}, "hello delegated")
		delegatedHere := r.add(r.here, Session{Kind: KindDelegate, Origin: r.there}, "hello delegated in")
		compare := r.add(r.here, Session{Kind: KindCompare}, "hello compare")
		running := r.add(r.here, Session{}, "hello running")
		if err := r.st.locked(func() error {
			s, err := r.st.read(running)
			if err != nil {
				return err
			}
			s.State, s.EndedAt = StateRunning, nil
			s.Host.Heartbeat = time.Now().Add(time.Hour)
			return r.st.write(s)
		}); err != nil {
			t.Fatal(err)
		}
		// Opening another repository's transcript would mark the search
		// incomplete: this one cannot be read as a transcript.
		for _, id := range []ID{other, delegatedAway} {
			path := r.st.path(id, transcriptFile)
			if err := os.Remove(path); err != nil {
				t.Fatal(err)
			}
			if err := os.Mkdir(path, 0o700); err != nil {
				t.Fatal(err)
			}
		}

		want := []ID{compare, delegatedHere, mine} // newest first
		entries, matches := r.search(Query{})
		if got := entryIDs(entries); !slices.Equal(got, want) {
			t.Errorf("listed %v, want %v", got, want)
		}
		if len(matches) != 0 || matches == nil {
			t.Errorf("a listing's matches = %#v, want empty", matches)
		}
		entries, matches = r.search(Query{Text: "hello"})
		if got := entryIDs(entries); !slices.Equal(got, want) || len(matches) != 3 {
			t.Errorf("searched %v with %d matches, want %v", got, len(matches), want)
		}
		for _, id := range []ID{other, delegatedAway, running, NewID()} {
			if _, _, err := History(r.st, r.here, Query{Session: id}); !errors.Is(err, ErrNoSession) {
				t.Errorf("session %s: %v, want ErrNoSession", id, err)
			}
		}
		if _, _, err := History(r.st, "", Query{}); err == nil {
			t.Error("an empty scope listed sessions")
		}
		// Nothing deletes.
		for _, id := range []ID{mine, other, delegatedAway, delegatedHere, compare, running} {
			if _, err := os.Stat(r.st.path(id, sessionFile)); err != nil {
				t.Errorf("session %s is gone: %v", id, err)
			}
		}
	})

	t.Run("no pattern syntax", func(t *testing.T) {
		r := newHistoryRig(t)
		r.add(r.here, Session{}, "alpha beta")
		literal := r.add(r.here, Session{}, "run grep '.*' and [a] now")
		for _, text := range []string{".*", "[a]"} {
			entries, matches := r.search(Query{Text: text})
			if got := entryIDs(entries); !slices.Equal(got, []ID{literal}) || len(matches) != 1 {
				t.Errorf("%q matched %v (%d matches)", text, got, len(matches))
			}
		}
		for _, text := range []string{"al.ha", "alpha|beta", "^alpha", "a*"} {
			if _, matches := r.search(Query{Text: text}); len(matches) != 0 {
				t.Errorf("%q matched as a pattern: %+v", text, matches)
			}
		}
		for _, bad := range []Query{{Text: strings.Repeat("x", MaxHistoryQuery+1)}, {Text: "\xff"}, {Kind: "nope"}, {Limit: -1}, {Session: "ais_x"}} {
			if _, _, err := History(r.st, r.here, bad); err == nil {
				t.Errorf("%+v accepted", bad)
			}
		}
		r.search(Query{Text: strings.Repeat("x", MaxHistoryQuery)})
	})

	t.Run("case, kinds of item and snippets", func(t *testing.T) {
		r := newHistoryRig(t)
		// Characters whose lower case has another length stand before the hit.
		id := r.add(r.here, Session{}, "İİȺȺ ÅNGSTRÖM Marker",
			Item{Kind: ItemThought, Text: "secretthought"},
			msg("Turn 1 do"), msg("ne. The quick"), msg(" brown fox"),
			toolItem("t1", "Edit Widget.go"), toolItem("t1", "Edit Widget.go"),
			termItem("term1", "make widgets"), termItem("term1", "make widgets"),
			termItem("", "rm -rf denied"), termItem("", "rm -rf denied"),
			Item{Kind: ItemInfo, Text: "infoword"},
		)
		for _, tc := range []struct {
			text, kind, snippet string
			seqs                []int64
		}{
			{"marker", ItemPrompt, "İİȺȺ ÅNGSTRÖM Marker", []int64{1}},
			{"ångström", ItemPrompt, "İİȺȺ ÅNGSTRÖM Marker", []int64{1}},
			// Chunks are joined; the seq is of the chunk where the hit starts.
			{"done. the", ItemMessage, "Turn 1 done. The quick brown fox", []int64{3}},
			{"QUICK BROWN", ItemMessage, "Turn 1 done. The quick brown fox", []int64{4}},
			{"widget.go", ItemTool, "Edit Widget.go", []int64{6}},
			{"make widgets", ItemTerminal, "make widgets", []int64{8}},
			{"rm -rf", ItemTerminal, "rm -rf denied", []int64{10, 11}},
		} {
			_, matches := r.search(Query{Text: tc.text})
			var seqs []int64
			for _, m := range matches {
				seqs = append(seqs, m.Seq)
				if m.Session != id || m.Kind != tc.kind || m.Snippet != tc.snippet {
					t.Errorf("%q: %+v, want %s %q", tc.text, m, tc.kind, tc.snippet)
				}
			}
			if !slices.Equal(seqs, tc.seqs) {
				t.Errorf("%q: seqs %v, want %v", tc.text, seqs, tc.seqs)
			}
		}
		for _, text := range []string{"secretthought", "infoword"} {
			if _, matches := r.search(Query{Text: text}); len(matches) != 0 {
				t.Errorf("%q: searched a kind that is not searched: %+v", text, matches)
			}
		}
	})

	t.Run("snippets are capped and redacted before they are cut", func(t *testing.T) {
		r := newHistoryRig(t)
		secret := "Zq9Kd2Lm7Pw4Rt8Xv3Bn6Hj1Fs5Gc0Ya2Ee4Uu"
		token := "ghp_" + secret
		// A cut of the raw text around the hit would start inside the token;
		// the token is also split between two chunks.
		before, after := strings.Repeat("a ", 50)+token[:20], token[20:]+" "+strings.Repeat("b ", 40)
		r.add(r.here, Session{}, "p", msg(before), msg(after+"needle "+strings.Repeat("é", 300)))
		_, matches := r.search(Query{Text: "needle"})
		if len(matches) != 1 {
			t.Fatalf("matches %+v", matches)
		}
		s := matches[0].Snippet
		if len(s) > MaxHistorySnippet || !utf8.ValidString(s) || !strings.Contains(s, "needle") || !strings.Contains(s, Redacted) {
			t.Errorf("snippet (%d bytes) %q", len(s), s)
		}
		for i := 0; i+6 <= len(secret); i++ {
			if strings.Contains(s, secret[i:i+6]) {
				t.Fatalf("part of the token is in the snippet: %q", s)
			}
		}
		if matches[0].Seq != 3 {
			t.Errorf("seq %d, want the second chunk's 3", matches[0].Seq)
		}
		if _, matches := r.search(Query{Text: secret[:12]}); len(matches) != 0 {
			t.Errorf("a token was found by its own characters: %+v", matches)
		}
		// A character whose lower case is longer (or shorter) does not move
		// the window off the hit.
		for _, c := range []string{"Ⱥ", "İ"} {
			r.add(r.here, Session{}, strings.Repeat(c, 300)+" Pinpoint"+c+" "+strings.Repeat("w", 300))
			_, matches := r.search(Query{Text: "pinpoint" + c, Limit: 1})
			if len(matches) != 1 || !strings.Contains(matches[0].Snippet, "Pinpoint"+c) || len(matches[0].Snippet) > MaxHistorySnippet || !utf8.ValidString(matches[0].Snippet) {
				t.Errorf("after %q: %+v", c, matches)
			}
		}
		// A search longer than a snippet returns its start.
		long := strings.Repeat("z", MaxHistoryQuery)
		r.add(r.here, Session{}, "x "+long+" y")
		if _, matches := r.search(Query{Text: long}); len(matches) != 1 || matches[0].Snippet != long[:MaxHistorySnippet] {
			t.Errorf("long search: %+v", matches)
		}
		// Control and bidirectional characters never come back.
		r.add(r.here, Session{}, "p", msg("esc\x1b[31mape \u202eme\nline\ttab"))
		_, matches = r.search(Query{Text: "escape"})
		if len(matches) != 1 || matches[0].Snippet != "escape me line tab" {
			t.Errorf("sanitized snippet: %+v", matches)
		}
	})

	t.Run("at most 50 matches", func(t *testing.T) {
		r := newHistoryRig(t)
		var items []Item
		for range MaxHistoryMatches - 1 {
			items = append(items, Item{Kind: ItemPrompt, Text: "hit"})
		}
		r.add(r.here, Session{}, "hit", items...)
		if _, matches := r.search(Query{Text: "hit"}); len(matches) != MaxHistoryMatches {
			t.Fatalf("%d matches", len(matches))
		}
		r.add(r.here, Session{}, "hit")
		entries, matches, err := History(r.st, r.here, Query{Text: "hit"})
		if !errors.Is(err, ErrHistoryTruncated) || len(matches) != MaxHistoryMatches || len(entries) != 2 {
			t.Errorf("past the cap: %d entries, %d matches, %v", len(entries), len(matches), err)
		}
	})

	t.Run("byte cap", func(t *testing.T) {
		r := newHistoryRig(t)
		// Unsearched kinds count too.
		r.add(r.here, Session{}, "needle old")
		newest := r.add(r.here, Session{}, "needle new", Item{Kind: ItemThought, Text: strings.Repeat("t", 4000)}, msg("needle past the cap"))
		old := historyMaxBytes
		t.Cleanup(func() { historyMaxBytes = old })
		historyMaxBytes = 2000
		entries, matches, err := History(r.st, r.here, Query{Text: "needle"})
		if !errors.Is(err, ErrHistoryTruncated) || len(matches) != 1 || !slices.Equal(entryIDs(entries), []ID{newest}) {
			t.Errorf("entries %v, matches %+v, %v", entryIDs(entries), matches, err)
		}
		// A listing reads no transcript text and is never truncated.
		if entries, _ := r.search(Query{}); len(entries) != 2 {
			t.Errorf("listing under the byte cap: %d entries", len(entries))
		}
	})

	t.Run("time cap", func(t *testing.T) {
		r := newHistoryRig(t)
		r.add(r.here, Session{}, "needle old")
		r.add(r.here, Session{}, "needle new", msg("a"), msg("b"), msg("c"))
		old := historyNow
		t.Cleanup(func() { historyNow = old })
		at := time.Unix(0, 0)
		historyNow = func() time.Time {
			at = at.Add(historyMaxTime/2 + time.Millisecond)
			return at
		}
		entries, matches, err := History(r.st, r.here, Query{Text: "needle"})
		if !errors.Is(err, ErrHistoryTruncated) || len(matches) != 1 || len(entries) != 1 {
			t.Errorf("entries %d, matches %+v, %v", len(entries), matches, err)
		}
	})

	t.Run("a line too long to read", func(t *testing.T) {
		r := newHistoryRig(t)
		older := r.add(r.here, Session{}, "needle older")
		long := r.add(r.here, Session{}, "needle newer")
		f, err := os.OpenFile(r.st.path(long, transcriptFile), os.O_APPEND|os.O_WRONLY, 0o600)
		if err != nil {
			t.Fatal(err)
		}
		line, _ := json.Marshal(Item{Seq: 2, Kind: ItemMessage, Text: strings.Repeat("x", maxHistoryLine)})
		if _, err := f.Write(append(line, '\n')); err != nil {
			t.Fatal(err)
		}
		if err := f.Close(); err != nil {
			t.Fatal(err)
		}
		entries, matches, err := History(r.st, r.here, Query{Text: "needle"})
		if !errors.Is(err, ErrHistoryTruncated) || len(matches) != 2 || !slices.Equal(entryIDs(entries), []ID{long, older}) {
			t.Errorf("entries %v, matches %d, %v", entryIDs(entries), len(matches), err)
		}
	})
}

func TestHistoryEntries(t *testing.T) {
	r := newHistoryRig(t)
	first := r.add(r.here, Session{Branch: "demo", StartedBy: Requester{Kind: RequesterAgent}, ChangedFiles: []string{"a", "b"}},
		"First line\nsecond "+strings.Repeat("x", 400))
	if err := writeExclusive(r.st.path(first, agentSessionFile), []byte("harness-session-1")); err != nil {
		t.Fatal(err)
	}
	unkept := r.add(r.here, Session{Resumes: first}, "no harness ID kept")
	newest := r.add(r.here, Session{Resumes: first, Harness: "other"}, "continued again")
	draft := r.add(r.here, Session{Kind: KindDraft, Feature: "commit"}, `{"feature":"commit"}`)
	compare := r.add(r.here, Session{Kind: KindCompare}, "compare")
	for _, id := range []ID{draft, compare} {
		if err := writeExclusive(r.st.path(id, agentSessionFile), []byte("harness-session-2")); err != nil {
			t.Fatal(err)
		}
	}
	r.st.dropTranscript(unkept)

	entries, _ := r.search(Query{})
	if got, want := entryIDs(entries), []ID{compare, draft, newest, unkept, first}; !slices.Equal(got, want) {
		t.Fatalf("listed %v, want %v", got, want)
	}
	by := map[ID]HistoryEntry{}
	for _, e := range entries {
		by[e.Session] = e
	}
	f := by[first]
	if f.Branch != "demo" || f.StartedBy != "agent" || f.ChangedFiles != 2 || f.Code != "end_turn" || f.EndedAt == nil || f.Harness != "fake" {
		t.Errorf("entry %+v", f)
	}
	if !strings.HasPrefix(f.Prompt, "First line second x") || len(f.Prompt) != MaxHistoryPrompt {
		t.Errorf("prompt (%d bytes) %q", len(f.Prompt), f.Prompt)
	}
	if !f.Resumable || !f.Transcript || f.ResumedBy != newest || by[newest].Resumes != first {
		t.Errorf("resume fields %+v", f)
	}
	if u := by[unkept]; u.Transcript || u.Prompt != "" || u.Resumable {
		t.Errorf("without a transcript or a kept ID: %+v", u)
	}
	if d := by[draft]; d.Prompt != "" || d.Resumable || d.Feature != "commit" || d.Kind != KindDraft {
		t.Errorf("draft %+v", d)
	}
	if c := by[compare]; c.Resumable || c.Prompt != "compare" {
		t.Errorf("compare %+v", c)
	}

	for _, tc := range []struct {
		q    Query
		want []ID
	}{
		{Query{Kind: HistoryKindRun}, []ID{newest, unkept, first}},
		{Query{Kind: KindDraft}, []ID{draft}},
		{Query{Harness: "other"}, []ID{newest}},
		{Query{Limit: 2}, []ID{compare, draft}},
		{Query{Session: first}, []ID{first}},
		{Query{Session: first, Harness: "other"}, []ID{}},
		{Query{Text: "continued", Limit: 1}, []ID{newest}},
		// A transcript that was not kept is not searched, and not an error.
		{Query{Text: "no harness ID"}, []ID{}},
	} {
		entries, _ := r.search(tc.q)
		if got := entryIDs(entries); !slices.Equal(got, tc.want) || entries == nil {
			t.Errorf("%+v: %v, want %v", tc.q, got, tc.want)
		}
	}
	if _, err := os.Stat(filepath.Join(r.st.Dir(unkept), sessionFile)); err != nil {
		t.Error(err)
	}
}
