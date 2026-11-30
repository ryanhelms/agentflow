package aisession

import (
	"strings"
	"testing"
)

// Phase 11 B.8: a terminal sequence whose final byte is a token's first
// character never leaves the rest of the token in the clear; the token is
// marked [redacted].
func TestPhase11TerminalCodeBeforeAToken(t *testing.T) {
	gh := "ghp_" + strings.Repeat("Zq9K", 6)
	aws := "AKIA" + strings.Repeat("Q", 16)
	sk := "sk-" + strings.Repeat("a1B2", 5)
	for _, c := range []struct{ name, in, secret string }{
		{"ESC final is the token's first character", "x \x1b" + gh, gh[1:]},
		{"ESC final in the Fe range", "x \x1b" + aws, aws[1:]},
		{"ESC final s", "x \x1b" + sk, sk[1:]},
		{"CSI whose final byte is the token's first", "x \x1b[" + gh, gh[1:]},
		{"CSI with parameters", "x \x1b[1;2" + gh, gh[1:]},
		{"8-bit CSI", "x \u009b" + gh, gh[1:]},
		{"charset designation", "x \x1b(" + aws, aws[1:]},
		{"plain", "x " + gh, gh},
	} {
		t.Run(c.name, func(t *testing.T) {
			got := Sanitize(c.in, 0)
			if strings.Contains(got, c.secret[:12]) || !strings.Contains(got, Redacted) {
				t.Errorf("Sanitize(%q) = %q", c.in, got)
			}
			if line := SanitizeLine(c.in, 0); strings.Contains(line, c.secret[:12]) {
				t.Errorf("SanitizeLine(%q) = %q", c.in, line)
			}
		})
	}
	// Text without a token is unchanged by the first pass.
	if got := Sanitize("plain \x1b[31mred\x1b[0m text", 0); got != "plain red text" {
		t.Errorf("plain text: %q", got)
	}
}

// Phase 11 B.8: a changed control-file name keeps every character: hidden
// characters and terminal sequences are marked, never dropped.
func TestPhase11ChangedNamesMarkHiddenCharacters(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"AGENTS\u200b.md", "AGENTS<U+200B>.md"},
		{".claude/settings\u202e.json", ".claude/settings<U+202E>.json"},
		{".github/workflows/a\x1b[31m.yml", ".github/workflows/a<U+001B>[31m.yml"},
		{"CLAUDE\u00a0.md", "CLAUDE<U+00A0>.md"},
		{"a\tb", "a<U+0009>b"},
		{"bad\xffbyte", "bad�byte"},
		{"x/<U+202E>.md", "x/<U+003C>U+202E>.md"},
	} {
		if got := changedName(c.in); got != c.want {
			t.Errorf("changedName(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

// Phase 11 P5.14: the literal text "<U+202E>" in a name is shown apart from
// the character U+202E.
func TestPhase11LiteralMarkerIsEscaped(t *testing.T) {
	literal, real := VisibleRaw("a<U+202E>b", 0), VisibleRaw("a\u202eb", 0)
	if literal == real {
		t.Fatalf("both show as %q", real)
	}
	if real != "a<U+202E>b" || literal != "a<U+003C>U+202E>b" {
		t.Errorf("real %q, literal %q", real, literal)
	}
	if got := VisibleRaw("a < b <U c", 0); got != "a < b <U c" {
		t.Errorf("a plain < was changed: %q", got)
	}
	// A reader that shows stored text again with Visible changes nothing.
	if again := Visible(literal, 0); again != literal {
		t.Errorf("Visible again: %q", again)
	}
}

// Phase 11 B.8: a token split in the middle by a terminal sequence or a
// hidden character is redacted whole; neither its head nor its tail stays.
func TestPhase11TokenSplitInTheMiddle(t *testing.T) {
	head, tail := "sk-ant-api03-AAAA", strings.Repeat("B", 24)
	gh := "ghp_" + strings.Repeat("C", 20)
	for _, c := range []struct{ name, in, tail string }{
		{"CSI reset", "x " + head + "\x1b[0m" + tail + " y", tail},
		{"CSI colour after a full token", "x " + gh + "\x1b[31m" + tail + " y", tail},
		{"zero-width space", "x " + gh + "​" + tail + " y", tail},
		{"two splits", "x " + head + "\x1b[0m" + tail + "\x1b[1m" + "DDDDDDDDDD y", "DDDDDDDDDD"},
	} {
		t.Run(c.name, func(t *testing.T) {
			for _, got := range []string{Sanitize(c.in, 0), SanitizeLine(c.in, 0)} {
				if strings.Contains(got, c.tail[:8]) || strings.Contains(got, "AAAA") || strings.Contains(got, "CCCC") {
					t.Errorf("%q gives %q", c.in, got)
				}
				if got != "x "+Redacted+" y" {
					t.Errorf("%q gives %q, want only the marker between x and y", c.in, got)
				}
			}
		})
	}
}
