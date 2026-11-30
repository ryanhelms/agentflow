package hooks

import (
	"regexp"
	"strings"
)

var (
	// msgFlagRe finds a -m or --message flag and its separator.
	msgFlagRe = regexp.MustCompile(`(?:-m|--message)(?:\s+|=)`)
	// msgQuotedRe is a quoted value at the start of the rest.
	msgQuotedRe = regexp.MustCompile(`^(?s:"(?:[^"\\]|\\.)*"|'[^']*')`)
	// heredocStartRe is `$(cat <<EOF`, `<<'EOF'`, `<<"EOF"` or `<<-EOF`, with any
	// delimiter word, up to the end of its line.
	heredocStartRe = regexp.MustCompile(`^\$\(\s*cat\s+<<(-?)\s*(?:'(\w+)'|"(\w+)"|(\w+))[ \t]*\n`)
)

// commitMessages returns the values of every -m and --message flag in cmd:
// a quoted string, or a `$(cat <<EOF ... EOF)` heredoc, bare or inside double
// quotes as agents write it (P5.7). A value in another form is skipped.
//
// A heredoc value the hook cannot read exactly (it never closes, text is
// joined to it, or an unquoted delimiter leaves `$`, a backtick or a backslash
// for the shell to expand) is returned as its unread text, which fails the
// convention check, so pre-bash refuses the command. The scan stops there:
// every byte of cmd is read a bounded number of times, so hostile input
// cannot make it quadratic.
func commitMessages(cmd string) []string {
	var parts []string
	for pos := 0; pos < len(cmd); {
		loc := msgFlagRe.FindStringIndex(cmd[pos:])
		if loc == nil {
			break
		}
		pos += loc[1]
		rest := cmd[pos:]
		body, n, state := heredocArg(rest)
		switch state {
		case heredocRead:
			parts = append(parts, body)
			pos += n
			continue
		case heredocUnreadable:
			return append(parts, unreadText(rest))
		}
		if q := msgQuotedRe.FindString(rest); q != "" {
			parts = append(parts, unquote(q))
			pos += len(q)
		}
	}
	return parts
}

// unreadText is what commitMessages reports for a heredoc it cannot read: the
// quoted literal when the value is quoted, else its first line. Neither can
// pass the convention check, since both start with `$(` or a quote.
func unreadText(rest string) string {
	if q := msgQuotedRe.FindString(rest); q != "" {
		return unquote(q)
	}
	line, _, _ := strings.Cut(rest, "\n")
	return line
}

type heredocState int

const (
	heredocNone       heredocState = iota // the value is not a heredoc
	heredocRead                           // the heredoc's text is exact
	heredocUnreadable                     // a heredoc the hook cannot read exactly
)

// heredocArg reads a `$(cat <<DELIM ... DELIM)` value at the start of rest,
// optionally inside double quotes. It returns the heredoc's text and the
// length of rest it used.
func heredocArg(rest string) (string, int, heredocState) {
	s := rest
	quoted := strings.HasPrefix(s, `"`)
	if quoted {
		s = s[1:]
	}
	m := heredocStartRe.FindStringSubmatch(s)
	if m == nil {
		return "", 0, heredocNone
	}
	// With an unquoted delimiter the shell expands $, backticks and
	// backslashes in the body, which the hook cannot do.
	dash, delim, expands := m[1] == "-", m[2]+m[3]+m[4], m[4] != ""
	s = s[len(m[0]):]
	var body []string
	for {
		line, next, found := strings.Cut(s, "\n")
		if dash {
			line = strings.TrimLeft(line, "\t")
		}
		if line == delim {
			// The closing paren follows the delimiter's line, after spaces.
			after := strings.TrimLeft(next, " \t\n")
			if !found || !strings.HasPrefix(after, ")") {
				return "", 0, heredocUnreadable
			}
			after = after[1:]
			if quoted {
				if !strings.HasPrefix(after, `"`) {
					return "", 0, heredocUnreadable
				}
				after = after[1:]
			}
			// Text joined to the value becomes part of the same argument.
			if after != "" && !strings.ContainsRune(" \t\n;&|()<>", rune(after[0])) {
				return "", 0, heredocUnreadable
			}
			return strings.Join(body, "\n"), len(rest) - len(after), heredocRead
		}
		if !found {
			return "", 0, heredocUnreadable
		}
		if expands && strings.ContainsAny(line, "$`\\") {
			return "", 0, heredocUnreadable
		}
		body = append(body, line)
		s = next
	}
}
