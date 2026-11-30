package boundary

import (
	"slices"
	"strings"
)

// SimpleCommands returns the words of every simple command that cmd runs: of
// the line itself, of its command substitutions, and of the command lines it
// hands to a shell (sh -c, cmd /c, powershell -Command), to eval, to script or
// to expect. Assignments, shell keywords and prefixes such as env, sudo and
// nohup are removed, so words[0] is the program. Words that are only arguments
// of another program, quoted or not, are never a command of their own. A
// command run through xargs ends with InputArgs, for the arguments xargs adds.
//
// It only reads the line. A program named through a variable, a command line
// read from a pipe or a file, or one built while it runs is not seen. Nor is a
// command behind a prefix option that takes a separate value and is not in
// wrappers, or behind a shell option before -c (bash -o pipefail -c).
func SimpleCommands(cmd string) [][]string {
	var out [][]string
	collect(cmd, 0, &out)
	return out
}

// InputArgs stands for the arguments a command takes from its input (xargs).
const InputArgs = "…"

// ProgramName is the name a program is invoked by: the last element of path,
// with either kind of separator, in lower case and without a Windows
// extension or zsh's leading = (=gh runs the gh on PATH).
func ProgramName(path string) string {
	path = strings.TrimPrefix(path, "=")
	name := strings.ToLower(path[strings.LastIndexAny(path, `/\`)+1:])
	for _, ext := range []string{".exe", ".cmd", ".bat", ".ps1"} {
		name = strings.TrimSuffix(name, ext)
	}
	return name
}

func collect(cmd string, depth int, out *[][]string) {
	if depth > maxDepth {
		return
	}
	lx := lex(cmd)
	for _, sub := range lx.subs {
		collect(sub, depth+1, out)
	}
	var words []string
	skipNext := false
	for _, t := range lx.tokens {
		switch {
		case t.op == "redir":
			skipNext = true
		case t.op != "":
			addCommand(words, depth, out)
			words = nil
		case skipNext:
			skipNext = false
		default:
			words = append(words, t.word)
		}
	}
	addCommand(words, depth, out)
}

// addCommand records one simple command and the commands it runs in turn.
func addCommand(words []string, depth int, out *[][]string) {
	if depth > maxDepth {
		return
	}
	// The reading before phase 11 dropped every option word of a prefix:
	// where it sees another program, that one is a command too.
	if legacy := legacyStrip(words, map[string]string{}); len(legacy) > 0 {
		if u := unwrap(words); !slices.Equal(legacy, u.words) {
			addOne(legacy, depth, out)
		}
	}
	addOne(words, depth, out)
}

// addOne records one simple command, read with unwrap, and the commands it
// runs in turn.
func addOne(words []string, depth int, out *[][]string) {
	u := unwrap(words)
	words = u.words
	if len(words) == 0 || u.tooSplit {
		return
	}
	if u.xargs {
		words = append(slices.Clone(words), InputArgs)
	}
	*out = append(*out, words)
	args := words[1:]
	line := func(s string) { collect(s, depth+1, out) }
	// Windows command lines use backslashes, which are escapes to the lexer.
	windows := func(a []string) { line(strings.ReplaceAll(strings.Join(a, " "), `\`, "/")) }
	run := func(w []string) { addCommand(w, depth+1, out) }
	switch ProgramName(words[0]) {
	case "sh", "bash", "zsh", "dash", "ksh", "fish":
		commands, script := shellArgs(ProgramName(words[0]), args)
		for _, c := range commands {
			line(c)
		}
		if len(commands) == 0 && len(script) > 0 {
			run(script) // sh path/to/program args
		}
	case "eval":
		line(strings.Join(args, " "))
	case "script":
		scriptCommands(args, line, run)
	case "expect":
		for i, a := range args {
			if a == "-c" && i+1 < len(args) {
				line(args[i+1])
			}
		}
	case "spawn": // inside an expect script
		run(args)
	case "cmd":
		for i, a := range args {
			if strings.EqualFold(a, "/c") || strings.EqualFold(a, "/k") {
				windows(args[i+1:])
				return
			}
		}
	case "powershell", "pwsh":
		for i, a := range args {
			switch strings.ToLower(a) {
			case "-c", "-command", "-f", "-file":
				windows(args[i+1:])
				return
			}
		}
	}
}

// scriptCommands finds the command that script(1) runs, in both forms:
// util-linux takes it as -c COMMAND, and BSD and macOS as the words after the
// transcript file.
func scriptCommands(args []string, line func(string), run func([]string)) {
	for i, a := range args {
		switch {
		case strings.HasPrefix(a, "--command="):
			line(strings.TrimPrefix(a, "--command="))
		case (a == "--command" || commandFlag(a)) && i+1 < len(args):
			line(args[i+1])
		}
	}
	for i := 0; i < len(args); i++ {
		switch {
		case args[i] == "-F" || args[i] == "-t": // BSD options with a value
			i++
		case args[i] == "--" || strings.HasPrefix(args[i], "-"):
		default:
			run(args[i+1:])
			return
		}
	}
}

// commandFlag reports whether a is a cluster of short options with c in
// it: -c, -lc, -ce.
func commandFlag(a string) bool {
	return len(a) > 1 && a[0] == '-' && a[1] != '-' && strings.Contains(a, "c")
}

// shellArgs reads a shell's arguments up to its first operand. With -c (in
// any cluster) or fish's --command, the command string is the first operand
// after the options and an optional -- (bash -c -e 'cmd' runs 'cmd').
// fish's -C/--init-command string runs too. Without them, the operands are
// a script file and its arguments.
func shellArgs(shell string, args []string) (commands, script []string) {
	command := false
	for i := 0; i < len(args); i++ {
		a := args[i]
		value := func() string {
			if i+1 < len(args) {
				i++
				return args[i]
			}
			return ""
		}
		switch {
		case a == "--" || a == "-":
			i++
		case strings.HasPrefix(a, "--command="):
			return append(commands, strings.TrimPrefix(a, "--command=")), nil
		case strings.HasPrefix(a, "--init-command="):
			commands = append(commands, strings.TrimPrefix(a, "--init-command="))
			continue
		case a == "--command":
			if v := value(); v != "" {
				return append(commands, v), nil
			}
			return commands, nil
		case a == "--init-command" || (a == "-C" && shell == "fish"):
			if v := value(); v != "" {
				commands = append(commands, v)
			}
			continue
		case a == "-o" || a == "+o" || a == "-O" || a == "+O" || a == "--rcfile" || a == "--init-file":
			value()
			continue
		case strings.HasPrefix(a, "-") || strings.HasPrefix(a, "+"):
			command = command || commandFlag(a)
			continue
		}
		// The first operand.
		if i >= len(args) {
			return commands, nil
		}
		if command {
			return append(commands, args[i]), nil
		}
		return commands, args[i:]
	}
	return commands, nil
}

var shellKeywords = map[string]bool{"if": true, "then": true, "else": true, "elif": true, "do": true, "while": true, "until": true, "!": true, "{": true}
