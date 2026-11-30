package hooks

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"
)

// P5.7: a valid message passed with -m as a heredoc, in the forms agents
// write, passes the pre-bash commit-message check; an invalid one is still
// blocked.
func TestPreBashHeredocMessage(t *testing.T) {
	t.Chdir(t.TempDir())
	valid := "feat(PLAT-1): add the quota api\n\nThe body explains why.\nIt has \"quotes\" and 'more'."
	invalid := "updated stuff"
	forms := map[string]func(msg string) string{
		"double-quoted, quoted EOF": func(m string) string { return "git commit -m \"$(cat <<'EOF'\n" + m + "\n$HOME\nEOF\n)\"" },
		"double-quoted, \"EOF\"":    func(m string) string { return "git commit -m \"$(cat <<\"EOF\"\n" + m + "\n`id`\nEOF\n)\"" },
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

// Heredoc values the hook cannot read exactly are refused, as they were
// before heredocs were read: text joined after the value, and an unquoted
// delimiter whose body the shell would expand.
func TestPreBashUnreadableHeredoc(t *testing.T) {
	t.Chdir(t.TempDir())
	for name, cmd := range map[string]string{
		"joined after quote":     "git commit -m \"$(cat <<'EOF'\nfix(PLAT-1): add the quota api\nEOF\n)\"\"$(echo more)\"",
		"joined after paren":     "git commit -m $(cat <<'EOF'\nfix(PLAT-1): add the quota api\nEOF\n)$(echo more)",
		"bare EOF, $":            "git commit -m \"$(cat <<EOF\nfix(PLAT-1): add the quota api $HOME\nEOF\n)\"",
		"bare EOF, $ unquoted":   "git commit -m $(cat <<EOF\nfix(PLAT-1): add the quota api\n\n$(rm x)\nEOF\n)",
		"bare EOF, backtick":     "git commit -m \"$(cat <<EOF\nfix(PLAT-1): add the quota api `id`\nEOF\n)\"",
		"bare EOF, backslash":    "git commit -m \"$(cat <<EOF\nfix(PLAT-1): add the quota api \\$x\nEOF\n)\"",
		"never closed, unquoted": "git commit -m $(cat <<'EOF'\nfix(PLAT-1): add the quota api\n",
		"later valid -m":         "git commit -m $(cat <<EOF\n$X\nEOF\n) -m 'fix(PLAT-1): add the quota api'",
	} {
		in, _ := json.Marshal(map[string]any{"tool_input": map[string]string{"command": cmd}})
		var ee *ExitError
		if !errors.As(PreBash(context.Background(), bytes.NewReader(in), &bytes.Buffer{}, false), &ee) || ee.Code != 2 {
			t.Errorf("%s: not refused", name)
		}
	}
	// Separators after the value still end it.
	for _, cmd := range []string{
		"git commit -m \"$(cat <<'EOF'\nfix(PLAT-1): add the quota api\nEOF\n)\" && true",
		"git commit -m \"$(cat <<'EOF'\nfix(PLAT-1): add the quota api\nEOF\n)\";true",
		"(git commit -m $(cat <<'EOF'\nfix(PLAT-1): add the quota api\nEOF\n))",
		"git commit -m \"$(cat <<'EOF'\nfix(PLAT-1): add the quota api\nEOF\n)\">/dev/null",
	} {
		if got := commitMessages(cmd); len(got) != 1 || got[0] != "fix(PLAT-1): add the quota api" {
			t.Errorf("%q: %q, want [fix(PLAT-1): add the quota api]", cmd, got)
		}
	}
}

// The scan is linear: a hostile line with many unclosed heredocs, or many
// heredocs closed only at its end, is read quickly.
func TestCommitMessagesLinear(t *testing.T) {
	const size = 1 << 20
	fill := func(unit, tail string) string { return "git commit " + strings.Repeat(unit, size/len(unit)) + tail }
	for name, cmd := range map[string]string{
		"unclosed bare":     fill("-m $(cat <<EOF\n", ""),
		"unclosed quoted":   fill("-m \"$(cat <<'EOF'\n", ""),
		"closed at the end": fill("-m \"$(cat <<EOF\n", "EOF\n)\""),
		"dollar at the end": fill("-m $(cat <<EOF\n", "$x\nEOF\n)"),
		"many valid":        fill("-m \"$(cat <<'EOF'\nfix(PLAT-1): add the quota api\nEOF\n)\" ", ""),
		"unclosed quotes":   fill("-m '-m \"", ""),
	} {
		start := time.Now()
		commitMessages(cmd)
		if d := time.Since(start); d > time.Second*raceSlowdown {
			t.Errorf("%s: took %v", name, d)
		}
	}
}

func TestCommitMessages(t *testing.T) {
	for cmd, want := range map[string][]string{
		"git commit -m \"$(cat <<'MSG'\nfix: a (b) \"c\"\n\nuse -m here\nMSG\n)\" -m 'second'": {"fix: a (b) \"c\"\n\nuse -m here", "second"},
		"git commit -m \"$(cat <<-EOF\n\tfix: tabbed\n\tEOF\n)\"":                              {"fix: tabbed"},
		"git commit -m \"$(cat <<'EOF'\nfix: never closed\n":                                   {"\"$(cat <<'EOF'"},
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
