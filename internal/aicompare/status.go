package aicompare

import (
	"context"
	"errors"
	"time"

	"github.com/ryanhelms/agentflow/internal/aisession"
)

// load reads a compare of the caller's repository (aisession.WithScope on
// ctx). One of another repository is not found.
func (d Deps) load(ctx context.Context, id ID) (Compare, error) {
	notFound := refuse(CodeNotFound, "No compare "+string(id)+" in this repository.", "List them with agentflow ai compare status.")
	if !ValidID(string(id)) {
		return Compare{}, notFound
	}
	c, err := Load(d.Home, id)
	if errors.Is(err, ErrNotFound) || err == nil && !inScope(ctx, c) {
		return Compare{}, notFound
	}
	return c, err
}

// View is one compare as status shows it: the record, each run's diff and
// test output tail (sanitized, capped for display) and the tests line.
type View struct {
	Compare
	Branch string    `json:"branch,omitempty"` // the starting worktree's branch
	Tests  string    `json:"tests"`            // done, testing, not_run: needs_person, not_run: no_test_command
	Shown  []RunView `json:"shown"`
}

// RunView is one run's shown text.
type RunView struct {
	Harness    string `json:"harness"`
	Diff       string `json:"diff"`                  // at most MaxDiffShown
	DiffCut    bool   `json:"diff_cut,omitempty"`    // the shown diff is shorter than the stored one
	TestOutput string `json:"test_output,omitempty"` // the tail, at most MaxTestShown
}

// Status lists the caller's repository's compares, newest first. Each run
// whose session ended without the host finishing it (host_lost) is
// finished here first.
func Status(ctx context.Context, d Deps) ([]Compare, error) {
	scope, ok := aisession.ScopeFrom(ctx)
	if !ok {
		return nil, refuse(aisession.RefuseNotWorktree, "Compares are listed per repository, and this directory is not in one.", "")
	}
	list, err := List(d.Home, scope)
	if err != nil {
		return nil, err
	}
	for i := range list {
		list[i] = d.reconcile(ctx, list[i])
	}
	return list, nil
}

// Show returns one compare with its runs' diffs and test output.
func Show(ctx context.Context, d Deps, id ID) (View, error) {
	c, err := d.load(ctx, id)
	if err != nil {
		return View{}, err
	}
	c = d.reconcile(ctx, c)
	v := View{Compare: c, Branch: loadOrigin(d.Home, id).Branch, Tests: d.testsLine(c), Shown: []RunView{}}
	for _, r := range c.Runs {
		rv := RunView{Harness: r.Harness, Diff: readRunFile(d.Home, id, r.Harness, "diff", MaxDiffShown, false)}
		rv.DiffCut = r.Cut || r.DiffBytes > len(rv.Diff)
		if r.Test != nil {
			rv.TestOutput = readRunFile(d.Home, id, r.Harness, "test", MaxTestShown, true)
		}
		v.Shown = append(v.Shown, rv)
	}
	return v, nil
}

// testsLine says where the tests stand.
func (d Deps) testsLine(c Compare) string {
	switch c.State {
	case StateTesting:
		return string(StateTesting)
	case StateDone:
		return string(StateDone)
	}
	if u, account, err := d.layers(); err == nil {
		if words, _, err := testSettings(u, account); err == nil && len(words) == 0 {
			return TestsNoTestCommand
		}
	}
	return TestsNeedsPerson
}

// reconcile finishes runs whose session ended but whose host never
// finished them (host_lost, a crashed host).
func (d Deps) reconcile(ctx context.Context, c Compare) Compare {
	if d.Manager == nil || c.State != StateRunning && c.State != StateCancelled {
		return c
	}
	changed := false
	for _, r := range c.Runs {
		if r.Session == "" || r.Code != "" {
			continue
		}
		s, _, err := d.Manager.Get(ctx, r.Session)
		if err != nil || s.State != aisession.StateEnded {
			continue
		}
		s.Compare = string(c.ID)
		Finish(ctx, d, s)
		changed = true
	}
	if !changed {
		return c
	}
	if fresh, err := Load(d.Home, c.ID); err == nil {
		return fresh
	}
	return c
}

// Wait polls the compare until no run is running, or ctx ends.
func Wait(ctx context.Context, d Deps, id ID, every time.Duration) (Compare, error) {
	if every <= 0 {
		every = time.Second
	}
	for {
		c, err := d.load(ctx, id)
		if err != nil {
			return Compare{}, err
		}
		c = d.reconcile(ctx, c)
		if c.State != StateCreating && c.State != StateRunning {
			return c, nil
		}
		select {
		case <-ctx.Done():
			return c, ctx.Err()
		case <-time.After(every):
		}
	}
}

// Cancel cancels every running run of a compare and sets it cancelled. The
// session layer's cancel rules apply to each run. Kept worktrees stay.
func Cancel(ctx context.Context, d Deps, id ID) (Compare, error) {
	req, _ := aisession.RequesterFrom(ctx)
	if req.Kind == aisession.RequesterSession {
		return Compare{}, refuse(aisession.RefuseNested, "An AI session cannot cancel a compare.", "")
	}
	c, err := d.load(ctx, id)
	if err != nil {
		return Compare{}, err
	}
	if d.Manager == nil {
		return Compare{}, errors.New("aicompare: no session manager")
	}
	var errs []error
	for _, r := range c.Runs {
		if r.Session == "" || r.Code != "" {
			continue
		}
		if _, err := d.Manager.Cancel(ctx, r.Session); err != nil {
			var ref *aisession.Refusal
			if !errors.As(err, &ref) || ref.Code != aisession.AnswerEnded {
				errs = append(errs, err)
			}
		}
	}
	c, err = update(d.Home, id, func(c *Compare) error {
		switch c.State {
		case StateCreating, StateRunning:
			c.State = StateCancelled
		}
		return nil
	})
	if err != nil {
		return Compare{}, err
	}
	d.emit(ctx, c, c.State)
	return c, errors.Join(errs...)
}
