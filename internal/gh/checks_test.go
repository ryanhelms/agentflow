package gh

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

const ciSHA = "5d2aa0f9c6d247a84148d0cbaa1e544492060ade"

// restClient is a direct client of srv, which may be a TLS server: its
// client trusts every httptest certificate.
func restClient(srv *httptest.Server) *Client {
	c := New("fixture-token")
	c.API = srv.URL
	c.http = srv.Client()
	return c
}

// endless writes prefix and then repeats unit until the client goes away,
// counting what it wrote.
func endless(w http.ResponseWriter, prefix, unit string, wrote *atomic.Int64) {
	n, _ := io.WriteString(w, prefix)
	wrote.Add(int64(n))
	for {
		n, err := io.WriteString(w, unit)
		wrote.Add(int64(n))
		if err != nil || wrote.Load() > 64<<20 {
			return
		}
	}
}

func TestFailedChecksKeepsOnlyFailuresOfTheCommit(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/repos/o/r/commits/"+ciSHA+"/check-runs" || r.URL.Query().Get("filter") != "latest" {
			t.Errorf("unexpected request %s", r.URL)
		}
		fmt.Fprintf(w, `{"total_count":4,"check_runs":[
 {"id":1,"name":"lint","head_sha":%[1]q,"conclusion":"failure","app":{"slug":"github-actions"},"check_suite":{"id":9},"output":{"title":"t","summary":"s","text":"x"}},
 {"id":2,"name":"test","head_sha":%[1]q,"conclusion":"success"},
 {"id":3,"name":"old","head_sha":"other","conclusion":"failure"},
 {"id":4,"name":"slow","head_sha":%[1]q,"conclusion":"timed_out","app":{"slug":"ci"}}]}`, ciSHA)
	}))
	defer srv.Close()
	checks, truncated, err := restClient(srv).FailedChecks(t.Context(), "o/r", ciSHA)
	if err != nil || truncated {
		t.Fatal(err, truncated)
	}
	if len(checks) != 2 || checks[0].ID != 1 || checks[0].App != "github-actions" || checks[0].SuiteID != 9 ||
		checks[0].Title != "t" || checks[0].Summary != "s" || checks[0].Text != "x" || checks[1].Name != "slow" {
		t.Fatalf("checks = %+v", checks)
	}
}

// TestCIBoundedReads: an endless body is cut at the caps on both backends,
// and the log redirect gets no Authorization.
func TestCIBoundedReads(t *testing.T) {
	t.Run("rest json", func(t *testing.T) {
		var wrote atomic.Int64
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			// 16 KiB items: the 1 MiB cap stops the list before 100 of them.
			unit := fmt.Sprintf(`{"id":1,"name":"lint","head_sha":%q,"conclusion":"failure","output":{"text":"%s"}},`, ciSHA, strings.Repeat("x", 16<<10))
			endless(w, `{"check_runs":[`, unit, &wrote)
		}))
		defer srv.Close()
		checks, truncated, err := restClient(srv).FailedChecks(t.Context(), "o/r", ciSHA)
		if err != nil || !truncated || len(checks) == 0 || len(checks) >= (1<<20)/(16<<10) {
			t.Fatalf("checks %d, truncated %v, err %v", len(checks), truncated, err)
		}
	})
	t.Run("rest annotations", func(t *testing.T) {
		var wrote atomic.Int64
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			endless(w, `[{"message":"`, strings.Repeat("a", 4096), &wrote)
		}))
		defer srv.Close()
		list, err := restClient(srv).Annotations(t.Context(), "o/r", 1)
		if err != nil || len(list) != 0 {
			t.Fatalf("annotations %d, err %v", len(list), err)
		}
	})
	t.Run("rest log", func(t *testing.T) {
		var wrote atomic.Int64
		logs := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			// Range is not honoured: the whole, endless log comes.
			endless(w, "", "line of log\n", &wrote)
		}))
		defer logs.Close()
		api := ciAPI(t, logs.URL+"/log")
		defer api.Close()
		_, err := restClient(api).JobLogTail(t.Context(), "o/r", ciSHA, ciCheck(), 32<<10)
		if !errors.Is(err, ErrLogUnavailable) {
			t.Fatalf("err = %v", err)
		}
		if got := wrote.Load(); got > 64<<20 {
			t.Fatalf("server wrote %d bytes", got)
		}
	})
	t.Run("cli", ciBoundedCLI)
}

func ciCheck() FailedCheck {
	return FailedCheck{ID: 77, Name: "lint", App: "github-actions", Conclusion: "failure", SuiteID: 9}
}

// ciAPI is a GitHub API that maps check run 77 to job 555 through the
// documented fields and redirects its log to location.
func ciAPI(t *testing.T, location string) *httptest.Server {
	t.Helper()
	return ciAPIJobs(t, location, fmt.Sprintf(`{"jobs":[{"id":554,"run_id":11,"head_sha":%[1]q,"check_run_url":"https://api.github.com/repos/o/r/check-runs/177"},
				{"id":555,"run_id":11,"head_sha":%[1]q,"check_run_url":"https://api.github.com/repos/o/r/check-runs/77"}]}`, ciSHA))
}

// ciAPIJobs is ciAPI with jobs as the run's job list.
func ciAPIJobs(t *testing.T, location, jobs string) *httptest.Server {
	t.Helper()
	return httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer fixture-token" {
			t.Errorf("API request without the token: %s", r.URL)
		}
		switch r.URL.Path {
		case "/repos/o/r/actions/runs":
			if r.URL.Query().Get("head_sha") != ciSHA || r.URL.Query().Get("check_suite_id") != "9" {
				t.Errorf("runs query %s", r.URL.RawQuery)
			}
			fmt.Fprintf(w, `{"workflow_runs":[{"id":10,"head_sha":"other","check_suite_id":9},{"id":11,"head_sha":%q,"check_suite_id":9}]}`, ciSHA)
		case "/repos/o/r/actions/runs/11/jobs":
			fmt.Fprint(w, jobs)
		case "/repos/o/r/actions/jobs/555/logs":
			w.Header().Set("Location", location)
			w.WriteHeader(http.StatusFound)
		default:
			t.Errorf("unexpected request %s", r.URL)
			http.NotFound(w, r)
		}
	}))
}

func TestJobLogTailRangeAndNoToken(t *testing.T) {
	var full strings.Builder
	for i := range 60000 {
		fmt.Fprintf(&full, "line %d\n", i)
	}
	for _, honour := range []bool{true, false} {
		t.Run(fmt.Sprint("range honoured ", honour), func(t *testing.T) {
			logs := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if len(r.Header.Values("Authorization")) > 0 || r.Header.Get("X-GitHub-Api-Version") != "" {
					t.Errorf("the log download carried GitHub headers: %v", r.Header)
				}
				if r.Header.Get("Range") != fmt.Sprintf("bytes=-%d", LogRange) {
					t.Errorf("Range = %q", r.Header.Get("Range"))
				}
				body := full.String()
				if honour {
					start := len(body) - LogRange
					w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, len(body)-1, len(body)))
					w.WriteHeader(http.StatusPartialContent)
					body = body[start:]
				}
				_, _ = io.WriteString(w, body)
			}))
			defer logs.Close()
			api := ciAPI(t, logs.URL+"/log?sig=1")
			defer api.Close()
			tail, err := restClient(api).JobLogTail(t.Context(), "o/r", ciSHA, ciCheck(), 1024)
			if err != nil {
				t.Fatal(err)
			}
			if !tail.Cut || len(tail.Text) > 1024 || !strings.HasSuffix(tail.Text, "line 59999\n") || !strings.HasPrefix(tail.Text, "line ") {
				t.Fatalf("tail = %v %q", tail.Cut, tail.Text)
			}
		})
	}
}

func TestJobLogTailRefusesUnsafeRedirects(t *testing.T) {
	// Local servers only, each counting hits: a regression reaches no
	// other host, and must not reach these either.
	var hits atomic.Int64
	count := http.HandlerFunc(func(http.ResponseWriter, *http.Request) { hits.Add(1) })
	plain := httptest.NewServer(count)
	defer plain.Close()
	tls := httptest.NewTLSServer(count)
	defer tls.Close()
	withUser := strings.Replace(tls.URL, "https://", "https://user:pw@", 1)
	for _, location := range []string{plain.URL + "/log", withUser + "/log", "", "/relative"} {
		api := ciAPI(t, location)
		_, err := restClient(api).JobLogTail(t.Context(), "o/r", ciSHA, ciCheck(), 1024)
		api.Close()
		if !errors.Is(err, ErrLogUnavailable) {
			t.Errorf("%q: err = %v", location, err)
		}
	}
	if hits.Load() != 0 {
		t.Fatalf("an unsafe redirect was followed %d times", hits.Load())
	}
	// A second redirect is not followed.
	var hops atomic.Int64
	var logs *httptest.Server
	logs = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hops.Add(1)
		w.Header().Set("Location", logs.URL+"/again")
		w.WriteHeader(http.StatusFound)
	}))
	defer logs.Close()
	api := ciAPI(t, logs.URL+"/log")
	defer api.Close()
	if _, err := restClient(api).JobLogTail(t.Context(), "o/r", ciSHA, ciCheck(), 1024); !errors.Is(err, ErrLogUnavailable) || hops.Load() != 1 {
		t.Fatalf("err = %v after %d hops", err, hops.Load())
	}
}

func TestJobLogTailNeedsAMatchingJob(t *testing.T) {
	var hits atomic.Int64
	logs := httptest.NewTLSServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { hits.Add(1) }))
	defer logs.Close()
	for name, jobs := range map[string]string{
		"other run":  fmt.Sprintf(`{"jobs":[{"id":555,"run_id":12,"head_sha":%q,"check_run_url":"https://api.github.com/repos/o/r/check-runs/77"}]}`, ciSHA),
		"other sha":  `{"jobs":[{"id":555,"run_id":11,"head_sha":"other","check_run_url":"https://api.github.com/repos/o/r/check-runs/77"}]}`,
		"longer id":  fmt.Sprintf(`{"jobs":[{"id":555,"run_id":11,"head_sha":%q,"check_run_url":"https://api.github.com/repos/o/r/check-runs/177"}]}`, ciSHA),
		"empty list": `{"jobs":[]}`,
	} {
		api := ciAPIJobs(t, logs.URL+"/log", jobs)
		_, err := restClient(api).JobLogTail(t.Context(), "o/r", ciSHA, ciCheck(), 1024)
		api.Close()
		if !errors.Is(err, ErrLogUnavailable) {
			t.Errorf("%s: err = %v", name, err)
		}
	}
	if hits.Load() != 0 {
		t.Fatalf("a log was downloaded for an unmatched job")
	}
	api := ciAPI(t, logs.URL+"/log")
	defer api.Close()
	check := ciCheck()
	check.ID = 78 // no job names it
	if _, err := restClient(api).JobLogTail(t.Context(), "o/r", ciSHA, check, 1024); !errors.Is(err, ErrLogUnavailable) {
		t.Fatalf("err = %v", err)
	}
	check = ciCheck()
	check.App = "other-ci"
	if _, err := restClient(api).JobLogTail(t.Context(), "o/r", ciSHA, check, 1024); !errors.Is(err, ErrLogUnavailable) {
		t.Fatalf("err = %v", err)
	}
}

func TestDecodeListRejectsMalformedJSON(t *testing.T) {
	r := &capReader{r: strings.NewReader(`{"check_runs":[{"id":1},`), left: MaxJSON}
	if _, err := decodeList(r, "check_runs", 0, func(json.RawMessage) error { return nil }); err == nil {
		t.Fatal("a body that ends early under the cap must be an error")
	}
}

func TestTailRange(t *testing.T) {
	for v, want := range map[string]int64{"bytes 10-99/100": 10, "bytes 0-9/10": 0} {
		if got, ok := tailRange(v); !ok || got != want {
			t.Errorf("%q: %d %v", v, got, ok)
		}
	}
	for _, v := range []string{"", "bytes 10-50/100", "bytes */100", "items 0-1/2", "bytes 5-4/5"} {
		if _, ok := tailRange(v); ok {
			t.Errorf("%q accepted", v)
		}
	}
}

// More check runs than the page held is a cut list, wherever total_count
// stands in the object.
func TestFailedChecksTotalCount(t *testing.T) {
	for _, body := range []string{
		`{"total_count":150,"check_runs":[{"id":1,"head_sha":"%s","conclusion":"success"}]}`,
		`{"check_runs":[{"id":1,"head_sha":"%s","conclusion":"success"}],"total_count":150}`,
	} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { fmt.Fprintf(w, body, ciSHA) }))
		checks, truncated, err := restClient(srv).FailedChecks(t.Context(), "o/r", ciSHA)
		srv.Close()
		if err != nil || !truncated || len(checks) != 0 {
			t.Fatalf("%s: %d %v %v", body, len(checks), truncated, err)
		}
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		fmt.Fprintf(w, `{"total_count":1,"check_runs":[{"id":1,"head_sha":"%s","conclusion":"success"}]}`, ciSHA)
	}))
	defer srv.Close()
	if _, truncated, err := restClient(srv).FailedChecks(t.Context(), "o/r", ciSHA); err != nil || truncated {
		t.Fatalf("a full page is not cut: %v %v", truncated, err)
	}
}

// A tail that the cap cut exactly at a line break keeps its first line.
func TestTailKeepsAWholeFirstLine(t *testing.T) {
	tb := newTailBuffer(len("two\nthree\n"))
	_, _ = tb.Write([]byte("one\ntwo\nthree\n"))
	if got := tb.result(false); got.Text != "two\nthree\n" || !got.Cut {
		t.Fatalf("got %+v", got)
	}
	tb = newTailBuffer(len("wo\nthree\n"))
	_, _ = tb.Write([]byte("one\ntwo\nthree\n"))
	if got := tb.result(false); got.Text != "three\n" {
		t.Fatalf("got %+v", got)
	}
}
