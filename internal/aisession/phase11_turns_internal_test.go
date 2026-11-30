package aisession

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/ryanhelms/agentflow/internal/acp"
	"github.com/ryanhelms/agentflow/internal/jsonrpc"
)

// Phase 11 (ADR "Phase 11", lane 11.5): A.1 to A.3, inside the package.

// A.3: a request with no read sequence cannot be placed in a turn, so it
// is denied no_read_seq, before the first turn, in a turn and between
// turns, counted and audited like every other denial. One read inside the
// running turn may act.
func TestPhase11RequestWithoutReadSeqIsDenied(t *testing.T) {
	for _, c := range []struct {
		name    string
		turnSeq int
		inTurn  bool
	}{
		{"before the first turn", 0, false},
		{"in a turn", 1, true},
		{"between turns", 1, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			h := &host{agentSession: "s", turnSeq: c.turnSeq, inTurn: c.inTurn}
			if _, code := h.turnFor(context.Background()); code != VerdictNoReadSeq {
				t.Fatalf("turnFor: %q, want no_read_seq", code)
			}
			v := h.decide(context.Background(), &Request{Kind: KindRead})
			if v.Decision != Deny || v.Code != VerdictNoReadSeq || h.sess.Counters.Denied != 1 {
				t.Fatalf("decide: %+v, denied %d", v, h.sess.Counters.Denied)
			}
			if _, err := h.terminal(context.Background(), acp.TerminalRequest{SessionID: "s", TerminalID: "t"}); !deniedWith(err, VerdictNoReadSeq) {
				t.Fatalf("a terminal request: %v", err)
			}
		})
	}
	h := &host{agentSession: "s", turnSeq: 1, inTurn: true, turnCall: &jsonrpc.CallSeqs{}}
	h.turnCall.Sent.Store(5)
	if turn, code := h.turnFor(jsonrpc.WithReadSeq(context.Background(), 6)); turn != 1 || code != "" {
		t.Fatalf("a request read in turn 1: turn %d, code %q", turn, code)
	}
	if _, code := h.turnFor(jsonrpc.WithReadSeq(context.Background(), 4)); code != VerdictBetweenTurns {
		t.Fatalf("a request read before turn 1's prompt: %q", code)
	}
}

func deniedWith(err error, code string) bool {
	var rerr *jsonrpc.Error
	if !errors.As(err, &rerr) {
		return false
	}
	var d jsonrpc.ErrorData
	return json.Unmarshal(rerr.Data, &d) == nil && d.Code == code
}

// A.1: the first prompt item, written with the record, carries turn 1 and
// the starter; stampTurn gives every other item the running turn and its
// requester, and keeps one that names its own (a dropped turn's record).
func TestPhase11ItemsCarryTheirTurn(t *testing.T) {
	st, id := queueRig(t)
	items, err := st.Items(id, 0, 10)
	if err != nil || len(items) != 1 {
		t.Fatalf("items %+v, %v", items, err)
	}
	if items[0].Kind != ItemPrompt || items[0].Turn != 1 || items[0].Requester != "" {
		t.Errorf("the first prompt %+v (queueRig's record names no starter)", items[0])
	}
	h := &host{sess: Session{StartedBy: Requester{Kind: RequesterPerson, Surface: SurfaceConsole}}}
	got := h.stampTurn([]Item{{Kind: ItemInfo}})
	if got[0].Turn != 1 || got[0].Requester != TurnByConsole {
		t.Errorf("while the session sets up: %+v", got[0])
	}
	h.turn, h.turnBy = 3, TurnByAgent
	got = h.stampTurn([]Item{{Kind: ItemMessage}, {Kind: ItemInfo, Turn: 4, Requester: TurnByPerson}, {Kind: ItemInfo, Turn: 5}})
	if got[0].Turn != 3 || got[0].Requester != TurnByAgent {
		t.Errorf("in turn 3: %+v", got[0])
	}
	if got[1].Turn != 4 || got[1].Requester != TurnByPerson || got[2].Turn != 5 || got[2].Requester != "" {
		t.Errorf("items that name their turn were changed: %+v", got[1:])
	}
}

// A.2: a lost session's queued turns are written to its transcript by the
// store that ends it, each with its turn, requester and host_lost.
func TestPhase11LostSessionStoresItsDroppedTurns(t *testing.T) {
	st, id := queueRig(t)
	queueOne(t, st, id, "second")
	queueOne(t, st, id, "third")
	st.now = func() time.Time { return time.Now().Add(time.Hour) }
	if _, err := st.List(); err != nil {
		t.Fatal(err)
	}
	if s, err := st.Get(id); err != nil || s.Code != CodeHostLost {
		t.Fatalf("session %+v, %v", s, err)
	}
	items, err := st.Items(id, 0, 10)
	if err != nil {
		t.Fatal(err)
	}
	var turns []int
	for _, it := range items {
		var d struct {
			Dropped int    `json:"dropped_turn"`
			Code    string `json:"code"`
		}
		if it.Kind != ItemInfo || json.Unmarshal(it.Data, &d) != nil || d.Dropped == 0 {
			continue
		}
		if d.Code != CodeHostLost || it.Turn != d.Dropped || it.Requester != TurnByPerson {
			t.Errorf("dropped record %+v", it)
		}
		turns = append(turns, it.Turn)
	}
	if len(turns) != 2 || turns[0] != 2 || turns[1] != 3 {
		t.Errorf("dropped turns stored: %v", turns)
	}
}

func TestPhase11TurnRequester(t *testing.T) {
	for _, c := range []struct {
		r    Requester
		want string
	}{
		{Requester{Kind: RequesterPerson, Surface: SurfaceTerminal}, TurnByPerson},
		{Requester{Kind: RequesterPerson, Surface: SurfaceCLI}, TurnByPerson},
		{Requester{Kind: RequesterPerson, Surface: SurfaceConsole}, TurnByConsole},
		{Requester{Kind: RequesterAgent, Surface: SurfaceMCP}, TurnByAgent},
		{Requester{Kind: RequesterAgent, Surface: SurfaceConsole}, TurnByAgent},
		{Requester{Kind: RequesterSession, Session: "x"}, TurnByAgent},
		{Requester{Kind: "something"}, TurnByAgent},
		{Requester{}, ""},
	} {
		if got := TurnRequester(c.r); got != c.want {
			t.Errorf("%+v: %q, want %q", c.r, got, c.want)
		}
	}
}

// A.2: the store that ends a lost session numbers the dropped records
// after what another process (the session's own host) appended since
// this store last did, never from its own stale count.
func TestPhase11LostSessionDropsNumberAfterTheHost(t *testing.T) {
	st, id := queueRig(t)
	queueOne(t, st, id, "second")
	host, err := openStore(filepath.Dir(st.dir), time.Now)
	if err != nil {
		t.Fatal(err)
	}
	for range 5 {
		if _, err := host.Append(id, Item{Kind: ItemMessage, Text: "from the host"}); err != nil {
			t.Fatal(err)
		}
	}
	st.now = func() time.Time { return time.Now().Add(time.Hour) }
	if _, err := st.List(); err != nil {
		t.Fatal(err)
	}
	items, err := st.Items(id, 0, 100)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 7 {
		t.Fatalf("%d items, want the prompt, 5 messages and 1 dropped turn", len(items))
	}
	for i, it := range items {
		if it.Seq != int64(i+1) {
			t.Fatalf("item %d has seq %d: %+v", i, it.Seq, items)
		}
	}
}
