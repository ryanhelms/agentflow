package gh

// The CI reads of "Phase 10B CI triage": the failed check runs of one
// commit, their annotations and, for a GitHub Actions job, the tail of its
// log. Each reads at most MaxJSON of JSON and MaxLog of log (raw.go).
//
// A check run is matched to its Actions job only through documented
// fields: the workflow runs of the commit (head_sha) whose check_suite_id
// is the check run's suite, then those runs' jobs whose check_run_url names
// the check run. agentflow does not assume that a check run's ID is its
// job's ID.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
	"strings"
)

// FailedCheck is one check run of a commit that failed.
type FailedCheck struct {
	ID         int64
	Name       string
	App        string // the app's slug: github-actions for an Actions job
	Conclusion string // failure, timed_out or action_required
	SuiteID    int64
	Title      string // output.title
	Summary    string // output.summary
	Text       string // output.text
}

// Annotation is one annotation of a check run.
type Annotation struct {
	Path      string
	StartLine int
	EndLine   int
	Level     string // notice, warning, failure
	Title     string
	Message   string
}

// LogTail is the end of one job's log.
type LogTail struct {
	Text string
	// Cut is true when the log's start was left out.
	Cut bool
}

// FailingConclusions are the conclusions that count as failed.
var FailingConclusions = []string{"failure", "timed_out", "action_required"}

// Read sizes of the CI calls.
const (
	MaxAnnotations = 50
	// LogRange is how much of a log's end JobLogTail asks for.
	LogRange = 256 << 10
	maxRuns  = 20
)

// FailedChecks lists the failed check runs of sha in repo: the first 100
// (the latest of each name), of which those whose head_sha is sha and
// whose conclusion is one of FailingConclusions. truncated is true when
// later check runs were not read: the response went past MaxJSON, or its
// total_count is more than the page held.
func (c *Client) FailedChecks(ctx context.Context, repo, sha string) (checks []FailedCheck, truncated bool, err error) {
	path := "/repos/" + repo + "/commits/" + url.PathEscape(sha) + "/check-runs?filter=latest&per_page=100"
	total, read := 0, 0
	err = c.getStream(ctx, path, func(r *capReader) error {
		var derr error
		read, truncated, derr = decodeListMeta(r, "check_runs", 100, func(raw json.RawMessage) error {
			var run struct {
				ID         int64  `json:"id"`
				Name       string `json:"name"`
				HeadSHA    string `json:"head_sha"`
				Conclusion string `json:"conclusion"`
				App        struct {
					Slug string `json:"slug"`
				} `json:"app"`
				CheckSuite struct {
					ID int64 `json:"id"`
				} `json:"check_suite"`
				Output struct {
					Title   string `json:"title"`
					Summary string `json:"summary"`
					Text    string `json:"text"`
				} `json:"output"`
			}
			if err := json.Unmarshal(raw, &run); err != nil {
				return fmt.Errorf("github check run is not the expected json: %w", err)
			}
			if run.HeadSHA != sha || !failing(run.Conclusion) {
				return nil
			}
			checks = append(checks, FailedCheck{ID: run.ID, Name: run.Name, App: run.App.Slug, Conclusion: run.Conclusion,
				SuiteID: run.CheckSuite.ID, Title: run.Output.Title, Summary: run.Output.Summary, Text: run.Output.Text})
			return nil
		}, func(key string, raw json.RawMessage) {
			if key == "total_count" {
				_ = json.Unmarshal(raw, &total)
			}
		})
		return derr
	})
	// One page is read: more check runs than that is a cut list.
	return checks, truncated || total > read, err
}

func failing(conclusion string) bool {
	for _, c := range FailingConclusions {
		if c == conclusion {
			return true
		}
	}
	return false
}

// Annotations lists at most MaxAnnotations annotations of a check run.
func (c *Client) Annotations(ctx context.Context, repo string, checkRunID int64) ([]Annotation, error) {
	path := fmt.Sprintf("/repos/%s/check-runs/%d/annotations?per_page=%d", repo, checkRunID, MaxAnnotations)
	var out []Annotation
	err := c.getStream(ctx, path, func(r *capReader) error {
		_, err := decodeList(r, "", MaxAnnotations, func(raw json.RawMessage) error {
			var a struct {
				Path      string `json:"path"`
				StartLine int    `json:"start_line"`
				EndLine   int    `json:"end_line"`
				Level     string `json:"annotation_level"`
				Title     string `json:"title"`
				Message   string `json:"message"`
			}
			if err := json.Unmarshal(raw, &a); err != nil {
				return fmt.Errorf("github annotation is not the expected json: %w", err)
			}
			out = append(out, Annotation{Path: a.Path, StartLine: a.StartLine, EndLine: a.EndLine, Level: a.Level, Title: a.Title, Message: a.Message})
			return nil
		})
		return err
	})
	return out, err
}

// JobLogTail reads the last keep bytes of the log of check's GitHub Actions
// job, for commit sha of repo. It finds the job through documented fields
// (the package comment), asks the log endpoint for its redirect with the
// token, and downloads from the redirect's https address with no token,
// asking for the last LogRange bytes. The CLI backend instead runs gh's
// documented job log command, `gh run view --job ID --log-failed`, and
// keeps the tail of what it prints; agentflow handles no token there. A job
// that cannot be matched, or a log that does not answer as documented, is
// ErrLogUnavailable.
func (c *Client) JobLogTail(ctx context.Context, repo, sha string, check FailedCheck, keep int) (LogTail, error) {
	if check.App != "github-actions" || check.SuiteID == 0 || keep <= 0 {
		return LogTail{}, ErrLogUnavailable
	}
	job, err := c.actionsJob(ctx, repo, sha, check)
	if err != nil {
		return LogTail{}, err
	}
	if c.cli != nil {
		return c.cli.jobLog(ctx, repo, job, keep)
	}
	loc, err := c.logLocation(ctx, fmt.Sprintf("/repos/%s/actions/jobs/%d/logs", repo, job))
	if err != nil {
		return LogTail{}, err
	}
	return c.downloadTail(ctx, loc, LogRange, keep)
}

// actionsJob is the ID of the Actions job whose check_run_url names check.
func (c *Client) actionsJob(ctx context.Context, repo, sha string, check FailedCheck) (int64, error) {
	var runs []int64
	path := fmt.Sprintf("/repos/%s/actions/runs?head_sha=%s&check_suite_id=%d&per_page=%d", repo, url.QueryEscape(sha), check.SuiteID, maxRuns)
	err := c.getStream(ctx, path, func(r *capReader) error {
		_, err := decodeList(r, "workflow_runs", maxRuns, func(raw json.RawMessage) error {
			var run struct {
				ID           int64  `json:"id"`
				HeadSHA      string `json:"head_sha"`
				CheckSuiteID int64  `json:"check_suite_id"`
			}
			if err := json.Unmarshal(raw, &run); err != nil {
				return fmt.Errorf("github workflow run is not the expected json: %w", err)
			}
			if run.HeadSHA == sha && run.CheckSuiteID == check.SuiteID {
				runs = append(runs, run.ID)
			}
			return nil
		})
		return err
	})
	if err != nil {
		return 0, fmt.Errorf("%w: %w", ErrLogUnavailable, err)
	}
	suffix := "/check-runs/" + strconv.FormatInt(check.ID, 10)
	for _, run := range runs {
		var job int64
		path := fmt.Sprintf("/repos/%s/actions/runs/%d/jobs?filter=latest&per_page=100", repo, run)
		err := c.getStream(ctx, path, func(r *capReader) error {
			_, err := decodeList(r, "jobs", 100, func(raw json.RawMessage) error {
				var j struct {
					ID          int64  `json:"id"`
					RunID       int64  `json:"run_id"`
					HeadSHA     string `json:"head_sha"`
					CheckRunURL string `json:"check_run_url"`
				}
				if err := json.Unmarshal(raw, &j); err != nil {
					return fmt.Errorf("github job is not the expected json: %w", err)
				}
				if job == 0 && j.RunID == run && j.HeadSHA == sha && strings.HasSuffix(j.CheckRunURL, suffix) {
					job = j.ID
				}
				return nil
			})
			return err
		})
		if err != nil {
			return 0, fmt.Errorf("%w: %w", ErrLogUnavailable, err)
		}
		if job != 0 {
			return job, nil
		}
	}
	return 0, fmt.Errorf("%w: no job of the commit names the check run", ErrLogUnavailable)
}
