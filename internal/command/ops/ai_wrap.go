package ops

import (
	"bufio"
	"io"
	"strings"
	"unicode/utf8"

	"golang.org/x/term"
)

// agentflow wraps what it prints of a permission request itself, before the
// terminal would, and starts every row it adds with a mark that none of its own
// lines starts with. So a row's first characters say whether it begins one of
// agentflow's lines or continues the line above.

const (
	rowMore = "  more+ " // more of the line above
	rowOld  = "  old+ "  // more of an "old| " line of a change
	rowNew  = "  new+ "  // more of a "new| " line of a change

	// rowsLegend says what the marks mean once a line was wrapped.
	rowsLegend = `  (rows starting "more+ ", "old+ " or "new+ " continue the line above)`

	// minColumns is the narrowest terminal a request is allowed on. No
	// hidden-character mark is split on one that wide.
	minColumns = 20
	// minWrapColumns is the narrowest width agentflow wraps for, where a
	// continuation row still holds a wide character. A narrower terminal
	// wraps the rows again itself.
	minWrapColumns = len(rowMore) + 3
	// defaultColumns is the width used where no terminal says one.
	defaultColumns = 80
)

// TerminalColumns is the width of the first of fds that is a terminal and
// says its width. A variable so tests can stand in for a terminal.
var TerminalColumns = func(fds ...uintptr) (int, bool) {
	for _, fd := range fds {
		if n, _, err := term.GetSize(int(fd)); err == nil && n > 0 {
			return n, true
		}
	}
	return 0, false
}

// either is what first says of a screen, else what second does.
func either(first, second func() (int, bool)) (int, bool) {
	if n, ok := first(); ok {
		return n, true
	}
	return second()
}

// screenWidth is the width to wrap for, given what columns says of a screen.
func screenWidth(columns func() (int, bool)) int {
	if n, ok := columns(); ok {
		return n
	}
	return defaultColumns
}

// lookAt is how to print a request that is about to be answered. width is the
// width to wrap for: that of the terminal it prints to, else of the one the
// answer is typed at, else defaultColumns. allow is that width where the
// request may be allowed, and 0 where it may not: it may only when it prints to
// a terminal at least minColumns wide that is also the one typed at.
func lookAt(output, input func() (int, bool), same func() bool) (width, allow int) {
	n, ok := output()
	if !ok {
		return screenWidth(input), 0
	}
	if n >= minColumns && same() {
		return n, n
	}
	return n, 0
}

// writeWrapped writes text to w, breaking every line of it that a terminal
// columns wide would wrap: a row holds at most columns-1 columns, and every row
// it adds starts with a mark. A broken row does not end in a space, which
// could not be seen: the row breaks before its spaces, and only a row of
// spaces and nothing else ends in one. Nothing is dropped, changed or
// reordered: taking out each newline and mark it added gives text back. It
// writes as it goes, so a very long value is not copied, and returns the number
// of rows it added.
func writeWrapped(w io.StringWriter, text string, columns int) int {
	limit := max(columns, minWrapColumns) - 1
	added := 0
	put := func(s string) { _, _ = w.WriteString(s) } // as printing does
	for {
		line, rest, more := strings.Cut(text, "\n")
		mark := rowMore
		switch {
		case strings.HasPrefix(line, "  old| "):
			mark = rowOld
		case strings.HasPrefix(line, "  new| "):
			mark = rowNew
		}
		used, start := 0, 0
		for i := 0; i < len(line); {
			n, width := rowPiece(line[i:])
			// A hidden-character mark too long for a continuation row is
			// split. That happens only under minColumns.
			if width > limit-len(mark) && hiddenMarkLen(line[i:]) > 0 {
				n, width = 1, 1
			}
			if used+width > limit && i > start {
				at := start + len(strings.TrimRight(line[start:i], " "))
				if at == start {
					at = i
				}
				put(line[start:at])
				put("\n")
				put(mark)
				// What moved down is read again: it takes room there.
				used, start, i = len(mark), at, at
				added++
				continue
			}
			used += width
			i += n
		}
		put(line[start:])
		if !more {
			return added
		}
		put("\n")
		text = rest
	}
}

// wraps reports whether writeWrapped would add a row to text.
func wraps(text string, columns int) bool {
	limit := max(columns, minWrapColumns) - 1
	used := 0
	for i := 0; i < len(text); {
		if text[i] == '\n' {
			used, i = 0, i+1
			continue
		}
		n, width := rowPiece(text[i:])
		if used += width; used > limit {
			return true
		}
		i += n
	}
	return false
}

// rowPiece is the next piece of s that stays on one row: its length in bytes
// and the most columns a terminal gives it. A <U+XXXX> or <0xNN> mark is one
// piece. Every other character outside printable ASCII counts as two columns,
// the most a terminal uses, so a row can only break early, never late.
func rowPiece(s string) (int, int) {
	if n := hiddenMarkLen(s); n > 0 {
		return n, n
	}
	r, n := utf8.DecodeRuneInString(s)
	switch {
	case r == '\t':
		return n, 8
	case r >= ' ' && r <= '~':
		return n, 1
	}
	return n, 2
}

// hiddenMarkLen is the length of the mark aisession.Visible writes that s
// starts with, <U+XXXX> (4 to 6 hex digits) or <0xNN>, or 0. The bound keeps
// text that only starts like a mark from making a long row.
func hiddenMarkLen(s string) int {
	var least, most int
	switch {
	case strings.HasPrefix(s, "<U+"):
		least, most = 4, 6
	case strings.HasPrefix(s, "<0x"):
		least, most = 2, 2
	default:
		return 0
	}
	const head = len("<U+")
	for i := head; i < len(s) && i <= head+most; i++ {
		switch c := s[i]; {
		case c == '>' && i-head >= least:
			return i + 1
		case c >= '0' && c <= '9', c >= 'A' && c <= 'F':
		default:
			return 0
		}
	}
	return 0
}

// printRows prints one line, wrapped for a terminal columns wide, and returns
// the number of rows it printed.
func printRows(w io.Writer, line string, columns int) int {
	b := bufio.NewWriter(w)
	added := writeWrapped(b, line, columns)
	_ = b.WriteByte('\n')
	_ = b.Flush()
	return 1 + added
}
