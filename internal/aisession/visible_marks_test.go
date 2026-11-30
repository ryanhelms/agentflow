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
		{"bad\xffbyte", "bad<0xFF>byte"},
		{"a\xfeb", "a<0xFE>b"},
		{"a\ufffdb", "a\ufffdb"},
		{"cut\xe2\x82", "cut<0xE2><0x82>"},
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

// VisibleCut ends a shortened value in a mark that says how much is left
// out, and never shortens one that fits.
func TestVisibleCutSaysWhatIsLeftOut(t *testing.T) {
	if got := VisibleCut("short", 100); got != "short" {
		t.Errorf("a value that fits: %q", got)
	}
	in := strings.Repeat("a", 200) + "\x1btail"
	got := VisibleCut(in, 100)
	if len(got) > 100 || !strings.HasSuffix(got, " more bytes]") || !strings.Contains(got, "[cut: ") {
		t.Errorf("VisibleCut = %q", got)
	}
}

// A transcript-only path has its token shapes redacted; a request value
// (Visible) never does.
func TestTranscriptValueRedacts(t *testing.T) {
	tok := "ghp_" + strings.Repeat("Ab1", 8)
	if got := transcriptValue("dir/" + tok + "/\u200b.txt"); strings.Contains(got, tok) || !strings.Contains(got, Redacted) || !strings.Contains(got, "<U+200B>") {
		t.Errorf("transcriptValue = %q", got)
	}
	if got := Visible("dir/"+tok, 0); !strings.Contains(got, tok) {
		t.Errorf("Visible redacted a request value: %q", got)
	}
}

// A token split by an escape or a hidden character never survives in a
// transcript copy: neither half stays in the clear.
func TestTranscriptValueRedactsSplitTokens(t *testing.T) {
	for _, c := range []struct{ in, part string }{
		{"dir/ghp_AAAAAAAAAA\x1b[0mBBBBBBBBBBBBBBBB.txt", "AAAAAAAAAA"},
		{"dir/ghp_AAAAAAAAAA\u200bBBBBBBBBBBBBBBBB.txt", "BBBBBBBBBBBB"},
		{"dir/sk-ant-api03-" + strings.Repeat("C", 10) + "\x1b[0m" + strings.Repeat("D", 32), "DDDDDDDD"},
		{"dir/ghp_" + strings.Repeat("E", 24) + "\x1b[31m" + strings.Repeat("F", 16), "FFFFFFFF"},
		{"dir/ghp_AAAAAAAAAA\x1bXBBBBBBBBBBBBBBBB.txt", "BBBBBBBBBBBB"},
		{"dir/ghp_AAAAAAAAAA\x1b]BBBBBBBBBBBBBBBB.txt", "BBBBBBBBBBBB"},
		{"dir/ghp_AAAAAAAAAA\x1bPBBBBBBBBBBBBBBBB.txt", "BBBBBBBBBBBB"},
		{"dir/sk-ant-api03-" + strings.Repeat("C", 10) + "\x1bX" + strings.Repeat("D", 32), "DDDDDDDD"},
		// split by two sequences that each way of removing them reads differently
		{"dir/ghp_AAAAAAAAAA\x1bPBBBBBBBB\x1b[;mCCCCCCCC", "CCCCCCCC"},
		{"dir/ghp_AAAAAAAAAA\u009dBBBBBBBB\u009b;mCCCCCCCC", "CCCCCCCC"},
		{"dir/ghp_AAAAAAAAAA\u009b;BBBBBBBB\u009dCCCCCCCC", "CCCCCCCC"},
	} {
		got := transcriptValue(c.in)
		if strings.Contains(got, c.part) || strings.Contains(got, "AAAAAAAAAA") || strings.Contains(got, "BBBBBBBB") {
			t.Errorf("transcriptValue(%q) = %q", c.in, got)
		}
	}
	// Any ESC replaces the whole transcript value; a hidden character alone
	// is shown marked.
	if got := transcriptValue("dir/plain\x1b.txt"); got != Redacted {
		t.Errorf("a path with an ESC: %q", got)
	}
	if got := transcriptValue("dir/plain\u200b.txt"); got != "dir/plain<U+200B>.txt" {
		t.Errorf("a path without a token: %q", got)
	}
}
