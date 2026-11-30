package boundary

import (
	"regexp"
	"strings"
)

var (
	// restMergeRe matches the REST merge endpoint in an argument of gh api.
	restMergeRe = regexp.MustCompile(`(?i)pulls/[^/\s]+/merge\b`)
	// graphQLMergeRe matches the GraphQL mutations that merge or queue a merge.
	graphQLMergeRe = regexp.MustCompile(`(?i)mergepullrequest|enablepullrequestautomerge|enqueuepullrequest`)
)

// RunsGHMerge reports whether cmd merges a pull request through gh, in any
// spelling SimpleCommands finds: `gh pr merge` with quoted or escaped words or
// with -R/--repo before `merge` (gh -R o/r pr merge), and `gh api` with a merge
// endpoint or mutation. A gh found anywhere in a command counts, so it also
// matches gh behind a prefix SimpleCommands keeps (sudo -u me gh ...) and gh
// only mentioned as an argument (echo gh pr merge). A program named through a
// variable or a substitution ($GH, $(which gh)) may be gh, so it counts too.
//
// It does not see a merge through a gh alias, a script, a GraphQL query read
// from a file, or another HTTP client.
func RunsGHMerge(cmd string) bool {
	return MergesIn(SimpleCommands(cmd))
}

// MergesIn is RunsGHMerge for a line already read (Read).
func MergesIn(list [][]string) bool {
	for _, words := range list {
		var g *ghSuffixes
		for i, w := range words {
			if ProgramName(w) != "gh" && !maybeAnyProgram(w) {
				continue
			}
			if g == nil {
				g = newGHSuffixes(words)
			}
			if g.merges(i + 1) {
				return true
			}
		}
	}
	return false
}

// maybeAnyProgram reports whether the shell decides what word w runs.
func maybeAnyProgram(w string) bool {
	return strings.HasPrefix(w, "$") || strings.Contains(w, "$(…)") || strings.Contains(w, "`…`")
}

// ghSuffixes answers whether gh merges a pull request with any suffix of
// one list of words as its arguments, after one pass over them, so that a command with many words that may be gh is
// still read in linear time.
type ghSuffixes struct {
	words []string
	// next[j] is the first positional word at or after j, skipping options
	// and the value of -R/--repo.
	next []int
	// method[j] and methodSet[j] are the method the words from j set last
	// (-X, --method), read from j on as gh api reads them.
	method    []string
	methodSet []bool
	// fields[j]: the words from j send a field or body.
	fields []bool
	// graphQL[j] and rest[j]: a word from j names a merge mutation or the
	// REST merge endpoint.
	graphQL, rest []bool
}

func newGHSuffixes(words []string) *ghSuffixes {
	n := len(words)
	g := &ghSuffixes{words: words, next: make([]int, n+2), method: make([]string, n+2), methodSet: make([]bool, n+2),
		fields: make([]bool, n+2), graphQL: make([]bool, n+2), rest: make([]bool, n+2)}
	g.next[n], g.next[n+1] = n, n
	for j := n - 1; j >= 0; j-- {
		a := words[j]
		switch {
		case a == "-R" || a == "--repo":
			g.next[j] = g.next[j+2]
		case strings.HasPrefix(a, "-"):
			g.next[j] = g.next[j+1]
		default:
			g.next[j] = j
		}
		// A method option consumes its value.
		after, m, set := j+1, "", false
		switch {
		case (a == "-X" || a == "--method") && j+1 < n:
			after, m, set = j+2, strings.ToUpper(words[j+1]), true
		case strings.HasPrefix(a, "--method="):
			m, set = strings.ToUpper(strings.TrimPrefix(a, "--method=")), true
		case strings.HasPrefix(a, "-X") && len(a) > 2:
			m, set = strings.ToUpper(a[2:]), true
		}
		if g.methodSet[after] {
			g.method[j], g.methodSet[j] = g.method[after], true
		} else {
			g.method[j], g.methodSet[j] = m, set
		}
		g.fields[j] = fieldFlag(a) || g.fields[after]
		g.graphQL[j] = graphQLMergeRe.MatchString(a) || g.graphQL[j+1]
		g.rest[j] = restMergeRe.MatchString(a) || g.rest[j+1]
	}
	return g
}

// merges reports whether gh with the words from i as its arguments merges
// a pull request.
func (g *ghSuffixes) merges(i int) bool {
	n := len(g.words)
	if i > n {
		return false
	}
	p0 := g.next[i]
	if p0 >= n {
		return false
	}
	if p1 := g.next[p0+1]; p1 < n && g.words[p0] == "pr" && g.words[p1] == "merge" {
		return true
	}
	if g.words[p0] != "api" {
		return false
	}
	// A GET of the merge endpoint only asks whether the PR is merged.
	m := g.method[i]
	write := (m != "" && m != "GET" && m != "HEAD") || (m == "" && g.fields[i])
	return g.graphQL[i] || (write && g.rest[i])
}

func fieldFlag(a string) bool {
	return a == "-f" || a == "-F" || a == "--field" || a == "--raw-field" || a == "--input" ||
		strings.HasPrefix(a, "--field=") || strings.HasPrefix(a, "--raw-field=") || strings.HasPrefix(a, "--input=")
}

// Words returns the words of a command line that is one simple command, with
// quotes and escapes removed as the shell removes them. ok is false when the
// line holds an operator, a redirection, a substitution or a second line.
func Words(cmd string) (words []string, ok bool) {
	lx := lex(cmd)
	if len(lx.subs) > 0 {
		return nil, false
	}
	for _, t := range lx.tokens {
		if t.op != "" {
			return nil, false
		}
		words = append(words, t.word)
	}
	return words, true
}
