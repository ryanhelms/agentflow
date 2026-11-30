package aisession

import (
	"strings"
	"testing"
)

// Visible marks every hazard character, escape and C1 controls included,
// and removes nothing: the text after a terminal sequence is always shown.
func TestVisibleMarksAndKeepsEverything(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"a\x1bXb", "a<U+001B>Xb"},
		{"a\x1b[31mb", "a<U+001B>[31mb"},
		{"a\x1b]0;t\x07b", "a<U+001B>]0;t<U+0007>b"},
		{"a\x1bPq\x1b\\b", "a<U+001B>Pq<U+001B>\\b"},
		{"a\u009b31mb", "a<U+009B>31mb"},
		{"a\u009dt\u009cb", "a<U+009D>t<U+009C>b"},
		{"a\x1b", "a<U+001B>"},
		{"tab\there\nnl", "tab<U+0009>here<U+000A>nl"},
		{"bad\xffbyte", "bad�byte"},
		{"plain", "plain"},
	} {
		got := Visible(c.in, 0)
		if got != c.want {
			t.Errorf("Visible(%q) = %q, want %q", c.in, got, c.want)
		}
		if again := Visible(got, 0); again != got {
			t.Errorf("Visible again changed %q to %q", got, again)
		}
	}
	// The cut never splits a mark.
	in := strings.Repeat("a", 10) + "\x1b" + "tail"
	for max := 1; max <= 25; max++ {
		got := Visible(in, max)
		if len(got) > max || strings.Contains(got, "<U") && !strings.Contains(got, "<U+001B>") {
			t.Errorf("Visible(_, %d) = %q", max, got)
		}
	}
}
