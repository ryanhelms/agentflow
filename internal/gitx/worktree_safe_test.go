package gitx

import (
	"errors"
	"slices"
	"strings"
	"testing"
)

func TestSafeRefusalError(t *testing.T) {
	var err error = &SafeRefusal{Code: CodeGitInclude, Message: "The repository includes another configuration file."}
	var r *SafeRefusal
	if !errors.As(err, &r) || r.Code != "git_include" || err.Error() != r.Message {
		t.Errorf("%v", err)
	}
}

func listingBytes(recs ...string) []byte {
	return []byte(strings.Join(recs, "\x00") + "\x00")
}

func TestParseListing(t *testing.T) {
	es, err := parseListing(listingBytes("local", "file:.git/config", "core.bare\nfalse", "local", "file:.git/config", "core.bare",
		"global", "file:/h/.gitconfig", "filter.a.b.smudge\nx y"))
	if err != nil || len(es) != 3 {
		t.Fatalf("%v %v", es, err)
	}
	if es[1].HasValue || !es[0].HasValue || es[0].Value != "false" {
		t.Errorf("values: %+v", es)
	}
	if sec, sub, name, ok := es[2].split(); sec != "filter" || sub != "a.b" || name != "smudge" || !ok {
		t.Errorf("split: %q %q %q %v", sec, sub, name, ok)
	}
	for _, bad := range [][]byte{
		[]byte("local\x00file:x\x00core.bare"),       // no final NUL
		listingBytes("local", "file:x"),              // not a triple
		listingBytes("weird", "file:x", "core.bare"), // unknown scope
		listingBytes("local", "file:x", "nodot"),     // no section
		listingBytes("local", "file:x", "core.a\rb\nv"),
	} {
		if _, err := parseListing(bad); err == nil {
			t.Errorf("parsed %q", bad)
		}
	}
}

func TestAnalyzeRefusals(t *testing.T) {
	e := func(scope, kv string) string { return scope + "\x00file:f\x00" + kv }
	cases := []struct {
		rec  string
		code string
	}{
		{e("local", "include.path\nx"), CodeGitInclude},
		{e("worktree", "includeif.gitdir:**/x.path\ny"), CodeGitInclude},
		{e("local", "filter.a=b.smudge\nx"), CodeGitConfigName},
		{e("global", "hook.c=d.command\nx"), CodeGitConfigName},
		{e("local", "filter..clean\nx"), CodeGitConfigName},
		{e("local", "core.worktree\n/x"), CodeGitConfigUnsafe},
		{e("local", "core.bare"), CodeGitConfigUnsafe},
		{e("local", "core.bare\n1"), CodeGitConfigUnsafe},
		{e("local", "core.bare\nmaybe"), CodeGitConfigUnsafe},
		{e("local", "extensions.refstorage\nreftable"), CodeGitConfigUnsafe},
		{e("local", "extensions.partialclone\norigin"), CodeGitPartialClone},
		{e("local", "remote.origin.promisor"), CodeGitPartialClone},
		{e("local", "remote.origin.promisor\n2"), CodeGitPartialClone},
		{e("local", "remote.origin.promisor\nsure"), CodeGitPartialClone},
		{e("command", "core.hookspath\n/x"), CodeGitConfig},
	}
	for _, c := range cases {
		es, err := parseListing([]byte(c.rec + "\x00"))
		if err != nil {
			t.Fatalf("%q: %v", c.rec, err)
		}
		_, err = analyze(es, "/hooks")
		var r *SafeRefusal
		if !errors.As(err, &r) || r.Code != c.code || len(r.Keys) != 1 {
			t.Errorf("%q: %v, want %s", c.rec, err, c.code)
		}
	}
	ok := []string{
		e("local", "core.bare\nfalse"), e("local", "core.bare\n"), e("global", "include.path\n~/x"),
		e("system", "includeif.gitdir:~/w/.path\nx"), e("local", "hook.jobs\n4"), e("local", "remote.origin.promisor\nfalse"),
		e("local", "extensions.refstorage\nfiles"), e("global", "core.worktree\n/x"),
		e("local", "filter.lfs.process\ngit-lfs filter-process"), e("local", "hook.My.Hook.command\nx"),
	}
	es, err := parseListing([]byte(strings.Join(ok, "\x00") + "\x00"))
	if err != nil {
		t.Fatal(err)
	}
	a, err := analyze(es, "/hooks")
	if err != nil {
		t.Fatalf("an ordinary listing was refused: %v", err)
	}
	for _, want := range []string{"core.hooksPath=/hooks", "filter.lfs.smudge=", "filter.lfs.clean=", "filter.lfs.process=",
		"filter.lfs.required=false", "hook.My.Hook.enabled=false"} {
		if !slices.Contains(a.overrides, want) {
			t.Errorf("-c list lacks %s", want)
		}
	}
}

func TestCheckArgs(t *testing.T) {
	for _, args := range [][]string{
		{}, {"add", "-A"}, {"worktree", "add"}, {"show", "HEAD"}, {"fetch"}, {"st"}, {"mergetool"}, {"difftool"},
		{"help", "-w"}, {"instaweb"}, {"send-email"}, {"upload-pack", "."}, {"submodule", "update"}, {"gc"},
		{"log", "--show-signature"}, {"log", "--format=%G?"}, {"rev-list", "--format=%GS", "HEAD"},
		{"for-each-ref", "--format=%(signature)"}, {"log", "--format=%(trailers)"}, {"diff", "--ext-diff"},
		{"diff", "--textconv"}, {"diff", "--output=/tmp/x"}, {"cat-file", "--filters", "HEAD:a"},
		{"cat-file", "--textconv", "HEAD:a"}, {"cat-file", "--path=a", "x"}, {"ls-files", "--recurse-submodules"},
		{"status", "--ignore-submodules=none"}, {"status", "-v"}, {"diff", "--no-index", "a", "b"}, {"diff", "-O"},
		// Re-review 3, finding 1: log needs exactly one of agentflow's formats.
		{"log", "-1"}, {"log", "-p", "-z"}, {"log", "-1", "--format=%h", "--format=%B"}, {"log", "--", "--format=%h"},
	} {
		if err := checkArgs(args); err == nil {
			t.Errorf("accepted %q", args)
		}
	}
	for _, args := range [][]string{
		{"status", "--porcelain=v1", "-z"}, {"rev-parse", "--path-format=absolute", "--git-common-dir"},
		{"log", "-z", "--format=%h %s", "main"}, {"cat-file", "blob", "HEAD:a"}, {"ls-tree", "-r", "-z", "HEAD"},
		{"rev-list", "--count", "HEAD"}, {"for-each-ref", "--format=%(refname)"}, {"diff", "--stat", "HEAD", "--", "-v"},
		// Lane 9.3's calls (integration amendment).
		{"rev-parse", "--show-toplevel"}, {"rev-parse", "--verify", "HEAD^{commit}"}, {"rev-parse", "--abbrev-ref", "HEAD"},
		{"status", "--porcelain=v1", "-z", "--ignore-submodules=all"}, {"ls-files", "-s", "-z"}, {"ls-tree", "-r", "-z", "0123"},
		{"ls-files", "-v", "-s", "-z"}, {"log", "-p", "-1", "--format=%h %s"},
		{"log", "-z", "--format=%h %s", "refs/heads/b", "HEAD", "--not", "--exclude=b", "--branches", "--remotes", "--"},
	} {
		if err := checkArgs(args); err != nil {
			t.Errorf("refused %q: %v", args, err)
		}
	}
}

func TestGitBool(t *testing.T) {
	for v, want := range map[string]bool{"true": true, "Yes": true, "on": true, "1": true, "-1": true, "0x10": true,
		"false": false, "no": false, "OFF": false, "0": false, "": false} {
		got, known := gitBool(cfgEntry{HasValue: true, Value: v})
		if !known || got != want {
			t.Errorf("%q: %v %v", v, got, known)
		}
	}
	if got, known := gitBool(cfgEntry{}); !got || !known {
		t.Error("a key with no value is true")
	}
	if _, known := gitBool(cfgEntry{HasValue: true, Value: "maybe"}); known {
		t.Error("maybe is not a boolean")
	}
}

// Apple's git lists its own installation file with scope "unknown". It is
// accepted only from that git's own file, and read like system scope: its
// filters are still switched off. Any other unknown origin refuses.
func TestParseListingAppleInstallFile(t *testing.T) {
	inst := "/Applications/Xcode.app/Contents/Developer/usr/share/git-core/gitconfig"
	out := listingBytes("unknown", "file:"+inst, "credential.helper\nosxkeychain",
		"unknown", "file:"+inst, "filter.lfs.smudge\ngit-lfs smudge", "local", "file:.git/config", "core.bare\nfalse")
	es, err := parseListing(out, inst)
	if err != nil || len(es) != 3 {
		t.Fatalf("Apple's install file: %v %v", es, err)
	}
	a, err := analyze(es, "/h")
	if err != nil || !slices.Contains(a.overrides, "filter.lfs.smudge=") {
		t.Fatalf("its filter is not switched off: %v %q", err, a.overrides)
	}
	for name, origin := range map[string]string{
		"another file": "file:/tmp/evil/gitconfig",
		"no install":   "file:" + inst,
		"blob":         "blob:deadbeef",
	} {
		files := []string{inst}
		if name == "no install" {
			files = nil
		}
		if _, err := parseListing(listingBytes("unknown", origin, "core.pager\nx"), files...); err == nil {
			t.Errorf("%s: an unknown scope from %s was accepted", name, origin)
		}
	}
	if _, err := analyze([]cfgEntry{{Scope: "unknown", Origin: "file:" + inst, Key: "include.path", Value: "x", HasValue: true}}, "/h"); err != nil {
		t.Errorf("an install-file include is not local: %v", err)
	}
}
