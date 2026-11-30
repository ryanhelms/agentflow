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
func commitMessages(cmd string) []string {
	var parts []string
	for pos := 0; pos < len(cmd); {
		loc := msgFlagRe.FindStringIndex(cmd[pos:])
		if loc == nil {
			break
		}
		pos += loc[1]
		rest := cmd[pos:]
		if body, n, ok := heredocArg(rest); ok {
			parts = append(parts, body)
			pos += n
			continue
		}
		if q := msgQuotedRe.FindString(rest); q != "" {
			parts = append(parts, unquote(q))
			pos += len(q)
		}
	}
	return parts
}

// heredocArg reads a `$(cat <<DELIM ... DELIM)` value at the start of rest,
// optionally inside double quotes. It returns the heredoc's text and the
// length of rest it used.
func heredocArg(rest string) (string, int, bool) {
	s := rest
	quoted := strings.HasPrefix(s, `"`)
	if quoted {
		s = s[1:]
	}
	m := heredocStartRe.FindStringSubmatch(s)
	if m == nil {
		return "", 0, false
	}
	dash, delim := m[1] == "-", m[2]+m[3]+m[4]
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
				return "", 0, false
			}
			after = after[1:]
			if quoted {
				if !strings.HasPrefix(after, `"`) {
					return "", 0, false
				}
				after = after[1:]
			}
			return strings.Join(body, "\n"), len(rest) - len(after), true
		}
		if !found {
			return "", 0, false
		}
		body = append(body, line)
		s = next
	}
}
