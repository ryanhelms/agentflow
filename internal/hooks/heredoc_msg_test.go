package hooks

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

// P5.7: a valid message passed with -m as a heredoc, in the forms agents
// write, passes the pre-bash commit-message check; an invalid one is still
// blocked.
func TestPreBashHeredocMessage(t *testing.T) {
	t.Chdir(t.TempDir())
	valid := "feat(PLAT-1): add the quota api\n\nThe body explains why.\nIt has \"quotes\" and $HOME."
	invalid := "updated stuff"
	forms := map[string]func(msg string) string{
		"double-quoted, quoted EOF": func(m string) string { return "git commit -m \"$(cat <<'EOF'\n" + m + "\nEOF\n)\"" },
		"double-quoted, bare EOF":   func(m string) string { return "git commit -m \"$(cat <<EOF\n" + m + "\nEOF\n)\"" },
		"unquoted":                  func(m string) string { return "git commit -m $(cat <<'EOF'\n" + m + "\nEOF\n)" },
		"--message=":                func(m string) string { return "git commit --message=\"$(cat <<'EOF'\n" + m + "\nEOF\n)\"" },
		"after add &&":              func(m string) string { return "git add -A && git commit -q -m \"$(cat <<'EOF'\n" + m + "\nEOF\n)\"" },
		"indented closing paren":    func(m string) string { return "git commit -m \"$(cat <<'EOF'\n" + m + "\nEOF\n   )\"" },
	}
	for name, form := range forms {
		for msg, want := range map[string]int{valid: 0, invalid: 2} {
			in, _ := json.Marshal(map[string]any{"tool_input": map[string]string{"command": form(msg)}})
			var errBuf bytes.Buffer
			got := 0
			var ee *ExitError
			if errors.As(PreBash(context.Background(), bytes.NewReader(in), &errBuf, false), &ee) {
				got = ee.Code
			}
			if got != want {
				t.Errorf("%s, %q: exit %d, want %d (%s)", name, strings.SplitN(msg, "\n", 2)[0], got, want, errBuf.String())
			}
		}
	}
}

func TestCommitMessages(t *testing.T) {
	for cmd, want := range map[string][]string{
		"git commit -m \"$(cat <<'MSG'\nfix: a (b) \"c\"\n\nuse -m here\nMSG\n)\" -m 'second'": {"fix: a (b) \"c\"\n\nuse -m here", "second"},
		"git commit -m \"$(cat <<-EOF\n\tfix: tabbed\n\tEOF\n)\"":                              {"fix: tabbed"},
		"git commit -m \"$(cat <<'EOF'\nfix: never closed\n":                                   nil,
		// No closing paren: read as the quoted literal, which then fails the check.
		"git commit -m \"$(cat <<'EOF'\nfix: x\nEOF\n\"": {"$(cat <<'EOF'\nfix: x\nEOF\n"},
		"git commit -m \"fix: plain\"":                   {"fix: plain"},
		"git commit --message='fix: single'":             {"fix: single"},
	} {
		if got := commitMessages(cmd); strings.Join(got, "|") != strings.Join(want, "|") || len(got) != len(want) {
			t.Errorf("%q: %q, want %q", cmd, got, want)
		}
	}
}
