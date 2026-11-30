package cli

import (
	"os"
	"path"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// Every command the usage text lists and every MCP tool is named in README.md
// or in a document README.md links to (ADR event-driven-platform, "Phase 11",
// lane 11.3). The usage text and the tool list are read from their golden
// files, which other tests keep current.

var (
	usageWord  = regexp.MustCompile(`^[a-z][a-z_|-]*$`)
	toolName   = regexp.MustCompile(`"name": "(agentflow_[a-z0-9_]+)"`)
	readmeLink = regexp.MustCompile(`\]\(([^)#:\s]+\.md)(?:#[^)\s]*)?\)`)
	fencedCode = regexp.MustCompile("(?ms)^[ \t]*(?:```|~~~)[^\n]*\n(.*?)^[ \t]*(?:```|~~~)")
	inlineCode = regexp.MustCompile("`([^`]+)`")
	spaces     = regexp.MustCompile(`\s+`)
)

// usageCommands are the commands of a usage text: the words a line indented by
// two spaces starts with, before its first flag, placeholder or description.
// "done|undo" is two commands.
func usageCommands(usage string) []string {
	var out []string
	for _, line := range strings.Split(usage, "\n") {
		if !strings.HasPrefix(line, "  ") || strings.HasPrefix(line, "   ") {
			continue
		}
		// A description starts after two spaces or more.
		call, _, _ := strings.Cut(strings.TrimSpace(line), "  ")
		commands := []string{""}
		for _, word := range strings.Fields(call) {
			if !usageWord.MatchString(word) {
				break
			}
			var next []string
			for _, command := range commands {
				for _, choice := range strings.Split(word, "|") {
					next = append(next, strings.TrimSpace(command+" "+choice))
				}
			}
			commands = next
		}
		for _, command := range commands {
			if command != "" && !slices.Contains(out, command) {
				out = append(out, command)
			}
		}
	}
	return out
}

// codeOf is the code of a Markdown document: its fenced blocks and code spans,
// one per line. A command counts only when it is written as one.
func codeOf(markdown string) string {
	var out []string
	for _, block := range fencedCode.FindAllStringSubmatch(markdown, -1) {
		out = append(out, block[1])
	}
	for _, span := range inlineCode.FindAllStringSubmatch(fencedCode.ReplaceAllString(markdown, ""), -1) {
		out = append(out, spaces.ReplaceAllString(span[1], " "))
	}
	return strings.Join(out, "\n")
}

// namesCommand reports whether code runs "agentflow <command>".
func namesCommand(code, command string) bool {
	words := strings.Join(strings.Fields(regexp.QuoteMeta(command)), `[ \t]+`)
	return regexp.MustCompile(`\bagentflow[ \t]+` + words + `(?:$|[^\w-])`).MatchString(code)
}

func TestReadmeNamesEveryCommand(t *testing.T) {
	read := func(name string) string {
		data, err := os.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		return string(data)
	}
	readme := read("../../README.md")
	pages := []string{readme}
	for _, link := range readmeLink.FindAllStringSubmatch(readme, -1) {
		pages = append(pages, read(path.Join("../..", link[1])))
	}
	if len(pages) < 10 {
		t.Fatalf("README.md links to %d documents: the link pattern is broken", len(pages)-1)
	}
	var code strings.Builder
	for _, page := range pages {
		code.WriteString(codeOf(page) + "\n")
	}
	text := strings.Join(pages, "\n")

	commands := usageCommands(read("testdata/golden/usage.txt"))
	tools := toolName.FindAllStringSubmatch(read("../mcpserver/testdata/golden/tools.json"), -1)
	if len(commands) < 80 || len(tools) < 60 {
		t.Fatalf("read %d commands and %d tools: the patterns are broken", len(commands), len(tools))
	}
	if namesCommand(code.String(), "ai no-such-command") || namesCommand("agentflow ai statuses", "ai status") {
		t.Fatal("a command that is not written would be counted")
	}
	for _, command := range commands {
		if !namesCommand(code.String(), command) {
			t.Errorf("no `agentflow %s` in README.md or a document it links to", command)
		}
	}
	for _, tool := range tools {
		if !regexp.MustCompile(`\b` + tool[1] + `\b`).MatchString(text) {
			t.Errorf("%s is not named in README.md or a document it links to", tool[1])
		}
	}
}
