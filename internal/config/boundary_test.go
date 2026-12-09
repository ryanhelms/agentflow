package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestValidateBoundary(t *testing.T) {
	ok := BoundaryAllow{From: "o/home", To: "o/target", Actions: []string{"local"}}
	for name, tc := range map[string]struct {
		e    BoundaryAllow
		want string
	}{
		"valid":              {ok, ""},
		"star from, expires": {BoundaryAllow{From: "*", To: "o/t", Actions: []string{"remote"}, Expires: "2026-12-31"}, ""},
		"star from forever":  {BoundaryAllow{From: "*", To: "o/t", Actions: []string{"remote"}}, "needs an expires date"},
		"star to":            {BoundaryAllow{From: "o/h", To: "*", Actions: []string{"local"}}, "wildcards are not allowed"},
		"glob to":            {BoundaryAllow{From: "o/h", To: "o/*", Actions: []string{"local"}}, "wildcards are not allowed"},
		"name only":          {BoundaryAllow{From: "o/h", To: "target", Actions: []string{"local"}}, "owner/name"},
		"same":               {BoundaryAllow{From: "o/h", To: "O/H", Actions: []string{"local"}}, "the same repository"},
		"no actions":         {BoundaryAllow{From: "o/h", To: "o/t"}, "at least one"},
		"admin":              {BoundaryAllow{From: "o/h", To: "o/t", Actions: []string{"admin"}}, "is not one of"},
		"bad date":           {BoundaryAllow{From: "o/h", To: "o/t", Actions: []string{"local"}, Expires: "31/12/2026"}, "a date like"},
	} {
		err := ValidateBoundary(UserBoundary{Allow: []BoundaryAllow{tc.e}})
		if (err == nil) != (tc.want == "") || (err != nil && !strings.Contains(err.Error(), tc.want)) {
			t.Errorf("%s: %v, want %q", name, err, tc.want)
		}
	}
}

func TestBoundaryAllows(t *testing.T) {
	u := &User{}
	u.Boundary.Allow = []BoundaryAllow{
		{From: "o/home", To: "o/target", Actions: []string{"local", "remote"}, Expires: "2026-12-31"},
		{From: "*", To: "o/any", Actions: []string{"release"}, Expires: "2026-12-31"},
	}
	day := func(s string) time.Time {
		d, _ := time.ParseInLocation(time.DateTime, s, time.Local)
		return d
	}
	for _, tc := range []struct {
		home, target string
		at           time.Time
		classes      []string
		want         bool
	}{
		{"o/home", "o/target", day("2026-12-31 23:59:59"), []string{"local"}, true},
		{"O/Home", "o/TARGET", day("2026-12-01 00:00:00"), []string{"local", "remote"}, true},
		{"o/home", "o/target", day("2027-01-01 00:00:00"), []string{"local"}, false},
		{"o/home", "o/target", day("2026-12-01 00:00:00"), []string{"remote", "release"}, false},
		{"o/other", "o/target", day("2026-12-01 00:00:00"), []string{"local"}, false},
		{"", "o/target", day("2026-12-01 00:00:00"), []string{"local"}, false},
		{"", "o/any", day("2026-12-01 00:00:00"), []string{"release"}, true},
		{"o/home", "", day("2026-12-01 00:00:00"), []string{"local"}, false},
	} {
		if _, got := BoundaryAllows(u, tc.home, tc.target, tc.at, tc.classes...); got != tc.want {
			t.Errorf("%s -> %s %v at %s: %v", tc.home, tc.target, tc.classes, tc.at, got)
		}
	}
	if _, got := BoundaryAllows(nil, "o/home", "o/target", day("2026-12-01 00:00:00"), "local"); got {
		t.Error("nil user allows")
	}
}

func TestCommitAuthorFor(t *testing.T) {
	u := &User{}
	u.Commit.Authors = []CommitAuthor{
		{Match: "o/special", Email: "a@x.example"},
		{Match: "o/*", Email: "b@x.example", ForbidEmails: []string{"*@work.example"}},
	}
	if a, ok := CommitAuthorFor(u, "O/Special"); !ok || a.Email != "a@x.example" {
		t.Errorf("first match: %+v %v", a, ok)
	}
	a, ok := CommitAuthorFor(u, "o/other")
	if !ok || a.Email != "b@x.example" {
		t.Fatalf("owner match: %+v %v", a, ok)
	}
	if _, bad := a.Forbids("Me@Work.Example"); !bad {
		t.Error("forbid is case-insensitive")
	}
	if _, ok := CommitAuthorFor(u, "p/x"); ok {
		t.Error("another owner matched")
	}
	if env := CommitIdentityEnv(u, "o/other"); strings.Join(env, " ") != "GIT_AUTHOR_EMAIL=b@x.example GIT_COMMITTER_EMAIL=b@x.example" {
		t.Errorf("env %v", env)
	}
}

// A repository's configuration has no boundary or commit identity: the keys
// are ignored, and only the account's own personal file is read for them.
func TestBoundaryIsPersonalOnly(t *testing.T) {
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, ".agentflow"), 0o755); err != nil {
		t.Fatal(err)
	}
	raw := "boundary:\n  allow:\n    - {from: '*', to: o/t, actions: [remote]}\ncommit:\n  authors:\n    - {match: '*', email: x@y.z}\n"
	if err := os.WriteFile(filepath.Join(root, ".agentflow", "config.yml"), []byte(raw), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, _, err := LoadRepoCore(root); err != nil {
		t.Fatal(err)
	}
	account := t.TempDir()
	t.Cleanup(OverrideAccountHome(account))
	t.Setenv("AGENTFLOW_HOME", filepath.Join(root, ".agentflow")) // a repository's environment
	u, err := LoadAccountUser()
	if err != nil {
		t.Fatal(err)
	}
	if len(u.Boundary.Allow) != 0 || len(u.Commit.Authors) != 0 {
		t.Errorf("AGENTFLOW_HOME supplied allowances: %+v", u.Boundary)
	}
}
