package webui

import (
	"fmt"
	"io/fs"
	"os"
	"path"
	"regexp"
	"slices"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/ryanhelms/agentflow/internal/bus"
)

// TestEveryUIPanelIsEventDriven (ADR event-driven-platform, "Phase 11") reads
// index.html and the console's scripts as text and checks four rules:
//
//  1. Every panel has a topic. A panel is a <section> whose id starts with
//     "page-" or whose class has "panel", every <section> of the AI page, and
//     every <section> a script creates with the class "panel". app.js is the
//     one event client: its topics must select the panel's projection, and it
//     must hand that projection's state to the script that renders the panel.
//  2. Reads come from the stream.
//  3. Timers do not fetch.
//  4. One stream.
//
// It scans text and does not parse JavaScript, and it does not follow an alias
// of fetch or request. A timer callback is checked as written, and each
// function of the same script that it names or calls is checked one level
// deep. There, a setInterval may not call request at all. A setTimeout may not
// read, but it may send a body: the Settings preview and the document editor
// delay a POST that way while the reader types.
//
// A new or renamed panel needs a row in panelTopics.

const (
	panelRuleTopic  = 1
	panelRuleRead   = 2
	panelRuleTimer  = 3
	panelRuleStream = 4

	panelWorktree = "w1"
	panelRepo     = bus.RepoID("r1")
)

// panelRow says what keeps one panel current.
type panelRow struct {
	projection string // the projection whose frames keep the panel current
	script     string // the script that renders it
	note       string // why, when the panel does not draw that projection's state itself
}

// reloadedByConfig is the note of a panel that draws api/state: app.js loads it
// again when the stream reports a changed configuration (configChangedOnDisk).
const reloadedByConfig = "draws api/state, which app.js reloads on a config.layer.changed event"

// panelTopics has one row per panel, by its id, else its aria-labelledby. A
// section a script creates is "script:classes".
var panelTopics = map[string]panelRow{
	"page-overview":   {projection: "overview", script: "app.js"},
	"attention-title": {projection: "overview", script: "app.js", note: "also lists Commander requests from api/activity"},
	"approvals-panel": {projection: "approvals", script: "live-panels.js"},
	"activity-panel":  {projection: "activity", script: "live-panels.js"},
	"timeline-panel":  {projection: "timeline", script: "timeline.js"},
	"routing-title":   {projection: "overview", script: "app.js", note: reloadedByConfig},

	"page-settings":              {projection: "settings", script: "settings.js"},
	"settings.js:panel st-group": {projection: "settings", script: "settings.js"},
	"connections-title":          {projection: "overview", script: "app.js", note: "shows a check the reader runs (POST api/readiness); " + reloadedByConfig},

	"page-plugins":      {projection: "plugins", script: "plugins.js"},
	"plugins-orphans":   {projection: "plugins", script: "plugins.js"},
	"plugins-add-title": {projection: "plugins", script: "plugins.js"},

	"page-harnesses":            {projection: "harnesses", script: "harnesses.js"},
	"harnesses-detection-title": {projection: "harnesses", script: "harnesses.js"},
	"harnesses-empty":           {projection: "harnesses", script: "harnesses.js"},

	"page-ai":                 {projection: "ai", script: "ai-panel.js"},
	"ai-sessions-title":       {projection: "ai", script: "ai-panel.js"},
	"ai-asks":                 {projection: "ai", script: "ai-panel.js"},
	"ai-prompt":               {projection: "ai", script: "ai-panel.js"},
	"ai-plan":                 {projection: "ai", script: "ai-panel.js"},
	"ai-stream-title":         {projection: "ai", script: "ai-panel.js"},
	"ai-commands":             {projection: "ai", script: "ai-panel.js"},
	"ai-changed":              {projection: "ai", script: "ai-panel.js"},
	"ai-totals-title":         {projection: "ai", script: "ai-panel.js"},
	"ai-start-title":          {projection: "ai", script: "ai-panel.js"},
	"ai-draft":                {projection: "ai", script: "ai-draft.js"},
	"ai-draft-compose":        {projection: "ai", script: "ai-draft.js"},
	"ai-draft-confirm":        {projection: "ai", script: "ai-draft.js"},
	"ai-draft-list-title":     {projection: "ai", script: "ai-draft.js"},
	"ai-delegate":             {projection: "ai", script: "ai-delegate.js"},
	"ai-delegate-list-title":  {projection: "ai", script: "ai-delegate.js"},
	"ai-delegate-start-title": {projection: "ai", script: "ai-delegate.js"},
	"ai-compare":              {projection: "ai", script: "ai-compare.js"},
	"ai-compare-list-title":   {projection: "ai", script: "ai-compare.js"},
	"ai-compare-start-title":  {projection: "ai", script: "ai-compare.js"},
	"ai-report":               {projection: "ai", script: "ai-report.js"},
	"ai-report-list-title":    {projection: "ai", script: "ai-report.js"},
	"ai-history":              {projection: "ai", script: "ai-history.js"},
	"ai-history-list-title":   {projection: "ai", script: "ai-history.js"},
	"ai-history-search-title": {projection: "ai", script: "ai-history.js"},
	"ai-history-usage":        {projection: "ai", script: "ai-history.js"},

	"page-configuration": {projection: "overview", script: "app.js", note: reloadedByConfig},
	"source-title":       {projection: "overview", script: "app.js", note: reloadedByConfig},
	"review":             {projection: "overview", script: "app.js", note: "shows the preview the reader asked for (POST api/preview); " + reloadedByConfig},

	"page-handoff": {projection: "activity", script: "app.js"},
}

// panelFeeds says, for a script and a projection, the call in app.js that hands
// the state over and the function of the script that takes it.
var panelFeeds = map[string]struct{ call, entry string }{
	"app.js overview":          {"showLive(own.state)", "function showLive("},
	"app.js activity":          {"renderHandoff(flash)", "function renderHandoff("},
	"live-panels.js activity":  {"panels.showActivity(liveRepository.activity", "function showActivity("},
	"live-panels.js approvals": {"panels.showApprovals(liveRepository.approvals", "function showApprovals("},
	"timeline.js timeline":     {"timeline.show(liveRepository.timeline", "function show("},
	"settings.js settings":     {"settingsPage.show(raw", "show: showState"},
	"plugins.js plugins":       {"pluginsPage.show(liveRepository.plugins", "function show("},
	"harnesses.js harnesses":   {"harnessesPage.show(liveRepository.harnesses", "function show("},
	"ai-panel.js ai":           {"aiPage.show(liveRepository.ai", "function show("},
	"ai-draft.js ai":           {"aiPage.drafts?.show(liveRepository.ai", "function show("},
	"ai-delegate.js ai":        {"aiPage.delegations?.show(liveRepository.ai", "function show("},
	"ai-compare.js ai":         {"aiPage.compares?.show(liveRepository.ai", "function show("},
	"ai-report.js ai":          {"aiPage.reports?.show(liveRepository.ai", "function show("},
	"ai-history.js ai":         {"aiPage.history?.show(liveRepository.ai", "function show("},
}

// readAllow are the GET routes request may read besides api/state (the first
// load, Resync, and a changed configuration), each with why the stream does
// not carry it.
var readAllow = map[string]string{
	"api/activity":         "Agent Commander worker requests have no projection; read with the checkout and after a reply, only in a Commander session",
	"api/settings/catalog": "the field catalog (labels, types, help) is not in a projection; read when Settings first opens and when the settings state names a new catalog revision",
}

// fetchScripts may call fetch. In app.js only request may.
var fetchScripts = []string{"app.js", "event-worker.js", "tab-navigation.js", "workspace-picker.js"}

type panelFinding struct {
	rule int
	text string
}

func (f panelFinding) String() string { return fmt.Sprintf("rule %d: %s", f.rule, f.text) }

// panelScan is what a check found and what it looked at.
type panelScan struct {
	findings  []panelFinding
	reads     map[string]bool // GET routes request reads
	intervals map[string]bool // scripts with a setInterval
}

func (s *panelScan) report(rule int, format string, args ...any) {
	s.findings = append(s.findings, panelFinding{rule, fmt.Sprintf(format, args...)})
}

// jsSource is one script with its comments blanked, and a second view with
// the contents of its strings and regular expressions blanked too. Both keep
// every byte's offset.
type jsSource struct {
	name       string
	text, code string
}

func (s jsSource) at(offset int) string {
	return fmt.Sprintf("%s:%d", s.name, strings.Count(s.text[:offset], "\n")+1)
}

// jsKeywords may come before a regular expression, where a name would make
// "/" a division.
var jsKeywords = []string{"return", "typeof", "case", "of", "in", "delete", "void", "throw", "new", "instanceof", "else", "do", "yield", "await"}

type jsBlanker struct {
	src        string
	text, code []byte
	i          int
}

func blank(b []byte, from, to int) {
	for i := from; i < to && i < len(b); i++ {
		if b[i] != '\n' {
			b[i] = ' '
		}
	}
}

func scanJS(name, src string) (jsSource, error) {
	b := &jsBlanker{src: src, text: []byte(src), code: []byte(src)}
	if err := b.scan(false); err != nil {
		return jsSource{}, fmt.Errorf("%s: %w", name, err)
	}
	s := jsSource{name: name, text: string(b.text), code: string(b.code)}
	for _, pair := range []string{"()", "{}", "[]"} {
		if strings.Count(s.code, pair[:1]) != strings.Count(s.code, pair[1:]) {
			return jsSource{}, fmt.Errorf("%s: unbalanced %s: the scanner lost its place", name, pair)
		}
	}
	return s, nil
}

// scan reads code to the end, or in a template's ${ } to the closing brace.
func (b *jsBlanker) scan(inTemplate bool) error {
	depth := 0
	last := "" // the last token, to tell a regular expression from a division
	for b.i < len(b.src) {
		c := b.src[b.i]
		next := byte(0)
		if b.i+1 < len(b.src) {
			next = b.src[b.i+1]
		}
		switch {
		case c == '/' && next == '/':
			end := strings.IndexByte(b.src[b.i:], '\n')
			if end < 0 {
				end = len(b.src) - b.i
			}
			blank(b.text, b.i, b.i+end)
			blank(b.code, b.i, b.i+end)
			b.i += end
			continue
		case c == '/' && next == '*':
			end := strings.Index(b.src[b.i+2:], "*/")
			if end < 0 {
				return fmt.Errorf("unterminated comment")
			}
			blank(b.text, b.i, b.i+end+4)
			blank(b.code, b.i, b.i+end+4)
			b.i += end + 4
			continue
		case c == '"' || c == '\'' || c == '/' && regexpMayStart(last):
			if err := b.literal(c); err != nil {
				return err
			}
			last = ")"
			continue
		case c == '`':
			if err := b.template(); err != nil {
				return err
			}
			last = ")"
			continue
		case isJSWord(c):
			start := b.i
			for b.i < len(b.src) && isJSWord(b.src[b.i]) {
				b.i++
			}
			last = b.src[start:b.i]
			continue
		case c == '{':
			depth++
		case c == '}':
			if inTemplate && depth == 0 {
				return nil
			}
			depth--
		}
		if c != ' ' && c != '\t' && c != '\n' && c != '\r' {
			last = string(c)
		}
		b.i++
	}
	if inTemplate {
		return fmt.Errorf("unterminated template expression")
	}
	return nil
}

func isJSWord(c byte) bool {
	return c == '_' || c == '$' || c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z'
}

func regexpMayStart(last string) bool {
	if last == "" || slices.Contains(jsKeywords, last) {
		return true
	}
	return !isJSWord(last[0]) && last != ")" && last != "]" && last != "}"
}

// literal blanks a string or a regular expression in the code view.
func (b *jsBlanker) literal(quote byte) error {
	start, class := b.i, false
	for b.i++; b.i < len(b.src); b.i++ {
		switch c := b.src[b.i]; {
		case c == '\\':
			b.i++
		case c == '\n':
			return fmt.Errorf("unterminated literal on line %d", strings.Count(b.src[:start], "\n")+1)
		case quote == '/' && c == '[':
			class = true
		case quote == '/' && c == ']':
			class = false
		case c == quote && !class:
			blank(b.code, start+1, b.i)
			b.i++
			return nil
		}
	}
	return fmt.Errorf("unterminated literal at the end of the file")
}

func (b *jsBlanker) template() error {
	from := b.i + 1
	for b.i++; b.i < len(b.src); b.i++ {
		switch b.src[b.i] {
		case '\\':
			b.i++
		case '$':
			if b.i+1 < len(b.src) && b.src[b.i+1] == '{' {
				blank(b.code, from, b.i)
				b.i += 2
				if err := b.scan(true); err != nil {
					return err
				}
				from = b.i + 1
			}
		case '`':
			blank(b.code, from, b.i)
			b.i++
			return nil
		}
	}
	return fmt.Errorf("unterminated template")
}

// closing is the offset of the bracket that closes the one at open.
func closing(code string, open int) int {
	depth := 0
	for i := open; i < len(code); i++ {
		switch code[i] {
		case '(', '{', '[':
			depth++
		case ')', '}', ']':
			if depth--; depth == 0 {
				return i
			}
		}
	}
	return len(code) - 1
}

type jsArg struct{ text, code string }

// args splits the arguments of the call whose "(" is at open.
func (s jsSource) args(open int) []jsArg {
	var out []jsArg
	end, from, depth := closing(s.code, open), open+1, 0
	add := func(to int) {
		if strings.TrimSpace(s.text[from:to]) != "" {
			out = append(out, jsArg{strings.TrimSpace(s.text[from:to]), strings.TrimSpace(s.code[from:to])})
		}
		from = to + 1
	}
	for i := open + 1; i < end; i++ {
		switch s.code[i] {
		case '(', '{', '[':
			depth++
		case ')', '}', ']':
			depth--
		case ',':
			if depth == 0 {
				add(i)
			}
		}
	}
	add(end)
	return out
}

// functions are where each function the script declares with "function", or
// assigns to a const, let or var, starts and ends.
func (s jsSource) functions() map[string][][2]int {
	out := map[string][][2]int{}
	for _, m := range jsDeclared.FindAllStringSubmatchIndex(s.code, -1) {
		name := ""
		for _, group := range []int{2, 4} {
			if m[group] >= 0 {
				name = s.code[m[group]:m[group+1]]
			}
		}
		params := closing(s.code, m[1]-1)
		rest := s.code[params+1:]
		if brace := strings.IndexByte(rest, '{'); brace >= 0 && strings.Trim(rest[:brace], " \t\r\n=>") == "" {
			open := params + 1 + brace
			out[name] = append(out[name], [2]int{open, closing(s.code, open) + 1})
		} else if line := strings.IndexByte(rest, '\n'); line >= 0 {
			out[name] = append(out[name], [2]int{params + 1, params + 1 + line}) // an arrow without braces
		}
	}
	return out
}

// A pattern that starts with a word has no leading \b: a literal start lets
// regexp skip ahead, which the race detector needs. findWords adds the \b.
var (
	jsFetch       = regexp.MustCompile(`fetch\b`)
	jsObjectKey   = regexp.MustCompile(`^\s*:`)
	jsRequest     = regexp.MustCompile(`request\s*(?:\?\.)?\(`)
	jsIndirect    = regexp.MustCompile(`request\s*(?:\?\.|\.)\s*(?:call|apply|bind)\b`)
	jsDeclaration = regexp.MustCompile(`\bfunction\s+$`)
	jsLiteralPath = regexp.MustCompile(`^"([^"\\]*)"$|^'([^'\\]*)'$`)
	jsTimer       = regexp.MustCompile(`set(Interval|Timeout)\s*(?:\?\.)?\(`)
	jsReference   = regexp.MustCompile(`^[\w$]+(?:\??\.[\w$]+)*(?:\.bind\b.*)?$`)
	jsCalled      = regexp.MustCompile(`([\w$]+)\s*(?:\?\.)?\(`)
	jsDeclared    = regexp.MustCompile(`\b(?:function\s+([\w$]+)\s*\(|(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:function\b[^(]*)?\()`)
	jsTimerReads  = regexp.MustCompile(`\bfetch\b|\brequest\s*(?:\?\.)?\(|\bXMLHttpRequest\b|\bEventSource\b`)
	jsAlwaysReads = regexp.MustCompile(`\bfetch\b|\bXMLHttpRequest\b|\bEventSource\b`)
	jsConnect     = regexp.MustCompile(`AgentflowEvents\s*\.\s*connect\s*\(`)
	jsSection     = regexp.MustCompile(`["']section["']\s*,\s*(?:[^,\n\]]*,\s*)?["']([^"'\n]*)["']`)

	jsOtherReads = []*regexp.Regexp{
		regexp.MustCompile(`XMLHttpRequest\b`), regexp.MustCompile(`sendBeacon\b`),
		regexp.MustCompile(`importScripts\b`), regexp.MustCompile(`import\s*\(`),
	}
	jsStreams = []*regexp.Regexp{
		regexp.MustCompile(`EventSource\b`), regexp.MustCompile(`WebSocket\b`),
		regexp.MustCompile(`SharedWorker\s*\(`), regexp.MustCompile(`new\s+(?:[\w$]+\.)?Worker\b`),
		regexp.MustCompile(`createHub\s*\(`),
	}
)

// findWords are the matches of re that begin a word.
func findWords(re *regexp.Regexp, code string) [][]int {
	var out [][]int
	for _, m := range re.FindAllStringSubmatchIndex(code, -1) {
		if m[0] == 0 || !isJSWord(code[m[0]-1]) {
			out = append(out, m)
		}
	}
	return out
}

// isRead reports whether a request call with args sends no body, so is a GET.
func isRead(args []jsArg) bool {
	return len(args) < 2 || args[1].code == "undefined" || args[1].code == "void 0"
}

func checkReads(sc *panelScan, s jsSource) {
	var requestBody [2]int
	if i := strings.Index(s.code, "function request("); s.name == "app.js" && i >= 0 {
		open := closing(s.code, i+len("function request")) // the parameters' ")"
		open += strings.IndexByte(s.code[open:], '{')
		requestBody = [2]int{open, closing(s.code, open)}
	}
	for _, m := range findWords(jsFetch, s.code) {
		switch {
		case jsObjectKey.MatchString(s.code[m[1]:]):
		case !slices.Contains(fetchScripts, s.name):
			sc.report(panelRuleRead, "%s: fetch outside %s", s.at(m[0]), strings.Join(fetchScripts, ", "))
		case s.name == "app.js" && (m[0] < requestBody[0] || m[0] > requestBody[1]):
			sc.report(panelRuleRead, "%s: app.js calls fetch only in request", s.at(m[0]))
		}
	}
	for _, re := range jsOtherReads {
		for _, m := range findWords(re, s.code) {
			sc.report(panelRuleRead, "%s: %s reads outside request", s.at(m[0]), strings.TrimSuffix(s.code[m[0]:m[1]], "("))
		}
	}
	for _, m := range findWords(jsIndirect, s.code) {
		sc.report(panelRuleRead, "%s: call request directly, so its route can be checked", s.at(m[0]))
	}
	for _, m := range findWords(jsRequest, s.code) {
		if jsDeclaration.MatchString(s.code[:m[0]]) {
			continue
		}
		args := s.args(m[1] - 1)
		if !isRead(args) {
			continue // a write
		}
		var literal []string
		if len(args) > 0 {
			literal = jsLiteralPath.FindStringSubmatch(args[0].text)
		}
		if literal == nil {
			sc.report(panelRuleRead, "%s: a read needs its route as a string", s.at(m[0]))
			continue
		}
		route := literal[1] + literal[2]
		sc.reads[route] = true
		if route != "api/state" && readAllow[route] == "" {
			sc.report(panelRuleRead, "%s: reads %q, which is not on readAllow", s.at(m[0]), route)
		}
	}
}

// namedIn are the functions a timer callback is, or calls.
func namedIn(callback string) []string {
	var names []string
	if jsReference.MatchString(callback) {
		reference, _, _ := strings.Cut(callback, ".bind")
		names = append(names, reference[strings.LastIndexByte(reference, '.')+1:])
	}
	for _, call := range jsCalled.FindAllStringSubmatch(callback, -1) {
		names = append(names, call[1])
	}
	return names
}

// timerFinds is what a function a timer reaches does that it may not, or "".
func (s jsSource) timerFinds(interval bool, body [2]int) string {
	code := s.code[body[0]:body[1]]
	if interval {
		return jsTimerReads.FindString(code)
	}
	for _, m := range findWords(jsRequest, code) {
		if isRead(s.args(body[0] + m[1] - 1)) {
			return "request"
		}
	}
	return jsAlwaysReads.FindString(code)
}

func checkTimers(sc *panelScan, s jsSource) {
	timers := findWords(jsTimer, s.code)
	if len(timers) == 0 {
		return
	}
	functions := s.functions()
	for _, m := range timers {
		kind := "set" + s.code[m[2]:m[3]]
		args := s.args(m[1] - 1)
		if len(args) == 0 {
			continue
		}
		interval := kind == "setInterval"
		if interval {
			sc.intervals[s.name] = true
		}
		found := jsTimerReads.FindString(args[0].code)
		for _, name := range namedIn(args[0].code) {
			for _, body := range functions[name] {
				if found == "" {
					found = s.timerFinds(interval, body)
				}
			}
		}
		if found != "" {
			sc.report(panelRuleTimer, "%s: a %s callback has %s", s.at(m[0]), kind, strings.TrimSuffix(found, "("))
		}
	}
}

func checkStream(sc *panelScan, s jsSource) {
	if s.name != "event-worker.js" {
		for _, re := range jsStreams {
			for _, m := range findWords(re, s.code) {
				sc.report(panelRuleStream, "%s: only event-worker.js opens the event stream", s.at(m[0]))
			}
		}
		if i := strings.Index(s.text, "text/event-stream"); i >= 0 {
			sc.report(panelRuleStream, "%s: only event-worker.js reads an event stream", s.at(i))
		}
	}
	for i, m := range findWords(jsConnect, s.code) {
		if s.name != "app.js" || i > 0 {
			sc.report(panelRuleStream, "%s: app.js connects the one event client", s.at(m[0]))
		}
	}
}

// panelSection is a section that needs a row. ids are those of the elements
// in it and of the sections around it: its script must name one, since a
// section of fixed text is shown by the script of the section around it.
type panelSection struct {
	key string
	ids []string
}

var (
	htmlComment = regexp.MustCompile(`(?s)<!--.*?-->`)
	htmlTag     = regexp.MustCompile(`<(/?)([a-zA-Z][\w-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>`)
	htmlAttr    = regexp.MustCompile(`([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?`)
)

// htmlSections finds the panels of a page, and the markup that would hide a
// request from the scan of the script files.
func htmlSections(sc *panelScan, name, page string) ([]panelSection, error) {
	type open struct {
		id    string
		ids   []string
		panel *panelSection
	}
	var stack []*open
	var out []panelSection
	for _, m := range htmlTag.FindAllStringSubmatch(htmlComment.ReplaceAllString(page, ""), -1) {
		closed, tag := m[1] == "/", strings.ToLower(m[2])
		attrs := map[string]string{}
		for _, a := range htmlAttr.FindAllStringSubmatch(m[3], -1) {
			attrs[strings.ToLower(a[1])] = a[2] + a[3] + a[4]
		}
		for attr := range attrs {
			if !closed && strings.HasPrefix(attr, "on") {
				sc.report(panelRuleRead, "%s: an inline %s handler hides code from this check", name, attr)
			}
		}
		if !closed && tag == "script" && attrs["src"] == "" {
			sc.report(panelRuleRead, "%s: an inline script hides code from this check", name)
		}
		if closed {
			if tag != "section" {
				continue
			}
			if len(stack) == 0 {
				return nil, fmt.Errorf("%s: a </section> without a <section>", name)
			}
			top := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			if top.panel != nil {
				top.panel.ids = top.ids
				for _, around := range stack {
					if around.id != "" {
						top.panel.ids = append(slices.Clip(top.panel.ids), around.id)
					}
				}
				out = append(out, *top.panel)
			}
			if len(stack) > 0 {
				stack[len(stack)-1].ids = append(stack[len(stack)-1].ids, top.ids...)
			}
			continue
		}
		id := attrs["id"]
		if tag != "section" {
			if id != "" && len(stack) > 0 {
				stack[len(stack)-1].ids = append(stack[len(stack)-1].ids, id)
			}
			continue
		}
		inAI := slices.ContainsFunc(stack, func(o *open) bool { return o.id == "page-ai" })
		section := &open{id: id}
		if id != "" {
			section.ids = []string{id}
		}
		if strings.HasPrefix(id, "page-") || slices.Contains(strings.Fields(attrs["class"]), "panel") || inAI {
			key := id
			if key == "" {
				key = attrs["aria-labelledby"]
			}
			if key == "" {
				sc.report(panelRuleTopic, "%s: a panel needs an id or aria-labelledby, class %q", name, attrs["class"])
			} else {
				section.panel = &panelSection{key: key}
			}
		}
		stack = append(stack, section)
	}
	if len(stack) != 0 {
		return nil, fmt.Errorf("%s: %d <section> elements are not closed", name, len(stack))
	}
	return out, nil
}

// panelClient is what app.js, the one event client, subscribes to and does
// with the states it receives.
type panelClient struct {
	app             jsSource
	snapshot, delta string // the text of its two handlers
	topics          []bus.Topic
}

func readClient(app jsSource) (panelClient, error) {
	c := panelClient{app: app}
	found := findWords(jsConnect, app.code)
	if len(found) == 0 {
		return c, fmt.Errorf("app.js does not connect the event client")
	}
	connect := found[0]
	options := app.text[connect[1]-1 : closing(app.code, connect[1]-1)+1]
	if !strings.Contains(options, "topics: () => liveTopics") {
		return c, fmt.Errorf("app.js's event client does not subscribe to liveTopics")
	}
	for _, handler := range []struct {
		name string
		to   *string
	}{{"onSnapshot(", &c.snapshot}, {"onDelta(", &c.delta}} {
		i := strings.Index(app.code[connect[1]:], handler.name)
		if i < 0 {
			return c, fmt.Errorf("app.js's event client has no %s)", handler.name)
		}
		params := connect[1] + i + len(handler.name) - 1
		open := closing(app.code, params)
		open += strings.IndexByte(app.code[open:], '{')
		*handler.to = app.text[open : closing(app.code, open)+1]
	}
	i := strings.Index(app.code, "const liveTopics = [")
	if i < 0 {
		return c, fmt.Errorf("app.js has no liveTopics list")
	}
	open := i + len("const liveTopics = ")
	list := strings.ReplaceAll(app.text[open+1:closing(app.code, open)], `" + worktreeID + "`, panelWorktree)
	var raw []string
	for _, entry := range strings.Split(list, ",") {
		literal := jsLiteralPath.FindStringSubmatch(strings.TrimSpace(entry))
		if literal == nil {
			return c, fmt.Errorf("liveTopics entry %q is not a string this check can read", strings.TrimSpace(entry))
		}
		raw = append(raw, literal[1]+literal[2])
	}
	topics, _, err := streamTopics(raw, panelRepo)
	if err != nil {
		return c, fmt.Errorf("the console refuses liveTopics: %w", err)
	}
	c.topics = topics
	return c, nil
}

// receives reports whether a handler picks the projection out of a frame.
func receives(handler, projection string) bool {
	own := "own" + strings.ToUpper(projection[:1]) + projection[1:]
	return strings.Contains(handler, `"`+projection+`"`) || regexp.MustCompile(`\b`+own+`\b`).MatchString(handler)
}

func checkTopics(sc *panelScan, sections []panelSection, scripts map[string]jsSource) error {
	client, err := readClient(scripts["app.js"])
	if err != nil {
		return err
	}
	projections := map[string]Projection{}
	for _, p := range repoProjections(&repoEvents{id: panelRepo}, nil, nil) {
		projections[p.Name()] = p
	}
	seen := map[string]bool{}
	for _, section := range sections {
		row, ok := panelTopics[section.key]
		if seen[section.key] {
			sc.report(panelRuleTopic, "two panels are called %q", section.key)
		}
		seen[section.key] = true
		if !ok {
			sc.report(panelRuleTopic, "panel %q has no row in panelTopics", section.key)
			continue
		}
		projection, ok := projections[row.projection]
		if !ok {
			sc.report(panelRuleTopic, "panel %q: no projection is called %q", section.key, row.projection)
			continue
		}
		if !selects(client.topics, projection, ProjectionKey{Repo: panelRepo, Worktree: panelWorktree}) {
			sc.report(panelRuleTopic, "panel %q: liveTopics does not select the %s projection", section.key, row.projection)
		}
		if !receives(client.snapshot, row.projection) || !receives(client.delta, row.projection) {
			sc.report(panelRuleTopic, "panel %q: the event client's onSnapshot and onDelta do not both take %s", section.key, row.projection)
		}
		feed, ok := panelFeeds[row.script+" "+row.projection]
		script, found := scripts[row.script]
		switch {
		case !ok || !found:
			sc.report(panelRuleTopic, "panel %q: panelFeeds does not say how %s gets %s", section.key, row.script, row.projection)
			continue
		case !strings.Contains(client.app.text, feed.call):
			sc.report(panelRuleTopic, "panel %q: app.js no longer calls %s", section.key, feed.call)
		case !strings.Contains(script.text, feed.entry):
			sc.report(panelRuleTopic, "panel %q: %s has no %s", section.key, row.script, feed.entry)
		}
		// A section a script creates has no ids: its key names the script.
		if len(section.ids) > 0 && !slices.ContainsFunc(section.ids, func(id string) bool { return strings.Contains(script.text, `"`+id+`"`) }) {
			sc.report(panelRuleTopic, "panel %q: %s names none of its ids, so it does not render it", section.key, row.script)
		}
	}
	for key := range panelTopics {
		if !seen[key] {
			sc.report(panelRuleTopic, "panelTopics has a row for %q, which is not a panel", key)
		}
	}
	return nil
}

// checkPanels checks the four rules over a console's static files.
func checkPanels(files fs.FS) (*panelScan, error) {
	sc := &panelScan{reads: map[string]bool{}, intervals: map[string]bool{}}
	entries, err := fs.ReadDir(files, ".")
	if err != nil {
		return nil, err
	}
	scripts := map[string]jsSource{}
	var sections []panelSection
	for _, entry := range entries {
		name := entry.Name()
		if ext := path.Ext(name); ext != ".js" && ext != ".html" {
			continue
		}
		data, err := fs.ReadFile(files, name)
		if err != nil {
			return nil, err
		}
		if path.Ext(name) == ".html" {
			found, err := htmlSections(sc, name, string(data))
			if err != nil {
				return nil, err
			}
			if name == "index.html" {
				sections = append(sections, found...)
			}
			continue
		}
		s, err := scanJS(name, string(data))
		if err != nil {
			return nil, err
		}
		scripts[name] = s
		checkReads(sc, s)
		checkTimers(sc, s)
		checkStream(sc, s)
		for _, m := range jsSection.FindAllStringSubmatch(s.text, -1) {
			if slices.Contains(strings.Fields(m[1]), "panel") {
				sections = append(sections, panelSection{key: name + ":" + m[1]})
			}
		}
	}
	if err := checkTopics(sc, sections, scripts); err != nil {
		return nil, err
	}
	return sc, nil
}

// staticFiles is a copy of the console's static files, with each addition
// appended to the file of its name.
func staticFiles(t *testing.T, additions map[string]string) fstest.MapFS {
	t.Helper()
	static := os.DirFS("static")
	entries, err := fs.ReadDir(static, ".")
	if err != nil {
		t.Fatal(err)
	}
	files := fstest.MapFS{}
	for _, entry := range entries {
		data, err := fs.ReadFile(static, entry.Name())
		if err != nil {
			t.Fatal(err)
		}
		files[entry.Name()] = &fstest.MapFile{Data: data}
	}
	for name, added := range additions {
		if files[name] == nil {
			files[name] = &fstest.MapFile{}
		}
		files[name].Data = append(files[name].Data, "\n"+added+"\n"...)
	}
	return files
}

// wantOneFinding checks that additions to the real console break one rule and
// nothing else.
func wantOneFinding(t *testing.T, additions map[string]string, rule int) {
	t.Helper()
	sc, err := checkPanels(staticFiles(t, additions))
	if err != nil {
		t.Fatal(err)
	}
	if len(sc.findings) != 1 || sc.findings[0].rule != rule {
		t.Errorf("findings = %v, want one of rule %d", sc.findings, rule)
	}
}

func TestEveryUIPanelIsEventDriven(t *testing.T) {
	t.Run("console", func(t *testing.T) {
		sc, err := checkPanels(staticFiles(t, nil))
		if err != nil {
			t.Fatal(err)
		}
		for _, f := range sc.findings {
			t.Error(f)
		}
		// A scan that stops seeing the code would pass: these must be found.
		for route := range readAllow {
			if !sc.reads[route] {
				t.Errorf("readAllow has %q, which nothing reads", route)
			}
		}
		if !sc.reads["api/state"] {
			t.Error("the scan found no read of api/state")
		}
		for _, script := range []string{"ai-draft.js", "ai-panel.js", "harnesses.js", "live-panels.js", "plugins.js"} {
			if !sc.intervals[script] {
				t.Errorf("the scan found no setInterval in %s", script)
			}
		}
	})

	// The contract's three fixtures: testdata/panels/<name> is appended to the
	// real console's file of the same name and breaks one rule.
	for _, fixture := range []struct {
		name, file string
		rule       int
	}{
		{"no-topic", "index.html", panelRuleTopic},
		{"timer-fetch", "app.js", panelRuleTimer},
		{"read-route", "app.js", panelRuleRead},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			data, err := os.ReadFile("testdata/panels/" + fixture.name + "/" + fixture.file)
			if err != nil {
				t.Fatal(err)
			}
			wantOneFinding(t, map[string]string{fixture.file: string(data)}, fixture.rule)
		})
	}
}

// The scan is of text, so these pin what it must not be fooled by.
func TestPanelScan(t *testing.T) {
	for _, c := range []struct {
		name, file, added string
		rule              int // 0: nothing is wrong
	}{
		{"a timer that names its function", "plugins.js", `async function poll() { await options.request("api/state"); } setInterval(poll, 5000);`, panelRuleTimer},
		{"a timer that calls its function", "plugins.js", `const poll = () => options.request("api/state"); setInterval(() => poll(), 5000);`, panelRuleTimer},
		{"a read in a setTimeout", "app.js", `setTimeout(async () => { await request("api/state"); }, 5000);`, panelRuleTimer},
		{"a timeout that polls", "app.js", `function poll() { request("api/state"); setTimeout(poll, 5000); }`, panelRuleTimer},
		{"an interval that writes", "plugins.js", `const save = () => options.request("api/x", {}); setInterval(save, 5000);`, panelRuleTimer},
		{"a delayed write", "plugins.js", `async function save() { await options.request("api/x", {}); } setTimeout(save, 100);`, 0},
		{"an undefined body", "app.js", `request("api/plugins", undefined);`, panelRuleRead},
		{"a route that is not a string", "app.js", `request(route);`, panelRuleRead},
		{"fetch in a panel script", "plugins.js", `fetch("api/plugins");`, panelRuleRead},
		{"fetch beside request in app.js", "app.js", `fetch("api/plugins");`, panelRuleRead},
		{"a read inside a template", "app.js", "const note = `${request(\"api/plugins\")}`;", panelRuleRead},
		{"a second stream", "plugins.js", `new EventSource("api/events");`, panelRuleStream},
		{"a second client", "plugins.js", `AgentflowEvents.connect({});`, panelRuleStream},
		{"a panel a script creates", "plugins.js", `element("section", "", "panel pg-new");`, panelRuleTopic},
		{"calls in comments and strings", "app.js", "// request(\"api/plugins\")\n/* fetch(\"x\") */ const re = /\\/\\/'\"`/g, s = \"new EventSource(x)\";", 0},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			if c.rule != 0 {
				wantOneFinding(t, map[string]string{c.file: c.added}, c.rule)
				return
			}
			sc, err := checkPanels(staticFiles(t, map[string]string{c.file: c.added}))
			if err != nil {
				t.Fatal(err)
			}
			if len(sc.findings) != 0 {
				t.Errorf("findings = %v, want none", sc.findings)
			}
		})
	}
	// A panel that has no row, or loses its way to the stream, is reported.
	for _, c := range []struct{ name, file, old, with, want string }{
		{"a new section of the AI page", "index.html", `<section id="ai-delegate"`, `<section aria-labelledby="new-title"></section><section id="ai-delegate"`, `"new-title" has no row`},
		{"a projection no topic selects", "app.js", `"*/*/ai.`, `"*/*/zz.`, "liveTopics does not select the ai projection"},
		{"a projection a handler drops", "app.js", `"harnesses","ai"]`, `"harnesses"]`, "do not both take ai"},
		{"a state no longer handed over", "app.js", `aiPage.drafts?.show(`, `aiPage.drafts?.hide(`, "app.js no longer calls aiPage.drafts?.show("},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			files := staticFiles(t, nil)
			text := string(files[c.file].Data)
			if !strings.Contains(text, c.old) {
				t.Fatalf("%s has no %s", c.file, c.old)
			}
			files[c.file].Data = []byte(strings.ReplaceAll(text, c.old, c.with))
			sc, err := checkPanels(files)
			if err != nil {
				t.Fatal(err)
			}
			if len(sc.findings) == 0 {
				t.Fatalf("no finding, want %s", c.want)
			}
			for _, f := range sc.findings {
				if f.rule != panelRuleTopic || !strings.Contains(f.text, c.want) {
					t.Errorf("finding %v, want rule %d: %s", f, panelRuleTopic, c.want)
				}
			}
		})
	}
}
