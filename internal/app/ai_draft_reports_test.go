package app

import (
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

const (
	reportJiraConfig   = "  provider: jira\n  settings: {site: https://tasks.example, projects: [PLAT, SIDE, MANY]}\n"
	reportIssuesConfig = "  provider: github-issues\n"
	reportNoTasks      = "  provider: none\n"
)

// reportClock fixes the report windows at 15:00 local on a day long enough
// ago that no commit of newRepo falls before it.
func reportClock(t *testing.T) time.Time {
	t.Helper()
	year, month, day := time.Now().AddDate(0, 0, 30).Date()
	now := time.Date(year, month, day, 15, 0, 0, 0, time.Local)
	old := reportNow
	reportNow = func() time.Time { return now }
	t.Cleanup(func() { reportNow = old })
	return now
}

// reportCommitAt makes an empty commit by email at the given time.
func reportCommitAt(t *testing.T, dir string, at time.Time, email string, message ...string) {
	t.Helper()
	args := []string{"-c", "user.name=Someone", "-c", "user.email=" + email, "commit", "-q", "--allow-empty"}
	for _, m := range message {
		args = append(args, "-m", m)
	}
	cmd := exec.CommandContext(t.Context(), "git", args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "GIT_COMMITTER_DATE="+at.Format(time.RFC3339), "GIT_AUTHOR_DATE="+at.Format(time.RFC3339))
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("git commit: %v: %s", err, out)
	}
}

// reportFixture is newRepo (whose own commits are before every window) with
// this task configuration, the remote origin when it is set, and every HTTP
// request answered by serve.
func reportFixture(t *testing.T, tasks, origin string, serve func(w http.ResponseWriter, r *http.Request)) (*App, string) {
	t.Helper()
	dir := newRepo(t)
	t.Setenv("GIT_CONFIG_GLOBAL", os.DevNull)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	if err := os.Mkdir(filepath.Join(dir, ".agentflow"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, ".agentflow", "config.yml"), []byte("task_management:\n"+tasks), 0o600); err != nil {
		t.Fatal(err)
	}
	if origin != "" {
		docsGit(t, dir, "remote", "add", "origin", origin)
	}
	t.Setenv("JIRA_USER", "dev")
	t.Setenv("JIRA_TOKEN", "fixture")
	// With a token set, building a GitHub client caches it in a.ghc and
	// looks for no gh.
	t.Setenv("GH_TOKEN", "fixture")
	transport := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = transport })
	http.DefaultTransport = docsPRTransport{http.HandlerFunc(serve)}
	a, err := Open(t.Context(), dir, "test")
	if err != nil {
		t.Fatal(err)
	}
	return a, dir
}

func reportOffline(t *testing.T) func(http.ResponseWriter, *http.Request) {
	return func(w http.ResponseWriter, r *http.Request) {
		t.Errorf("unexpected request %s %s", r.Method, r.URL)
		w.WriteHeader(http.StatusNotFound)
	}
}

// Every GitHub search is of origin, also in a fork, and only the tasks named
// by its own commits and branch name are asked for, of the projects it lists
// (R11).
func TestReportScopedToRepository(t *testing.T) {
	now := reportClock(t)
	var requests []string
	a, dir := reportFixture(t, reportJiraConfig, "git@github.com:team/app.git", func(w http.ResponseWriter, r *http.Request) {
		requests = append(requests, r.Method+" "+r.URL.Host+r.URL.Path)
		switch {
		case r.URL.Host == "api.github.com" && r.URL.Path == "/user":
			fmt.Fprint(w, `{"login":"me"}`)
		case r.URL.Host == "api.github.com" && r.URL.Path == "/search/issues":
			q := r.URL.Query().Get("q")
			if !strings.HasPrefix(q, "repo:team/app ") || strings.Count(q, "repo:") != 1 {
				t.Errorf("a search outside the repository: %q", q)
			}
			if strings.Contains(q, "reviewed-by:me -author:me") {
				fmt.Fprint(w, `{"items":[{"title":"docs: theirs","state":"open"}]}`)
				return
			}
			fmt.Fprint(w, `{"items":[{"title":"feat: mine","state":"open"}]}`)
		case r.URL.Host == "tasks.example" && strings.HasPrefix(r.URL.Path, "/rest/api/3/issue/"):
			key := strings.TrimPrefix(r.URL.Path, "/rest/api/3/issue/")
			fmt.Fprintf(w, `{"key":%q,"fields":{"summary":"Title of %s","status":{"name":"Doing"}}}`, key, key)
		default:
			t.Errorf("unexpected request %s %s", r.Method, r.URL)
			w.WriteHeader(http.StatusNotFound)
		}
	})
	// A pull request would go upstream; the search is still of origin.
	docsGit(t, dir, "remote", "add", "upstream", "git@github.com:other/app.git")
	const me = "dev@example.com"
	// Before the window, someone else's (one address holds the other), on a
	// remote-tracking ref only, then the author's own on two branches.
	reportCommitAt(t, dir, now.Add(-30*24*time.Hour), me, "feat(OLD-1): long ago")
	reportCommitAt(t, dir, now.Add(-5*time.Hour), "x"+me, "feat(THEIRS-2): not mine")
	docsGit(t, dir, "switch", "-q", "-c", "elsewhere")
	reportCommitAt(t, dir, now.Add(-4*time.Hour), me, "feat(REMOTE-3): fetched, on no local branch")
	docsGit(t, dir, "update-ref", "refs/remotes/origin/elsewhere", "HEAD")
	docsGit(t, dir, "switch", "-q", "PLAT-1-quota")
	docsGit(t, dir, "branch", "-q", "-D", "elsewhere")
	docsGit(t, dir, "switch", "-q", "-c", "side")
	reportCommitAt(t, dir, now.Add(-3*time.Hour), me, "fix(SIDE-4): on another branch", "Signed-off-by: Dev <"+me+">")
	docsGit(t, dir, "switch", "-q", "PLAT-1-quota")
	reportCommitAt(t, dir, now.Add(-2*time.Hour), me, "feat: no key in the subject", "Refs PLAT-5 and OTHER-6, in UTF-8.")

	d, err := a.ReportDraftContext(t.Context(), 24*time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"feat: no key in the subject", "fix(SIDE-4): on another branch"}; !slices.Equal(d.Subjects, want) {
		t.Errorf("subjects %q, want %q", d.Subjects, want)
	}
	if !slices.Equal(d.PRs, []string{"feat: mine (open)"}) || !slices.Equal(d.Reviewed, []string{"docs: theirs"}) {
		t.Errorf("pulls %q, reviewed %q", d.PRs, d.Reviewed)
	}
	want := []ReportTask{{Key: "PLAT-1", Title: "Title of PLAT-1", Status: "Doing"}, {Key: "PLAT-5", Title: "Title of PLAT-5", Status: "Doing"},
		{Key: "SIDE-4", Title: "Title of SIDE-4", Status: "Doing"}}
	if !slices.Equal(d.Tasks, want) {
		t.Errorf("tasks %+v", d.Tasks)
	}
	for _, r := range requests {
		if strings.Contains(r, "/rest/api/3/issue/") && !slices.ContainsFunc(want, func(task ReportTask) bool { return strings.HasSuffix(r, "/"+task.Key) }) {
			t.Errorf("asked for a task no commit or branch names: %s", r)
		}
	}
}

// A GitHub issue of another repository is not read, even when a commit here
// names it.
func TestReportOwnIssuesOnly(t *testing.T) {
	now := reportClock(t)
	a, dir := reportFixture(t, reportIssuesConfig, "git@github.com:team/app.git", func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/user":
			fmt.Fprint(w, `{"login":"me"}`)
		case r.URL.Path == "/search/issues":
			fmt.Fprint(w, `{"items":[]}`)
		case strings.HasPrefix(r.URL.Path, "/repos/team/app/"):
			if r.URL.Path == "/repos/team/app/issues/5" {
				fmt.Fprint(w, `{"number":5,"title":"Our task","state":"open","html_url":"https://github.com/team/app/issues/5"}`)
				return
			}
			fmt.Fprint(w, `[]`)
		default:
			body, _ := io.ReadAll(r.Body)
			if strings.Contains(r.URL.String()+string(body), "other") {
				t.Errorf("read another repository: %s %s %s", r.Method, r.URL, body)
			}
			w.WriteHeader(http.StatusNotFound)
		}
	})
	reportCommitAt(t, dir, now.Add(-time.Hour), "dev@example.com", "feat: both", "Task-Ref: github-issues/other%2Fsecret/9\nTask-Ref: github-issues/team%2Fapp/5")
	d, err := a.ReportDraftContext(t.Context(), 24*time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	if len(d.Tasks) != 1 || d.Tasks[0].Key != "team/app#5" || d.Tasks[0].Title != "Our task" {
		t.Errorf("tasks %+v", d.Tasks)
	}
}

// Without a GitHub origin nothing is read from GitHub: no request, and no
// client, so no gh is looked up (R11).
func TestReportGatherOffline(t *testing.T) {
	// A configured issue repository resolves without any remote.
	const configured = reportIssuesConfig + "  settings: {repository: team/app}\n"
	for name, c := range map[string]struct{ tasks, origin, other string }{
		"no origin, no task provider":            {reportNoTasks, "", ""},
		"no origin, GitHub issues":               {reportIssuesConfig, "", ""},
		"another host, no task provider":         {reportNoTasks, "git@gitlab.example:team/app.git", ""},
		"another host, GitHub issues":            {reportIssuesConfig, "https://gitlab.example/team/app.git", ""},
		"no origin, a named issue repository":    {configured, "", ""},
		"another host, a named issue repository": {configured, "git@gitlab.example:team/app.git", ""},
		"only another remote is on GitHub":       {configured, "", "git@github.com:team/app.git"},
		"no origin, file tasks":                  {"  provider: filesystem\n", "", ""},
		"no origin, Jira without a site":         {"  provider: jira\n", "", ""},
	} {
		t.Run(name, func(t *testing.T) {
			now := reportClock(t)
			a, dir := reportFixture(t, c.tasks, c.origin, reportOffline(t))
			if c.other != "" {
				docsGit(t, dir, "remote", "add", "mirror", c.other)
			}
			reportCommitAt(t, dir, now.Add(-time.Hour), "dev@example.com", "feat(PLAT-1): offline", "Task-Ref: github-issues/team%2Fapp/5")
			d, err := a.ReportDraftContext(t.Context(), 24*time.Hour)
			if err != nil {
				t.Fatal(err)
			}
			if len(d.Subjects) != 1 || d.PRs != nil || d.Reviewed != nil || d.Tasks != nil {
				t.Errorf("draft %+v", d)
			}
			if _, err := a.EODDraftContext(t.Context(), 0); err == nil || draftRefusal(t, err) != "eod_unsupported" {
				t.Errorf("eod: %v", err)
			}
			if a.ghc != nil {
				t.Error("a GitHub client was built")
			}
		})
	}
	t.Run("end-of-day notes read no provider", func(t *testing.T) {
		now := reportClock(t)
		a, dir := reportFixture(t, reportJiraConfig, "git@github.com:team/app.git", reportOffline(t))
		reportCommitAt(t, dir, now.Add(-time.Hour), "dev@example.com", "feat(PLAT-1): offline")
		if _, err := a.EODDraftContext(t.Context(), 0); err != nil {
			t.Fatal(err)
		}
		if a.ghc != nil || a.jira != nil {
			t.Error("a provider client was built")
		}
	})
}

// A .mailmap neither makes another person's commits the author's nor hides
// the author's own.
func TestReportIgnoresMailmap(t *testing.T) {
	now := reportClock(t)
	a, dir := reportFixture(t, reportNoTasks, "", reportOffline(t))
	mailmap := "Dev <dev@example.com> <other@example.com>\nElse <else@example.com> <dev@example.com>\n"
	if err := os.WriteFile(filepath.Join(dir, ".mailmap"), []byte(mailmap), 0o600); err != nil {
		t.Fatal(err)
	}
	docsGit(t, dir, "config", "log.mailmap", "true")
	reportCommitAt(t, dir, now.Add(-2*time.Hour), "dev@example.com", "feat: mine")
	reportCommitAt(t, dir, now.Add(-time.Hour), "other@example.com", "feat: theirs")
	d, err := a.ReportDraftContext(t.Context(), 24*time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"feat: mine"}; !slices.Equal(d.Subjects, want) {
		t.Errorf("subjects %q, want %q", d.Subjects, want)
	}
}

// Of the Asana projects a repository maps, a report reads only its own.
func TestReportOwnAsanaProjectOnly(t *testing.T) {
	now := reportClock(t)
	t.Setenv("ASANA_ACCESS_TOKEN", "fixture")
	const config = "  provider: asana\n  settings: {project: \"10\", transitions: {\"20\": {pr.opened: \"22\"}}}\n"
	a, dir := reportFixture(t, config, "", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/1.0/tasks/101" {
			t.Errorf("unexpected request %s %s", r.Method, r.URL)
			w.WriteHeader(http.StatusNotFound)
			return
		}
		fmt.Fprint(w, `{"data":{"gid":"101","name":"Ours","completed":false,"memberships":[{"project":{"gid":"10"},"section":{"gid":"11","name":"Ready"}}]}}`)
	})
	reportCommitAt(t, dir, now.Add(-time.Hour), "dev@example.com", "feat: both", "Task-Ref: asana/20/102\nTask-Ref: asana/10/101")
	d, err := a.ReportDraftContext(t.Context(), 24*time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	if want := []ReportTask{{Key: "asana/10/101", Title: "Ours", Status: "Ready"}}; !slices.Equal(d.Tasks, want) {
		t.Errorf("tasks %+v, want %+v", d.Tasks, want)
	}
}

func TestEODDraftContext(t *testing.T) {
	now := reportClock(t)
	a, dir := reportFixture(t, reportJiraConfig, "", reportOffline(t))
	const me = "dev@example.com"
	code := func(since time.Duration) string {
		t.Helper()
		_, err := a.EODDraftContext(t.Context(), since)
		if err == nil {
			return ""
		}
		return draftRefusal(t, err)
	}
	// 15 hours before 15:00 is midnight.
	reportCommitAt(t, dir, now.Add(-16*time.Hour), me, "feat(PLAT-9): yesterday evening")
	if got := code(0); got != "nothing_to_draft" {
		t.Errorf("no commit today: %q", got)
	}
	reportCommitAt(t, dir, now.Add(-14*time.Hour), me, "chore: no task of ours named, OTHER-3 in UTF-8")
	if got := code(0); got != "no_task" {
		t.Errorf("no task today: %q", got)
	}
	reportCommitAt(t, dir, now.Add(-3*time.Hour), me, "feat(PLAT-2): first", "Co-authored-by: A <a@example.com>")
	reportCommitAt(t, dir, now.Add(-2*time.Hour), me, "fix(PLAT-1): second, also PLAT-2")
	d, err := a.EODDraftContext(t.Context(), 0)
	if err != nil {
		t.Fatal(err)
	}
	want := []EODTask{
		{Key: "PLAT-1", Subjects: []string{"fix(PLAT-1): second, also PLAT-2"}},
		{Key: "PLAT-2", Subjects: []string{"fix(PLAT-1): second, also PLAT-2", "feat(PLAT-2): first"}},
	}
	if len(d.Tasks) != len(want) {
		t.Fatalf("tasks %+v", d.Tasks)
	}
	for i := range want {
		if d.Tasks[i].Key != want[i].Key || !slices.Equal(d.Tasks[i].Subjects, want[i].Subjects) {
			t.Errorf("task %d: %+v", i, d.Tasks[i])
		}
	}
	// since reaches further back.
	if d, err = a.EODDraftContext(t.Context(), 20*time.Hour); err != nil || len(d.Tasks) != 3 {
		t.Errorf("since 20h: %+v %v", d, err)
	}
	// Past ten tasks, those worked on longest ago are left out.
	for i := range 12 {
		reportCommitAt(t, dir, now.Add(-time.Hour+time.Duration(i)*time.Minute), me, fmt.Sprintf("feat(MANY-%d): one", i+10))
	}
	d, err = a.EODDraftContext(t.Context(), 0)
	if err != nil || len(d.Tasks) != 10 || d.Tasks[0].Key != "MANY-12" || d.Tasks[9].Key != "MANY-21" {
		t.Errorf("ten tasks: %+v %v", d, err)
	}
	// With no user.email, the commits of an author with no address are not
	// taken for the person's.
	reportCommitAt(t, dir, now.Add(-30*time.Minute), "", "feat(PLAT-8): nobody's")
	docsGit(t, dir, "config", "user.email", "")
	if got := code(0); got != "nothing_to_draft" {
		t.Errorf("no user.email: %q", got)
	}
	// A repository that cannot post the notes is refused first.
	other, _ := reportFixture(t, reportNoTasks, "", reportOffline(t))
	if _, err := other.EODDraftContext(t.Context(), 0); err == nil || draftRefusal(t, err) != "eod_unsupported" {
		t.Errorf("not Jira: %v", err)
	}
}
