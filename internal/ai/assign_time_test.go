package ai

import (
	"strings"
	"testing"
	"time"
)

// Hostile input stays linear: 64 KiB of OSC starts with no terminator, or
// many quoted assignments on one line, take well under a second, and under
// -race (several times slower) under raceLimit. The quadratic pattern of
// 467ddb2 took two minutes on the raw OSC starts without -race.
func TestRedactionIsLinear(t *testing.T) {
	for name, s := range map[string]string{
		"raw OSC starts":  strings.Repeat("\x1b]", 32<<10),
		"OSC codes":       strings.Repeat("<U+001B>]", 8<<10),
		"label OSC codes": strings.Repeat("'U+001B']", 8<<10),
		"CSI starts":      strings.Repeat("\x1b[", 32<<10),
		"quoted values":   strings.Repeat("token='x' ", 6<<10),
		"open quotes":     strings.Repeat(`token="`, 9<<10),
		"OSC and keyword": strings.Repeat("token\x1b]", 9<<10),
	} {
		start := time.Now()
		if _, err := Filter([]Part{{Kind: PartLog, Label: "log", Source: "ci", Text: s}}, FilterOptions{Root: "/nowhere"}); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if d := time.Since(start); d > raceLimit {
			t.Errorf("%s: Filter took %v", name, d)
		}
	}
}

// OSC sequences ended by BEL or ST, raw or as codes, are still read past.
func TestOSCStillHidden(t *testing.T) {
	for in, want := range map[string]string{
		"\x1b]0;title\x07password=abc":           "\x1b]0;title\x07password=" + red,
		"\x1b]0;title\x1b\\password=abc":         "\x1b]0;title\x1b\\password=" + red,
		"<U+001B>]0;title<U+0007>password=abc":   "<U+001B>]0;title<U+0007>password=" + red,
		"<U+001B>]0;title<U+001B>\\password=abc": "<U+001B>]0;title<U+001B>\\password=" + red,
		"pass<U+001B>]8;;x<U+001B>\\word=abc":    "pass<U+001B>]8;;x<U+001B>\\word=" + red,
		"pass'U+001B']8;;x'U+0007'word=abc":      "pass'U+001B']8;;x'U+0007'word=" + red,
		"<U+001B>]unterminated password=abc":     "<U+001B>]unterminated password=" + red,
		"\x1b]unterminated password=abc":         "\x1b]unterminated password=" + red,
	} {
		if got := redactAssignments(in); got != want {
			t.Errorf("redactAssignments(%q) = %q, want %q", in, got, want)
		}
	}
}
