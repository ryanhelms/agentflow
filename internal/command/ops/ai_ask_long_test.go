package ops

import (
	"bytes"
	"encoding/json"
	"os"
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
func longAsk(id string) aisession.AskRecord { return sizedAsk(id, 20000, 20000, 20000) }

// sizedAsk is longAsk's request with its long values made of an 8-byte
// mark repeated line times in the command line, env times in the env value,
// and path times in each long path, the program and the folder.
func sizedAsk(id string, line, env, path int) aisession.AskRecord {
	pad := func(n int) string { return strings.Repeat("<U+0001>", n) }
	a := aisession.AskRecord{ID: id, Kind: aisession.KindTerminal, Reason: "terminal", CanAllow: true, ExpiresAt: time.Now().Add(time.Minute),
		Line: "runit '" + pad(line) + "; LINE-TAIL'", Program: "/bin/" + pad(path) + "PROGRAM-TAIL", Cwd: "sub/" + pad(path) + "CWD-TAIL"}
	for i := range 40 {
		a.Paths = append(a.Paths, "dir/"+strconv.Itoa(i))
	}
	a.Paths = append(a.Paths, "dir/"+pad(path)+"PATH-TAIL")
	a.ResolvedPaths = append(append([]string{}, a.Paths[:40]...), "moved/"+pad(path)+"RESOLVED-TAIL")
	name := "V" + strings.Repeat("N", 400) + "NAME-TAIL"
	a.EnvNames = []string{name}
	a.Env = []aisession.AskEnv{{Name: name, Value: pad(env) + "VALUE-TAIL"}}
	return a
}

// onLongAsk sends the prompt a long request. Each value is over its old
// limit: 68,000 bytes of command line (64 KiB), 37,600 of env value (36
// KiB), 4,800 of each path, the program and the folder (4 KiB). The prompt
// has 2 s to appear, and under -race on a loaded machine printing all of
// longAsk takes most of that or more. With AGENTFLOW_SOAK=1 the request is
// longAsk and the prompt has a minute; make soak runs only TestSoak, so set
// the variable by hand.
func (h *promptHarness) onLongAsk(id string) {
	a := sizedAsk(id, 8500, 4700, 600)
	if os.Getenv("AGENTFLOW_SOAK") == "1" {
		a, h.showWait = longAsk(id), time.Minute
	}
	h.p.onAsk(a)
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
	h.onLongAsk("ask_0000000000000002")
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

// Before the prompt of a long request, a plain line gives each long value's
// length and says to read all of it; a short request has no such line, and
// nothing is cut.
func TestLongAskNoteBeforeThePrompt(t *testing.T) {
	var b bytes.Buffer
	a := longAsk("ask_0000000000000003")
	printAskToAnswer(&b, a)
	out := b.String()
	lines := strings.Split(strings.TrimSuffix(out, "\n"), "\n")
	note := lines[len(lines)-1]
	if !strings.HasPrefix(note, "This request is long: the command has ") || !strings.Contains(note, "path 41 has ") ||
		!strings.Contains(note, "the value of variable 1 has ") || !strings.Contains(note, "Scroll up to its first line (Request ask_0000000000000003)") {
		t.Errorf("note %q", note)
	}
	for _, tail := range longTails {
		if !strings.Contains(out, tail) {
			t.Errorf("%s is left out", tail)
		}
	}
	// Many short lines are long too.
	many := testAsk("ask_0000000000000004", time.Minute)
	for i := range 50 {
		many.Paths = append(many.Paths, "p"+strconv.Itoa(i))
	}
	b.Reset()
	printAskToAnswer(&b, many)
	if !strings.Contains(b.String(), "This request is long. Scroll up") {
		t.Errorf("50 paths: %q", b.String())
	}
	b.Reset()
	printAskToAnswer(&b, testAsk("ask_0000000000000005", time.Minute))
	if strings.Contains(b.String(), "This request is long") {
		t.Errorf("a short request: %q", b.String())
	}
	// The prompt prints the note right before its question.
	h := startPrompt(t)
	h.onLongAsk("ask_0000000000000006")
	h.waitShown(t, "ask_0000000000000006")
	if got := h.out.String(); !strings.Contains(got, "before you allow it.\nAllow once? [y/N]") {
		t.Errorf("the note is not right before the prompt: %q", got[max(0, len(got)-300):])
	}
}
