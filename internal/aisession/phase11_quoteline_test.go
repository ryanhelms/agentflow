//go:build linux || darwin

package aisession

import (
	"os/exec"
	"slices"
	"strings"
	"testing"
)

// Phase 11 P8.7: the command line an ask shows (quoteLine) is the POSIX
// shell form of the program and its arguments: pasted into sh, it gives
// back exactly those arguments, whatever quotes, spaces or expansions they
// hold. (A hidden character in it is shown as a mark, so a line holding one
// is for reading, not pasting.)
func TestPhase11AskCommandLinePastesAsItsArguments(t *testing.T) {
	for _, args := range [][]string{
		{"plain", "a-b_c.d/e"},
		{"a b", "it's", `say "hi"`, "$HOME", "`id`", "$(id)", "a;b", "a|b", "a&b", "*", "~", "!x", `back\slash`, ""},
		{"--flag=value with space", "''", `'\''`},
	} {
		line := quoteLine("runit", args)
		if out, err := exec.Command("/bin/sh", "-n", "-c", line).CombinedOutput(); err != nil {
			t.Fatalf("sh -n refuses %q: %v %s", line, err, out)
		}
		out, err := exec.Command("/bin/sh", "-c", `runit() { for a in "$@"; do printf '%s\0' "$a"; done; }; `+line).Output()
		if err != nil {
			t.Fatalf("sh does not run %q: %v", line, err)
		}
		got := strings.Split(strings.TrimSuffix(string(out), "\x00"), "\x00")
		if !slices.Equal(got, args) {
			t.Errorf("%q pastes as %q, want %q", line, got, args)
		}
		if Visible(line, 0) != line {
			t.Errorf("a line without hidden characters is changed when shown: %q", line)
		}
	}
}
