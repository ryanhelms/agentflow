package ops

import (
	"bytes"
	"encoding/json"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/ryanhelms/agentflow/internal/aisession"
)

// longAsk is a request whose every value is far over the old limits (64
// KiB for the command line, 4 KiB for a path, the program and the folder,
// 256 bytes for an env name, 32 paths), each ending in a tail that names
// it.
func longAsk(id string) aisession.AskRecord {
	pad := strings.Repeat("<U+0001>", 20000)
	a := aisession.AskRecord{ID: id, Kind: aisession.KindTerminal, Reason: "terminal", CanAllow: true, ExpiresAt: time.Now().Add(time.Minute),
		Line: "runit '" + pad + "; LINE-TAIL'", Program: "/bin/" + pad + "PROGRAM-TAIL", Cwd: "sub/" + pad + "CWD-TAIL"}
	for i := range 40 {
		a.Paths = append(a.Paths, "dir/"+strconv.Itoa(i))
	}
	a.Paths = append(a.Paths, "dir/"+pad+"PATH-TAIL")
	a.ResolvedPaths = append(append([]string{}, a.Paths[:40]...), "moved/"+pad+"RESOLVED-TAIL")
	name := "V" + strings.Repeat("N", 400) + "NAME-TAIL"
	a.EnvNames = []string{name}
	a.Env = []aisession.AskEnv{{Name: name, Value: pad + "VALUE-TAIL"}}
	return a
}

var longTails = []string{"LINE-TAIL", "PROGRAM-TAIL", "CWD-TAIL", "PATH-TAIL", "RESOLVED-TAIL", "NAME-TAIL", "VALUE-TAIL", "dir/39"}

// ai status, ai respond and the foreground prompt print a request whole:
// every tail is there, and nothing says it was cut.
func TestPrintAskShowsVeryLongValuesWhole(t *testing.T) {
	var b bytes.Buffer
	printAsk(&b, longAsk("ask_0000000000000001"))
	for _, tail := range longTails {
		if !strings.Contains(b.String(), tail) {
			t.Errorf("printAsk leaves out %s", tail)
		}
	}
	if b.Len() < 5*20000*8 {
		t.Errorf("printAsk printed %d bytes", b.Len())
	}
	// The MCP tools return the request as JSON: every value is whole.
	raw, err := json.Marshal(longAsk("ask_0000000000000001"))
	if err != nil {
		t.Fatal(err)
	}
	for _, tail := range longTails {
		if !bytes.Contains(raw, []byte(tail)) {
			t.Errorf("the JSON leaves out %s", tail)
		}
	}
}

// The foreground prompt shows the whole request and a yes allows it.
func TestPromptAllowsAVeryLongRequest(t *testing.T) {
	h := startPrompt(t)
	h.p.onAsk(longAsk("ask_0000000000000002"))
	h.waitShown(t, "ask_0000000000000002")
	out := h.out.String()
	for _, tail := range longTails {
		if !strings.Contains(out, tail) {
			t.Errorf("the prompt leaves out %s", tail)
		}
	}
	h.typeLine("y\n")
	h.wantAnswer(t, "ask_0000000000000002", aisession.Allow)
}
