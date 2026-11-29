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
func Sanitize(s string, max int) string {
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
	return Clamp(s, max)
}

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
// is clamped to max bytes.
func Visible(s string, max int) string {
	s = StripTerminal(s)
	var b strings.Builder
	for _, r := range s {
		if Hazard(r) {
			fmt.Fprintf(&b, "<U+%04X>", r)
			continue
		}
		b.WriteRune(r)
	}
	return Clamp(b.String(), max)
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

// Redact replaces known token shapes with [redacted], and the value of
// every assignment to a secret-sounding name (redactAssignment).
func Redact(s string) string {
	return redactAssignment(redactRe.ReplaceAllString(s, Redacted))
}

// assignmentRe is an assignment, with = := or :, to a name that holds
// password, passwd, secret, token, api key, access key, private key or
// credential, with _ - . or nothing around them (AWS_SECRET_ACCESS_KEY,
// "api-key", --password). The name may be quoted, as in JSON or YAML, and
// the value quoted (also with escaped quotes) or bare. Only the value is
// replaced. The AI path redacts these; agentflow commit's secret check
// (internal/app) does not use this pattern.
var assignmentRe = regexp.MustCompile(`(?i)([A-Za-z0-9_.\-]*(?:password|passwd|secret|token|api[ _.\-]?key|access[ _.\-]?key|private[ _.\-]?key|credential)[A-Za-z0-9_.\-]*)` +
	`(\\?["']?[ \t]*(?::=|[:=])[ \t]*)` +
	`(\\"[^"\n]*?\\"|"[^"\n]*"|'[^'\n]*'|<[^<>\n]*>|[^\s"'\x60,;]+)`)

func redactAssignment(s string) string {
	return assignmentRe.ReplaceAllStringFunc(s, func(m string) string {
		sub := assignmentRe.FindStringSubmatch(m)
		value := sub[3]
		quote := ""
		switch {
		case strings.HasPrefix(value, `\"`):
			quote, value = `\"`, strings.TrimSuffix(strings.TrimPrefix(value, `\"`), `\"`)
		case len(value) >= 2 && (value[0] == '"' || value[0] == '\''):
			quote, value = value[:1], value[1:len(value)-1]
		}
		if placeholder(value) {
			return m
		}
		return sub[1] + sub[2] + quote + Redacted + quote
	})
}

// placeholder is a value that holds no secret: empty, a variable
// ($VAR, ${...}, ${{ ... }}), <...>, only asterisks, or already redacted.
func placeholder(v string) bool {
	v = strings.TrimSpace(v)
	switch {
	case v == "", v == Redacted, strings.HasPrefix(v, "$"),
		strings.HasPrefix(v, "<") && strings.HasSuffix(v, ">"),
		strings.Trim(v, "*") == "":
		return true
	}
	return false
}
