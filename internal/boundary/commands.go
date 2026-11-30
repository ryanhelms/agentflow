package boundary

import (
	"fmt"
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
	return Read(cmd).List
}

// Commands is a command line read once by Read.
type Commands struct {
	// List holds the words of every simple command read, as SimpleCommands
	// returns them.
	List [][]string
	// Unparsed says which limit the line goes past, or is "". Such a line is
	// read only in part, and a caller that decides what may run refuses it:
	// it is longer than MaxLine, nests shells or command substitutions too
	// deeply, or holds too many env -S lines or folder changes.
	Unparsed string
}

// Read reads cmd as SimpleCommands does, and also says whether it could
// read all of it. The work is linear in the length of cmd.
func Read(cmd string) Commands {
	if len(cmd) > MaxLine {
		return Commands{Unparsed: fmt.Sprintf("longer than %d bytes", MaxLine)}
	}
	r := &reader{}
	r.collect(cmd, level{})
	return Commands{List: r.out, Unparsed: r.unparsed}
}

// reader collects simple commands until the line goes past a limit.
type reader struct {
	out      [][]string
	unparsed string
}

func (r *reader) limit(why string) {
	if r.unparsed == "" {
		r.unparsed = why
	}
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

func (r *reader) collect(cmd string, d level) {
	if why := d.tooDeep(); why != "" {
		r.limit(why)
		return
	}
	lx := lex(cmd)
	for _, sub := range lx.subs {
		r.collect(sub, d.sub())
	}
	var words []string
	skipNext := false
	for _, t := range lx.tokens {
		if r.unparsed != "" {
			return
		}
		switch {
		case t.op == "redir":
			skipNext = true
		case t.op != "":
			r.addCommand(words, d)
			words = nil
		case skipNext:
			skipNext = false
		default:
			words = append(words, t.word)
		}
	}
	r.addCommand(words, d)
}

// addCommand records one simple command and the commands it runs in turn.
func (r *reader) addCommand(words []string, d level) {
	if why := d.tooDeep(); why != "" {
		r.limit(why)
		return
	}
	u := unwrap(words)
	if u.unparsed != "" {
		r.limit(u.unparsed)
		return
	}
	// The reading before phase 11 dropped every option word of a prefix:
	// where it sees another program, that one is a command too.
	if legacy := legacyStrip(words, map[string]string{}); len(legacy) > 0 && !slices.Equal(legacy, u.words) {
		r.addOne(unwrap(legacy), d)
	}
	r.addOne(u, d)
}

// addOne records one simple command, read with unwrap as u, and the
// commands it runs in turn.
func (r *reader) addOne(u unwrapped, d level) {
	if u.unparsed != "" {
		r.limit(u.unparsed)
		return
	}
	words := u.words
	if len(words) == 0 {
		return
	}
	if u.xargs {
		words = append(slices.Clone(words), InputArgs)
	}
	r.out = append(r.out, words)
	args := words[1:]
	line := func(s string) { r.collect(s, d.shell()) }
	// Windows command lines use backslashes, which are escapes to the lexer.
	windows := func(a []string) { line(strings.ReplaceAll(strings.Join(a, " "), `\`, "/")) }
	run := func(w []string) { r.addCommand(w, d.shell()) }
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
