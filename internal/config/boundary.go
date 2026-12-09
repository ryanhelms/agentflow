package config

import (
	"fmt"
	"path"
	"slices"
	"strings"
	"time"
)

// Boundary action classes. Each one must be listed in a boundary.allow entry;
// none implies another. See docs/repo-boundary.md.
const (
	// BoundaryLocal covers git writes to the target's checkout: fetch and
	// worktree add/remove anywhere, every other write only in a linked worktree.
	BoundaryLocal = "local"
	// BoundaryRemote covers git push and gh writes such as pr create and pr merge.
	BoundaryRemote = "remote"
	// BoundaryRelease covers gh release, tag pushes and the releases API.
	BoundaryRelease = "release"
)

// DefaultCheckoutPatternHint is the placeholder of worktree.checkout_patterns.
const DefaultCheckoutPatternHint = "~/GitHub/{owner}/{name}"

// BoundaryClasses are the action classes a boundary.allow entry may list.
var BoundaryClasses = []string{BoundaryLocal, BoundaryRemote, BoundaryRelease}

// UserBoundary is the personal boundary section: deliberate exceptions to
// "one session, one repository". Only ~/.agentflow/config.yml has it: a
// repository's configuration never widens another repository's boundary.
type UserBoundary struct {
	// Allow lists the repositories a session's home may also change.
	Allow []BoundaryAllow `yaml:"allow,omitempty"`
	// FetchIsRead treats `git fetch` into another repository as a read when it
	// writes no local branch. Off by default.
	FetchIsRead bool `yaml:"fetch_is_read,omitempty"`
}

// BoundaryAllow lets sessions whose home is From change To, for the listed
// action classes, until Expires.
type BoundaryAllow struct {
	// From is the home repository as owner/name, or "*" for any home.
	From string `yaml:"from" json:"from"`
	// To is the target repository as owner/name. Wildcards are refused.
	To string `yaml:"to" json:"to"`
	// Actions lists the classes: local, remote, release.
	Actions []string `yaml:"actions" json:"actions"`
	// Expires is the last day (YYYY-MM-DD, local time) the entry applies. Required with from "*".
	Expires string `yaml:"expires,omitempty" json:"expires,omitempty"`
}

// ValidateBoundary checks the personal boundary section.
func ValidateBoundary(b UserBoundary) error {
	for i, a := range b.Allow {
		at := fmt.Sprintf("boundary.allow[%d]", i)
		from, to := strings.ToLower(strings.TrimSpace(a.From)), strings.ToLower(strings.TrimSpace(a.To))
		if from != "*" && !isSlug(from) {
			return fmt.Errorf("%s.from must be owner/name or \"*\", not %q", at, a.From)
		}
		if !isSlug(to) {
			return fmt.Errorf("%s.to must be one repository as owner/name, not %q: wildcards are not allowed", at, a.To)
		}
		if from == to {
			return fmt.Errorf("%s: from and to are the same repository", at)
		}
		if len(a.Actions) == 0 {
			return fmt.Errorf("%s.actions must list at least one of %s", at, strings.Join(BoundaryClasses, ", "))
		}
		for _, c := range a.Actions {
			if !slices.Contains(BoundaryClasses, c) {
				return fmt.Errorf("%s.actions: %q is not one of %s", at, c, strings.Join(BoundaryClasses, ", "))
			}
		}
		if a.Expires != "" {
			if _, err := time.ParseInLocation(time.DateOnly, a.Expires, time.Local); err != nil {
				return fmt.Errorf("%s.expires must be a date like 2026-12-31, not %q", at, a.Expires)
			}
		} else if from == "*" {
			return fmt.Errorf("%s: an entry with from \"*\" needs an expires date", at)
		}
	}
	return nil
}

// isSlug reports whether s is a plain owner/name without wildcards.
func isSlug(s string) bool {
	owner, name, ok := strings.Cut(s, "/")
	return ok && owner != "" && name != "" && !strings.ContainsAny(s, "*?[]\\ ") && !strings.Contains(name, "/")
}

// Expired reports whether the entry no longer applies at now. An entry
// applies through the whole of its expires day, in local time.
func (a BoundaryAllow) Expired(now time.Time) bool {
	if a.Expires == "" {
		return false
	}
	day, err := time.ParseInLocation(time.DateOnly, a.Expires, time.Local)
	if err != nil {
		return true
	}
	return !now.Before(day.AddDate(0, 0, 1))
}

// Covers reports whether the entry lets home change target with class at now.
// home and target are owner/name; an unknown home ("") matches only "*".
func (a BoundaryAllow) Covers(home, target, class string, now time.Time) bool {
	from, to := strings.ToLower(a.From), strings.ToLower(a.To)
	home, target = strings.ToLower(home), strings.ToLower(target)
	if target == "" || to != target || (from != "*" && from != home) {
		return false
	}
	return slices.Contains(a.Actions, class) && !a.Expired(now)
}

// BoundaryAllows reports whether the personal settings let home change target
// with every one of classes at now, and returns the entry that does.
func BoundaryAllows(u *User, home, target string, now time.Time, classes ...string) (BoundaryAllow, bool) {
	if u == nil || len(classes) == 0 {
		return BoundaryAllow{}, false
	}
	for _, a := range u.Boundary.Allow {
		if !slices.ContainsFunc(classes, func(c string) bool { return !a.Covers(home, target, c, now) }) {
			return a, true
		}
	}
	return BoundaryAllow{}, false
}

// ActiveAllowances returns the entries that apply to home at now (all homes when home is "").
func ActiveAllowances(u *User, home string, now time.Time) []BoundaryAllow {
	if u == nil {
		return nil
	}
	var out []BoundaryAllow
	for _, a := range u.Boundary.Allow {
		from := strings.ToLower(a.From)
		if a.Expired(now) || (home != "" && from != "*" && from != strings.ToLower(home)) {
			continue
		}
		out = append(out, a)
	}
	return out
}

// AllowHint is the boundary.allow entry that would let home change target
// with class, as YAML for ~/.agentflow/config.yml.
func AllowHint(home, target, class string) string {
	if home == "" {
		home = "OWNER/NAME"
	}
	return fmt.Sprintf("boundary:\n  allow:\n    - from: %s\n      to: %s\n      actions: [%s]\n      expires: %s",
		home, target, class, time.Now().AddDate(0, 0, 7).Format(time.DateOnly))
}

// UserCommit is the personal commit section.
type UserCommit struct {
	// Authors sets the commit identity per repository. The first entry whose
	// match fits the repository's owner/name applies.
	Authors []CommitAuthor `yaml:"authors,omitempty"`
}

// CommitAuthor is the identity commits in matching repositories must use.
type CommitAuthor struct {
	// Match is an owner/name glob: "owner/name", "owner/*" or "*".
	Match string `yaml:"match" json:"match"`
	Name  string `yaml:"name,omitempty" json:"name,omitempty"`
	Email string `yaml:"email,omitempty" json:"email,omitempty"`
	// ForbidEmails are e-mail globs a commit's author or committer must not match.
	ForbidEmails []string `yaml:"forbid_emails,omitempty" json:"forbid_emails,omitempty"`
}

// ValidateCommitAuthors checks commit.authors.
func ValidateCommitAuthors(c UserCommit) error {
	for i, a := range c.Authors {
		at := fmt.Sprintf("commit.authors[%d]", i)
		if a.Match == "" {
			return fmt.Errorf("%s.match must name repositories: owner/name, owner/* or *", at)
		}
		if _, err := path.Match(strings.ToLower(a.Match), "x/y"); err != nil {
			return fmt.Errorf("%s.match: %w", at, err)
		}
		if a.Name == "" && a.Email == "" && len(a.ForbidEmails) == 0 {
			return fmt.Errorf("%s needs a name, an email or forbid_emails", at)
		}
		if a.Email != "" && !strings.Contains(a.Email, "@") {
			return fmt.Errorf("%s.email %q is not an e-mail address", at, a.Email)
		}
		for _, f := range a.ForbidEmails {
			if _, err := path.Match(strings.ToLower(f), "a@b"); err != nil {
				return fmt.Errorf("%s.forbid_emails: %w", at, err)
			}
		}
	}
	return nil
}

// CommitAuthorFor returns the commit.authors entry for the repository slug
// (owner/name), or false.
func CommitAuthorFor(u *User, slug string) (CommitAuthor, bool) {
	if u == nil || slug == "" {
		return CommitAuthor{}, false
	}
	slug = strings.ToLower(slug)
	for _, a := range u.Commit.Authors {
		if ok, _ := path.Match(strings.ToLower(a.Match), slug); ok {
			return a, true
		}
	}
	return CommitAuthor{}, false
}

// Forbids reports whether email matches one of the entry's forbid_emails.
func (a CommitAuthor) Forbids(email string) (string, bool) {
	email = strings.ToLower(strings.TrimSpace(email))
	for _, f := range a.ForbidEmails {
		if ok, _ := path.Match(strings.ToLower(f), email); ok {
			return f, true
		}
	}
	return "", false
}

// CommitIdentityEnv returns the GIT_AUTHOR_* and GIT_COMMITTER_* variables
// that make a commit in the repository slug use its commit.authors identity,
// or nil. agentflow commit sets them.
func CommitIdentityEnv(u *User, slug string) []string {
	a, ok := CommitAuthorFor(u, slug)
	if !ok {
		return nil
	}
	var env []string
	if a.Name != "" {
		env = append(env, "GIT_AUTHOR_NAME="+a.Name, "GIT_COMMITTER_NAME="+a.Name)
	}
	if a.Email != "" {
		env = append(env, "GIT_AUTHOR_EMAIL="+a.Email, "GIT_COMMITTER_EMAIL="+a.Email)
	}
	return env
}

// LoadAccountUser reads config.yml of the OS account's own agentflow home
// (AccountAgentflowHome), whatever AGENTFLOW_HOME, DEVFLOW_HOME or HOME say.
// The boundary allowances and the commit identity come only from there: a
// repository's environment can set those variables, and must never widen
// its own or another repository's boundary.
func LoadAccountUser() (*User, error) {
	home, err := AccountAgentflowHome()
	if err != nil {
		return nil, err
	}
	return LoadUserAt(home)
}
