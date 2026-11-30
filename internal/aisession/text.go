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
// command line, a working directory, an environment value): terminal
// sequences and invalid UTF-8 are dropped, and every hazard character
// (newline and tab included) is written as <U+XXXX>, so the person sees
// exactly which characters are there instead of a look-alike. The result
// is clamped to max bytes. Visible leaves text it already made unchanged,
// so a reader may apply it again to what agentflow stored.
func Visible(s string, max int) string {
	return Clamp(markHazards(StripTerminal(s), false), max)
}

// VisibleRaw is Visible for a value that comes from outside agentflow (a
// path, a command line, an environment value), applied once where agentflow
// first shows or stores it: the text "<U+" itself is also written with its
// "<" as <U+003C>, so a name holding the literal text "<U+202E>" never
// looks like one holding U+202E (phase 11 P5.14).
func VisibleRaw(s string, max int) string {
	return Clamp(markHazards(StripTerminal(s), true), max)
}

// VisibleAll is VisibleRaw that drops nothing: invalid UTF-8 is shown as
// U+FFFD and every terminal sequence's characters are marked like other
// hazards (ESC as <U+001B>), never removed (phase 11 B.8).
func VisibleAll(s string, max int) string {
	if !utf8.ValidString(s) {
		s = strings.ToValidUTF8(s, "\uFFFD")
	}
	return Clamp(markHazards(s, true), max)
}

func markHazards(s string, literal bool) string {
	var b strings.Builder
	for i, r := range s {
		switch {
		case Hazard(r):
			fmt.Fprintf(&b, "<U+%04X>", r)
		case literal && r == '<' && strings.HasPrefix(s[i+1:], "U+"):
			b.WriteString("<U+003C>")
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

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
