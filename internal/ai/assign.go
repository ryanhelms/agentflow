package ai

import (
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/ryanhelms/agentflow/internal/aisession"
)

// Assignment redaction: the value of an assignment to a secret-sounding
// name is replaced with [redacted]. It runs only on text agentflow
// collected or a harness drafted on the way to a harness prompt or a
// draft: Filter's parts, labels and sources, the targets' labels, the
// manifest's ticket text and the answer's cleaning. aisession.Sanitize,
// and so transcripts and permission asks, keep only the token shapes of
// aisession.Redact, and agentflow commit's check (internal/app) does not
// use this rule.

// assignNameRe is a secret-sounding name, the quote that may close it (JSON
// or YAML) and the operator. The keyword may stand anywhere in the name
// (DB_PASSWORD_PROD, AWS_SECRET_ACCESS_KEY, --private-key). "==" and "::"
// are matched so that they are never read as "=" or ":"; the value after
// the operator is read by assignValue.
var assignNameRe = regexp.MustCompile(`(?i)([A-Za-z0-9_.\-]*(?:password|passwd|secret|token|api[ _.\-]?key|access[ _.\-]?key|private[ _.\-]?key|credential)[A-Za-z0-9_.\-]*)` +
	`\\?["']?[ \t]*(:=|=>|==|::|[:=])[ \t]*`)

// hiddenRe is what never joins or breaks a word for the match: a
// <U+XXXX> code (as visible and aisession.Visible write a hidden
// character, and 'U+XXXX' as labelText leaves it in a part's name), with
// the rest of a terminal sequence an escape code starts, and a raw
// terminal sequence. The two-byte escapes (ESC and one letter)
// leave their letter, which can only lengthen a name.
var hiddenRe = regexp.MustCompile(`[<']U\+001B[>'](?:\[[0-?]*[ -/]*[@-~]|\][^\n]*?(?:[<']U\+0007[>']|[<']U\+001B[>']\\)|[ -/]+[0-~])?` +
	`|[<']U\+[0-9A-Fa-f]{4,6}[>']` +
	`|\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b\n]*(?:\x07|\x1b\\)?|[ -/]+[0-~])?`)

// redactAssignments replaces the value of every assignment (=, :=, :, or
// => with a quoted value) to a secret-sounding name with [redacted],
// quoted or bare. The match reads s without its hidden characters and
// codes, so a zero width space or an ANSI code inside the name, the
// operator or the value does not hide it; only the value's span of s is
// replaced. A bare value ends at whitespace, a quote, a comma and the
// shell's & | ; < > ` and "$(", so a command that follows stays visible.
// Kept: placeholders, calls, nil and the like, and numbers given to
// count-like names (keepValue). The result is a fixed point.
func redactAssignments(s string) string {
	plain, at := withoutHidden(s)
	var b strings.Builder
	last := 0 // bytes of s written
	for pos := 0; pos < len(plain); {
		m := assignNameRe.FindStringSubmatchIndex(plain[pos:])
		if m == nil {
			break
		}
		name := plain[pos+m[2] : pos+m[3]]
		op := plain[pos+m[4] : pos+m[5]]
		vs := pos + m[1]
		start, end, quoted := assignValue(plain, vs, urlUser(plain, pos+m[2]))
		pos = max(end, vs, pos+m[1])
		if op == "==" || op == "::" || start == end || op == "=>" && !quoted {
			continue
		}
		if keepValue(name, plain[start:end], quoted) {
			continue
		}
		from, to := at[start], at[end-1]+1
		b.WriteString(s[last:from])
		b.WriteString(aisession.Redacted)
		last = to
	}
	if last == 0 {
		return s
	}
	b.WriteString(s[last:])
	return b.String()
}

// assignmentSecret reports whether s holds an assignment
// redactAssignments would redact: the last check on a built prompt, where
// every part has already been redacted, so a hit means a bypass.
func assignmentSecret(s string) bool { return redactAssignments(s) != s }

// withoutHidden is s with hiddenRe's matches and raw hazard characters
// (other than newline and tab) removed, and the offset in s of each byte
// of the result.
func withoutHidden(s string) (string, []int) {
	spans := hiddenRe.FindAllStringIndex(s, -1)
	var b strings.Builder
	at := make([]int, 0, len(s))
	for i := 0; i < len(s); {
		if len(spans) > 0 && i >= spans[0][0] {
			i = max(i, spans[0][1])
			spans = spans[1:]
			continue
		}
		r, n := utf8.DecodeRuneInString(s[i:])
		if r != '\n' && r != '\t' && (aisession.Hazard(r) || r == utf8.RuneError && n == 1) {
			i += n
			continue
		}
		for k := range n {
			at = append(at, i+k)
		}
		b.WriteString(s[i : i+n])
		i += n
	}
	return b.String(), at
}

// urlUser reports whether the name at i is a URL's user name
// (https://x-access-token:...@host), whose password ends at @ or /.
func urlUser(s string, i int) bool { return i >= 3 && s[i-3:i] == "://" }

// assignValue reads the value that starts at i: the inside of a quoted
// value ("...", '...' or \"...\"), or a bare value up to whitespace, a
// quote, a comma, & | ; < > `, "$(" or, in a URL, @ and /. A value that
// starts with < is a placeholder or a redirection and is empty.
func assignValue(s string, i int, url bool) (start, end int, quoted bool) {
	rest := s[i:]
	for _, q := range []string{`\"`, `"`, `'`} {
		if strings.HasPrefix(rest, q) {
			closing := strings.Index(rest[len(q):], q)
			nl := strings.IndexByte(rest[len(q):], '\n')
			if closing < 0 || nl >= 0 && nl < closing {
				return i, i, false
			}
			return i + len(q), i + len(q) + closing, true
		}
	}
	stop := " \t\r\n\"'`,;&|<>"
	if url {
		stop += "@/"
	}
	n := strings.IndexAny(rest, stop)
	if n < 0 {
		n = len(rest)
	}
	if d := strings.Index(rest[:n], "$("); d >= 0 {
		n = d
	}
	return i, i + n, false
}

var (
	callRe  = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_.]*\(`)
	countRe = regexp.MustCompile(`(?i)(?:tokens|[_.\-](?:length|len|ttl|limit|count|size|timeout|expiry|expires|seconds|age|bits|bytes|max|min))$`)
	numRe   = regexp.MustCompile(`^-?[0-9][0-9_.]*(?:ms|s|m|h|d)?$`)
)

// keepValue reports whether a value holds no secret: a placeholder (empty,
// $VAR, ${...}, ${{ ... }}, only asterisks, already [redacted]); and, when
// bare, a call (getToken(), os.Getenv(...)), nil, null, none, true, false
// or undefined, or a number given to a count-like name: one that ends in
// "tokens", or in _ - or . and a word such as length, ttl, limit or max
// (max_tokens: 1024, TOKEN_TTL=3600, but not PASSWORD_ADMIN=1234).
func keepValue(name, v string, quoted bool) bool {
	t := strings.TrimSpace(v)
	switch {
	case t == "", strings.HasPrefix(t, "$"), strings.Trim(t, "*") == "", strings.ReplaceAll(t, aisession.Redacted, "") == "":
		return true
	case quoted:
		return false
	case callRe.MatchString(t):
		return true
	}
	switch strings.ToLower(t) {
	case "nil", "null", "none", "true", "false", "undefined":
		return true
	}
	return countRe.MatchString(name) && numRe.MatchString(t)
}
