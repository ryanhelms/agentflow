package ai

import (
	"fmt"
	"strings"
	"testing"
)

type capsOf map[PartKind]int

func (c capsOf) PartCap(p Part) (int, int) { return c[p.Kind], 0 }

// A log cut to its cap keeps its end, where the failure is, from the start
// of a line; other parts keep their start.
func TestFilterKeepsALogsTail(t *testing.T) {
	var log strings.Builder
	for i := range 5000 {
		fmt.Fprintf(&log, "step %d\n", i)
	}
	log.WriteString("FAIL TestQuota\n")
	parts, err := Filter([]Part{
		{Kind: PartLog, Label: "log", Source: "github", Text: log.String()},
		{Kind: PartChecks, Label: "check", Source: "github", Text: log.String()},
	}, FilterOptions{Root: "/nowhere", Caps: capsOf{PartLog: 1024, PartChecks: 1024}})
	if err != nil {
		t.Fatal(err)
	}
	l, c := parts[0], parts[1]
	if !l.Cut || len(l.Text) > 1024 || !strings.HasSuffix(l.Text, "FAIL TestQuota\n") || !strings.HasPrefix(l.Text, "[cut: ") {
		t.Fatalf("log = %d %q", len(l.Text), l.Text[:min(80, len(l.Text))])
	}
	if _, rest, _ := strings.Cut(l.Text, "\n"); !strings.HasPrefix(rest, "step ") {
		t.Fatalf("the log's first kept line is partial: %q", rest[:20])
	}
	if !c.Cut || !strings.HasPrefix(c.Text, "step 0\n") {
		t.Fatalf("check = %q", c.Text[:20])
	}
}

// Past MaxData the diff is cut before checks and logs.
func TestFilterCutsTheDiffFirst(t *testing.T) {
	diff := "diff --git a/a.go b/a.go\n--- a/a.go\n+++ b/a.go\n@@ -1 +1 @@\n" + strings.Repeat("+x\n", 40<<10)
	check := strings.Repeat("c", 30<<10)
	log := strings.Repeat("l\n", 16<<10)
	parts, err := Filter([]Part{
		{Kind: PartChecks, Label: "check 1", Source: "github", Text: check},
		{Kind: PartChecks, Label: "check 2", Source: "github", Text: check},
		{Kind: PartLog, Label: "log", Source: "github", Text: log},
		{Kind: PartDiff, Label: "diff", Source: "git", Text: diff},
	}, FilterOptions{Root: "/nowhere"})
	if err != nil {
		t.Fatal(err)
	}
	total := 0
	for _, p := range parts {
		total += len(p.Text)
		if p.Kind != PartDiff && p.Cut {
			t.Errorf("%s was cut before the diff", p.Label)
		}
	}
	if total > MaxData || !parts[3].Cut {
		t.Fatalf("total %d, diff cut %v", total, parts[3].Cut)
	}
}

// A diff smaller than the overage is emptied and the cut goes on to the
// next largest part: the total never stays over MaxData.
func TestFilterStaysUnderMaxDataWithASmallDiff(t *testing.T) {
	diff := "diff --git a/a.go b/a.go\n--- a/a.go\n+++ b/a.go\n@@ -1 +1 @@\n" + strings.Repeat("+x\n", 700)
	var parts []Part
	for i := range 3 {
		parts = append(parts, Part{Kind: PartChecks, Label: fmt.Sprintf("check %d", i), Source: "github", Text: strings.Repeat("c", 40<<10)})
	}
	parts = append(parts, Part{Kind: PartLog, Label: "log", Source: "github", Text: strings.Repeat("l\n", 12<<10)})
	parts = append(parts, Part{Kind: PartDiff, Label: "diff", Source: "git", Text: diff})
	out, err := Filter(parts, FilterOptions{Root: "/nowhere"})
	if err != nil {
		t.Fatal(err)
	}
	total := 0
	for _, p := range out {
		total += len(p.Text)
	}
	if total > MaxData || !out[4].Cut {
		t.Fatalf("total %d (MaxData %d), diff cut %v", total, MaxData, out[4].Cut)
	}
}

// Many parts, each smaller than the overage and made only of line breaks,
// are cut to nothing kept: the total still ends within MaxData.
func TestFilterStaysUnderMaxDataWithManySmallParts(t *testing.T) {
	var parts []Part
	for i := range 200 {
		kind := PartChecks
		if i%2 == 1 {
			kind = PartFiles
		}
		parts = append(parts, Part{Kind: kind, Label: fmt.Sprintf("part %d", i), Source: "github", Text: strings.Repeat("\n", 1000)})
	}
	out, err := Filter(parts, FilterOptions{Root: "/nowhere"})
	if err != nil {
		t.Fatal(err)
	}
	total, cut := 0, 0
	for _, p := range out {
		total += len(p.Text)
		if p.Cut {
			cut++
		}
	}
	if total > MaxData || cut == 0 {
		t.Fatalf("total %d (MaxData %d), %d parts cut", total, MaxData, cut)
	}
}

// A part cut to keep nothing is the note alone, or empty when the note
// would be longer than the part.
func TestCutPartKeepsNothing(t *testing.T) {
	for _, kind := range []PartKind{PartChecks, PartLog, PartDiff} {
		if got := cutPart(kind, strings.Repeat("\n", 100), 0); got != "[cut: 100 bytes left out]\n" {
			t.Errorf("%s: %q", kind, got)
		}
		if got := cutPart(kind, "\n\n", 0); got != "" {
			t.Errorf("%s short: %q", kind, got)
		}
	}
	if got := cutText(strings.Repeat("\n", 100), 0); !strings.HasPrefix(got, "[cut: 100 bytes") {
		t.Errorf("cutText keep 0 = %q", got)
	}
}
