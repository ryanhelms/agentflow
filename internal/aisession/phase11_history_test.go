package aisession

import (
	"fmt"
	"math/rand"
	"strings"
	"testing"
)

// Phase 11 B.5: a PEM private key split over two, three and ten stored
// chunks, each redacted alone as the host stores it, never shows in a
// history search: not by its own characters, not in another match's
// snippet.
func TestPhase11HistoryHidesASplitKey(t *testing.T) {
	rng := rand.New(rand.NewSource(11))
	const b64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
	var body []string
	for range 20 {
		var line strings.Builder
		for range 64 {
			line.WriteByte(b64[rng.Intn(len(b64))])
		}
		body = append(body, line.String())
	}
	body = append(body, "Zm9vYmFy==")
	for _, form := range []struct{ name, pre, post, nl string }{
		{"plain", "", "", "\n"},
		{"indented", "    ", "", "\n"},
		{"tab indented", "\t", "", "\n"},
		{"trailing spaces", "", "   ", "\n"},
		{"JSON-escaped newlines", "", "", `\n`},
		{"CRLF", "", "", "\r\n"},
		{"JSON-escaped CRLF", "", "", `\r\n`},
	} {
		lines := make([]string, len(body))
		for i, l := range body {
			lines[i] = form.pre + l + form.post
		}
		key := "-----BEGIN RSA " + "PRIVATE KEY-----" + form.nl + strings.Join(lines, form.nl) + form.nl + "-----END RSA " + "PRIVATE KEY-----"
		text := "Here is the key:\n" + key + "\nand then a needle after it."
		testSplitKey(t, form.name, body, text, strings.TrimSuffix(key, form.nl+"-----END RSA "+"PRIVATE KEY-----"))
	}
}

func testSplitKey(t *testing.T, form string, body []string, text, noEnd string) {
	for _, n := range []int{2, 3, 10} {
		for _, withEnd := range []bool{true, false} {
			t.Run(fmt.Sprintf("%s, %d chunks, end line %v", form, n, withEnd), func(t *testing.T) {
				// Each case has its own store and changes no package
				// variable. The parent is not parallel, so every case ends
				// before a test that changes historyMax* or historyNow runs.
				t.Parallel()
				full := text
				if !withEnd {
					full = "Here is the key:\n" + noEnd
				}
				r := newHistoryRig(t)
				var items []Item
				size := len(full)/n + 1
				for i := 0; i < len(full); i += size {
					items = append(items, msg(Sanitize(full[i:min(i+size, len(full))], 0)))
				}
				if len(items) != n {
					t.Fatalf("%d chunks", len(items))
				}
				r.add(r.here, Session{}, "p", items...)
				var shown []string
				for _, q := range []string{"BEGIN", "PRIVATE", "END", "needle", "key"} {
					_, matches := r.search(Query{Text: q})
					for _, m := range matches {
						shown = append(shown, m.Snippet)
					}
				}
				for _, line := range body {
					for i := 0; i+8 <= len(line); i += 4 {
						part := line[i : i+8]
						if _, found := r.search(Query{Text: part}); len(found) != 0 {
							t.Fatalf("found by its own characters %q: %+v", part, found)
						}
						for _, s := range shown {
							if strings.Contains(s, part) {
								t.Fatalf("a snippet shows key text %q: %q", part, s)
							}
						}
					}
				}
				if withEnd {
					_, matches := r.search(Query{Text: "needle"})
					if len(matches) != 1 {
						t.Fatalf("the text after the key is not found: %+v", matches)
					}
				}
			})
		}
	}
}
