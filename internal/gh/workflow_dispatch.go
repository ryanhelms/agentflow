package gh

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
)

// WorkflowDispatch requests a run and returns its GitHub-assigned run ID.
// Callers can link to the exact run without searching by a mutable label.
func (c *Client) WorkflowDispatch(ctx context.Context, repo, workflow, ref string, inputs map[string]string) (int64, error) {
	var run struct {
		ID int64 `json:"workflow_run_id"`
	}
	request := struct {
		Ref              string            `json:"ref"`
		Inputs           map[string]string `json:"inputs"`
		ReturnRunDetails bool              `json:"return_run_details"`
	}{Ref: ref, Inputs: inputs, ReturnRunDetails: true}
	path := "/repos/" + repo + "/actions/workflows/" + url.PathEscape(workflow) + "/dispatches"
	if err := c.Do(ctx, http.MethodPost, path, request, &run); err != nil {
		return 0, fmt.Errorf("request github workflow %s: %w", workflow, err)
	}
	if run.ID <= 0 {
		return 0, fmt.Errorf("github returned no run id for workflow %s; check the actions page before retrying", workflow)
	}
	return run.ID, nil
}
