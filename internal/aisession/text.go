package aisession

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// NewID returns a fresh session ID.
func NewID() ID { return ID(IDPrefix + randomHex(16)) }

// ValidID reports whether s is a session ID: "ais_" and 32 lowercase hex.
func ValidID(s string) bool { return idRe.MatchString(s) }

var (
	idRe    = regexp.MustCompile(`^ais_[0-9a-f]{32}$`)
	askIDRe = regexp.MustCompile(`^ask_[0-9a-f]{16}$`)
)

func newAskID() string { return "ask_" + randomHex(8) }

func validAskID(s string) bool { return askIDRe.MatchString(s) }

func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err) // crypto/rand never fails on supported platforms
	}
	return hex.EncodeToString(b)
}

// ---- the Content Filter: every agent string passes it before the store ----

// Sanitize makes agent text safe to store and show: invalid UTF-8 dropped,
// terminal sequences removed, control characters other than newline and
// tab removed, bidirectional controls removed, known token shapes
// redacted, and the result clamped to max bytes at a character boundary.
//
// Tokens are redacted twice: in the text as it came, and once the
// sequences are gone. A sequence's final byte can be a token's first
// character (ESC A before AKIA...), so the second pass alone would see
// only the rest of the token (phase 11 B.8). The first pass's marker
// starts with a NUL, which a two-byte escape takes instead and the
// control filter then drops, so "[redacted]" stays. A token split by a
// sequence or a hidden character (sk-ant-...AAAA ESC[0m BBBB) matches the
// first pass only up to the split, so the token characters that follow a
// marker once the sequences are gone are redacted with it.
func Sanitize(s string, max int) string {
	s = redactRe.ReplaceAllString(s, "\x00"+Redacted)
	s = StripTerminal(s)
	s = strings.Map(func(r rune) rune {
		switch {
		case r == '\n' || r == '\t':
			return r
		case r == '\r':
			return -1
		case Hazard(r):
			return -1
		}
		return r
	}, s)
	s = Redact(s)
	s = redactTailRe.ReplaceAllString(s, Redacted)
	return Clamp(s, max)
}

// redactTailRe is a marker and the token characters right after it.
var redactTailRe = regexp.MustCompile(`\[redacted\][A-Za-z0-9_\-]+`)

// SanitizeLine is Sanitize for one-line text (titles, names, IDs): newlines
// and tabs become spaces.
func SanitizeLine(s string, max int) string {
	s = strings.NewReplacer("\n", " ", "\t", " ").Replace(Sanitize(s, max))
	return strings.TrimSpace(s)
}

// Clamp cuts s to at most max bytes at a character boundary. max <= 0
// keeps s.
func Clamp(s string, max int) string {
	if max <= 0 || len(s) <= max {
		return s
	}
	cut := max
	for cut > 0 && !utf8.RuneStart(s[cut]) {
		cut--
	}
	return s[:cut]
}

// ClampStart keeps the last max bytes of s, cut at a character boundary
// (terminal output is truncated from the start).
func ClampStart(s string, max int) string {
	if max <= 0 || len(s) <= max {
		return s
	}
	start := len(s) - max
	for start < len(s) && !utf8.RuneStart(s[start]) {
		start++
	}
	return s[start:]
}

// Hazard reports whether r is a character that hides or changes what a
// person reads: control, format (Cf, bidirectional controls included),
// surrogate, private use, line and paragraph separators, non-ASCII spaces,
// and fillers and variation selectors. It is the AI panel's hazard set.
func Hazard(r rune) bool {
	switch {
	case unicode.IsControl(r), unicode.Is(unicode.Cf, r), unicode.Is(unicode.Cs, r), unicode.Is(unicode.Co, r),
		unicode.Is(unicode.Zl, r), unicode.Is(unicode.Zp, r), bidiControl(r):
		return true
	case r == 0x00a0, r == 0x1680, r >= 0x2000 && r <= 0x200a, r == 0x202f, r == 0x205f, r == 0x3000,
		r == 0x034f, r == 0x115f, r == 0x1160, r == 0x17b4, r == 0x17b5, r >= 0x180b && r <= 0x180f, r == 0x3164,
		r >= 0xfe00 && r <= 0xfe0f, r == 0xffa0, r >= 0xe0100 && r <= 0xe01ef:
		return true
	}
	return false
}

// Visible shows text that names what will run or be touched (a path, a
// command line, a working directory, an environment value) with every
// character it holds: each hazard character (newline, tab, ESC and the
// other control characters included) is written as <U+XXXX>, so the person
// sees exactly which characters are there instead of a look-alike, and
// nothing is removed. A terminal sequence is shown, not stripped: stripping
// one could take the text after it with it, and a person would allow a
// command they were not shown. A byte that is not valid UTF-8 is written
// as <0xNN>, so a\xffb, a\xfeb and a real U+FFFD stay apart (as
// gitx.Visible does). limit > 0 cuts the result to limit bytes, never
// inside a mark; a permission request uses no limit. Applied again to its
// own result it changes nothing, so a reader may apply it to what
// agentflow stored.
func Visible(s string, limit int) string { return visibleMarks(s, limit, false) }

// VisibleRaw is Visible for a value that comes from outside agentflow (a
// path, a command line, an environment value), applied once where agentflow
// first shows or stores it: the literal text "<U+" and "<0x" is also
// written with its "<" as <U+003C>, so a name holding the text "<U+202E>"
// or "<0xFF>" never looks like one holding U+202E or the byte 0xFF (phase
// 11 P5.14). Like Visible, it removes nothing.
func VisibleRaw(s string, limit int) string { return visibleMarks(s, limit, true) }

// VisibleAll is VisibleRaw; it names the callers that rely on nothing
// being dropped (phase 11 B.8).
func VisibleAll(s string, limit int) string { return VisibleRaw(s, limit) }

// visibleMarks writes s with every hazard character as <U+XXXX> and every
// invalid byte as <0xNN>; literal also marks the "<" of a literal "<U+" or
// "<0x". The result is cut to limit bytes when limit > 0, never inside a
// mark.
func visibleMarks(s string, limit int, literal bool) string {
	var b strings.Builder
	for i := 0; i < len(s); {
		r, n := utf8.DecodeRuneInString(s[i:])
		piece := ""
		switch {
		case r == utf8.RuneError && n <= 1:
			piece = fmt.Sprintf("<0x%02X>", s[i])
		case Hazard(r):
			piece = fmt.Sprintf("<U+%04X>", r)
		case literal && r == '<' && (strings.HasPrefix(s[i+1:], "U+") || strings.HasPrefix(s[i+1:], "0x")):
			piece = "<U+003C>"
		default:
			piece = s[i : i+n]
		}
		if limit > 0 && b.Len()+len(piece) > limit {
			break
		}
		b.WriteString(piece)
		i += max(n, 1)
	}
	return b.String()
}

// VisibleCut is Visible for a transcript item, which may be shortened: a
// value longer than max ends in a cut mark that says how many bytes are not
// shown, so no one takes the start of a value for all of it. A permission
// request is never shortened (it uses VisibleRaw with no limit).
func VisibleCut(s string, max int) string { return cutMarked(Visible(s, 0), max) }

// VisibleRawCut is VisibleCut for a value from outside agentflow: it marks
// as VisibleRaw does, once.
func VisibleRawCut(s string, max int) string { return cutMarked(VisibleRaw(s, 0), max) }

// cutMarked shortens text already marked to at most max bytes, never
// inside a mark, ending in the cut mark.
func cutMarked(full string, max int) string {
	if max <= 0 || len(full) <= max {
		return full
	}
	kept := Visible(full, max-len(cutMarkFor(len(full))))
	return kept + cutMarkFor(len(full)-len(kept))
}

// transcriptValue is a path in a transcript-only item (a tool call's
// locations and diff, a file item): known token shapes redacted, then
// VisibleRawCut. A value with any ESC, or the 8-bit CSI or OSC
// introducer, is replaced whole by [redacted]: the ways of removing
// terminal sequences read a token split by two of them differently, so no
// copy is sure to show it whole. A token split by a hidden character is
// matched on a copy without them; when redacting the value as it is does
// not remove every such match, the whole value is replaced by [redacted].
// A permission request's values are never redacted, so the person sees
// what runs.
func transcriptValue(s string) string {
	if strings.ContainsAny(s, "\x1b\u009b\u009d") {
		return Redacted
	}
	r := Redact(s)
	if leaksToken(r) {
		return Redacted
	}
	return VisibleRawCut(r, maxTranscriptPath)
}

// escPairRe is an ESC and the one character after it.
var escPairRe = regexp.MustCompile(`\x1b.?`)

// leaksToken reports whether s still holds a token shape, or token
// characters right after a [redacted] marker (the tail of a token split in
// the middle), in any of three copies: with only the hidden characters
// removed; with each ESC and the character after it removed too (ESC X,
// and the introducers of OSC and DCS, whose full stripping would take the
// token's tail with it); and with whole terminal sequences removed (CSI
// and its kin).
func leaksToken(s string) bool {
	unhidden := func(s string) string {
		return strings.Map(func(r rune) rune {
			if Hazard(r) {
				return -1
			}
			return r
		}, s)
	}
	for _, c := range []string{unhidden(s), unhidden(escPairRe.ReplaceAllString(s, "")), unhidden(StripTerminal(s))} {
		if redactRe.MatchString(c) || redactTailRe.MatchString(c) {
			return true
		}
	}
	return false
}

// maxTranscriptPath bounds a path in a transcript-only item.
const maxTranscriptPath = 1024

// cutMarkFor is the mark VisibleCut appends when it leaves out n bytes.
func cutMarkFor(n int) string { return fmt.Sprintf(" [cut: %d more bytes]", n) }

func bidiControl(r rune) bool {
	return r == 0x061C || r == 0x200E || r == 0x200F || r >= 0x202A && r <= 0x202E || r >= 0x2066 && r <= 0x2069
}

// terminal sequences: CSI, OSC (to BEL or ST), DCS/SOS/PM/APC strings,
// two-byte escapes, and the 8-bit C1 forms.
var terminalRe = regexp.MustCompile(`\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[PX^_][^\x1b]*(?:\x1b\\)?|\x1b[@-Z\\-_]|\x1b.?|\x{9b}[0-?]*[ -/]*[@-~]|\x{9d}[^\x07\x{9c}]*[\x07\x{9c}]?`)

// StripTerminal removes terminal control sequences from s and drops
// invalid UTF-8.
func StripTerminal(s string) string {
	if !utf8.ValidString(s) {
		s = strings.ToValidUTF8(s, "")
	}
	return terminalRe.ReplaceAllString(s, "")
}

// redaction: a help, not a guarantee.
var redactRe = regexp.MustCompile(`gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_\-]{10,}|sk-[A-Za-z0-9_\-]{16,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9\-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)`)

// Redacted replaces a token match.
const Redacted = "[redacted]"

// Redact replaces known token shapes with [redacted].
func Redact(s string) string { return redactRe.ReplaceAllString(s, Redacted) }
